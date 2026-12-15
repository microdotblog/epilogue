import { DOMParser } from "@xmldom/xmldom";
import { Converter } from "showdown";
import { DeviceEventEmitter } from "react-native";
import { keys } from "./Constants";
import epilogueStorage from "./Storage";
import { deleteProfilePostsCache, mergeProfilePosts, WATCHED_POSTS_CACHE } from "./ProfilePostsCache";
import { fetchWithMicroBlogSession } from "./MicroBlogSession";

export const profilePostDeletedEvent = "epilogueProfilePostDeleted";
export const profilePostSavedEvent = "epilogueProfilePostSaved";

export const moviePostSources = [
	{ filter: "themoviedb.org", media_type: "movie" },
	{ filter: "letterboxd.com", media_type: "letterboxd" }
];

export const watchedPostSources = [
	...moviePostSources,
	{ filter: "boxd.it", media_type: "letterboxd" },
	{ filter: "callsheetapp.com", media_type: "movie" }
];

export async function loadProfilePostsContext() {
	const [username, storedEndpoint, blogID, authToken, micropubToken] = await Promise.all([
		keys.currentUsername, keys.micropubURL, keys.currentBlogID, keys.authToken, keys.micropubToken
	].map(key => epilogueStorage.get(key)));
	const endpoint = storedEndpoint || "https://micro.blog/micropub";
	return { endpoint, blogID, token: micropubToken ?? authToken, cacheIdentity: [username || "", endpoint, blogID || ""] };
}

export async function fetchProfilePostsPage(context, source, offset, limit, signal) {
	const separator = context.endpoint.includes("?") ? "&" : "?";
	const params = { q: "source", offset: String(offset), filter: source.filter };
	if (limit) params.limit = String(limit);
	if (context.blogID) params["mp-destination"] = context.blogID;
	const response = await fetchWithMicroBlogSession(context.endpoint + separator + new URLSearchParams(params).toString(), {
		headers: { Authorization: "Bearer " + context.token },
		signal
	});
	if (response.ok === false) throw new Error("Could not download posts");
	const { items } = await response.json();
	if (!Array.isArray(items)) throw new Error("Invalid Micropub post list");
	return items;
}

export async function deleteProfilePost(context, url) {
	if (!context?.token || !url) throw new Error("Missing Micropub credentials or post URL");
	const fields = { action: "delete", url };
	if (context.blogID) fields["mp-destination"] = context.blogID;
	const response = await fetchWithMicroBlogSession(context.endpoint, {
		method: "POST",
		headers: { Authorization: "Bearer " + context.token, "Content-Type": "application/json" },
		body: JSON.stringify(fields)
	});
	if (!response.ok) throw new Error("Could not delete post");

	const clearCaches = Promise.all([
		deleteProfilePostsCache(context.cacheIdentity),
		deleteProfilePostsCache(context.cacheIdentity, WATCHED_POSTS_CACHE)
	]);
	// Let open lists discard in-flight snapshots before either cache can be written again.
	DeviceEventEmitter.emit(profilePostDeletedEvent, context.cacheIdentity, url);
	await clearCaches;
}

export function parseProfilePosts(items, source) {
	const htmlParser = new DOMParser({ onError: () => {} });
	const markdownParser = new Converter();
	const posts = [];
	for (const item of items) {
		const properties = item?.properties;
		const content = properties?.content?.[0];
		const markdown = typeof content === "string" ? content : content?.value;
		const id = properties?.uid?.[0];
		const url = properties?.url?.[0];
		const publishedAt = properties?.published?.[0];
		if (typeof markdown !== "string" || !markdown.includes(source.filter) || id == null ||
			typeof url !== "string" || typeof publishedAt !== "string") {
			continue;
		}

		const html = "<html>" + markdownParser.makeHtml(markdown) + "</html>";
		const doc = htmlParser.parseFromString(html, "text/html");
		let isbn = "";
		let coverURL = "";
		if (source.media_type === "book") {
			const links = doc.getElementsByTagName("a");
			for (let i = 0; i < links.length; i++) {
				const href = links[i].getAttribute("href");
				if (href?.includes(source.filter)) {
					isbn = href.split("/").pop();
					if (isbn) {
						coverURL = `https://micro.blog/books/${isbn}/cover.jpg`;
						break;
					}
				}
			}
		}
		else {
			const thumbnail = properties["microblog-thumbnail"]?.[0];
			if (typeof thumbnail === "string") coverURL = thumbnail;
		}

		posts.push({
			id,
			url,
			text: markdown,
			display_text: doc.documentElement.textContent.replace(/[📚🍿📺🎥🎬]/gu, ""),
			posted_at: publishedAt.slice(0, 10),
			published_at: publishedAt,
			media_type: source.media_type,
			isbn,
			cover_url: coverURL
		});
	}
	return posts;
}

export async function fetchWatchedPosts(context, signal) {
	const sourcePosts = await Promise.all(watchedPostSources.map(async source => {
		const posts = [];
		const pageStarts = new Set();
		let offset = 0;
		while (!signal.aborted) {
			const items = await fetchProfilePostsPage(context, source, offset, 100, signal);
			if (signal.aborted || items.length === 0) break;
			// Some Micropub endpoints ignore offset and return the same page again.
			const firstID = items[0]?.properties?.uid?.[0];
			if (firstID != null && pageStarts.has(firstID)) break;
			pageStarts.add(firstID);
			posts.push(...parseProfilePosts(items, source));
			offset += items.length;
		}
		return posts;
	}));
	return mergeProfilePosts([], sourcePosts.flat());
}
