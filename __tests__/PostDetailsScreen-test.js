import React from "react";
import { ActivityIndicator, Alert, Linking, Platform, StyleSheet, Text } from "react-native";
import renderer from "react-test-renderer";
import { WebView } from "react-native-webview";
import { BookDetailsScreen } from "../src/screens/BookDetailsScreen";
import { PostDetailsScreen } from "../src/screens/PostDetailsScreen";
import { TVEpisodeDetailsScreen } from "../src/screens/TVEpisodeDetailsScreen";
import { extractPostContent } from "../src/utils/postPreviewHTML";
import { booksFromJSONFeed } from "../src/BookshelfCache";
import epilogueStorage from "../src/Storage";
import { keys } from "../src/Constants";
import { Icon } from "../src/Icon";
import { WatchlistButton } from "../src/WatchlistButton";

const originalFetch = global.fetch;
const post = { url: "https://example.com/post", author: "Blogger" };
const movie = { title: "A Movie", largeImage: "https://example.com/poster.jpg", overview: "Movie overview." };
const navigation = { setOptions: jest.fn(), addListener: () => () => {} };
let screen;

afterEach(async () => {
	await renderer.act(async () => screen?.unmount());
	global.fetch = originalFetch;
	jest.restoreAllMocks();
});

it.each([
	[{ postText: "Finished watching: [A Movie](https://example.com/film) 🎬" }, "Finished watching: [A Movie](https://example.com/film) 🎬"],
	[{ tmdbURL: "https://www.themoviedb.org/movie/42", letterboxdURL: "https://letterboxd.com/film/a-movie/" }, "Watched: [A Movie](https://www.themoviedb.org/movie/42) 🍿"],
	[{ letterboxdURL: "https://letterboxd.com/film/a-movie/" }, "Watched: [A Movie](https://letterboxd.com/film/a-movie/) 🍿"],
	[{}, "Watched: A Movie 🍿"]
])("prefills a new movie post from its metadata (%j)", async (metadata, expected) => {
	global.fetch = jest.fn(async () => ({ ok: true, text: async () => "<p>A review.</p>" }));
	await epilogueStorage.set(keys.currentTitle, "Old title");
	await epilogueStorage.set(keys.currentText, "Old draft");
	await epilogueStorage.set(keys.currentTextExtra, "Old extra text");
	await epilogueStorage.set(keys.currentPostURL, "https://example.com/old-post");
	const composerNavigation = { ...navigation, setOptions: jest.fn(), navigate: jest.fn() };
	await renderer.act(async () => {
		screen = renderer.create(<PostDetailsScreen navigation={composerNavigation} route={{ params: {
			post, movie: { ...movie, ...metadata }
		} }} />);
	});
	const button = composerNavigation.setOptions.mock.calls.at(-1)[0].headerRight();
	await renderer.act(async () => button.props.onPress());
	expect(await epilogueStorage.get(keys.currentText)).toBe(expected);
	expect(await epilogueStorage.get(keys.currentTitle)).toBeFalsy();
	expect(await epilogueStorage.get(keys.currentTextExtra)).toBeFalsy();
	expect(await epilogueStorage.get(keys.currentPostURL)).toBeNull();
	expect(composerNavigation.navigate).toHaveBeenCalledWith("Post", { books: [] });
});

it("saves the movie draft before opening the editor", async () => {
	global.fetch = jest.fn(async () => ({ ok: true, text: async () => "<p>A review.</p>" }));
	let finishSaving;
	const save = epilogueStorage.set.bind(epilogueStorage);
	jest.spyOn(epilogueStorage, "set").mockImplementation((key, value) => key === keys.currentText
		? new Promise(resolve => { finishSaving = async () => { await save(key, value); resolve(); }; })
		: save(key, value));
	const composerNavigation = { ...navigation, setOptions: jest.fn(), navigate: jest.fn() };
	await renderer.act(async () => {
		screen = renderer.create(<PostDetailsScreen navigation={composerNavigation} route={{ params: {
			post, movie: { ...movie, postText: "Watched: A Movie 🍿" }
		} }} />);
	});
	const button = composerNavigation.setOptions.mock.calls.at(-1)[0].headerRight();
	let opening;
	await renderer.act(async () => { opening = button.props.onPress(); });
	expect(composerNavigation.navigate).not.toHaveBeenCalled();
	await renderer.act(async () => { await finishSaving(); await opening; });
	expect(composerNavigation.navigate).toHaveBeenCalledWith("Post", { books: [] });
});

it.each([
	[PostDetailsScreen, { post, movie: { ...movie, tmdbURL: "https://www.themoviedb.org/movie/42" } }, "movie/42"],
	[TVEpisodeDetailsScreen, { episode: { ...movie, tmdbURL: "https://www.themoviedb.org/tv/42/season/1/episode/2" } }, "tv/42/season/1/episode/2"]
])("adds and removes a title from Watchlist in %p", async (Screen, params, tmdbPath) => {
	const endpoint = "https://micro.blog/movies/watchlist";
	const savedID = "9007199254740993";
	const get = epilogueStorage.get.bind(epilogueStorage);
	jest.spyOn(epilogueStorage, "get").mockImplementation(key => key === keys.authToken ? Promise.resolve("token") : get(key));
	global.fetch = jest.fn(async (url, options) => {
		if (url === post.url) return { ok: true, text: async () => "<p>A review.</p>" };
		if (options.method === "POST") return { ok: true, status: 201, json: async () => ({ id: savedID }) };
		if (options.method === "DELETE") return { ok: true, status: 204 };
		return { ok: true, json: async () => ({ items: [] }) };
	});

	await renderer.act(async () => {
		screen = renderer.create(<Screen navigation={navigation} route={{ params }} />);
	});
	const button = () => screen.root.findByType(WatchlistButton).find(node =>
		node.props.accessibilityRole === "button" && typeof node.props.style === "function"
	);
	expect(button().findByType(Text).props.children).toBe("Add to Watchlist");
	expect(StyleSheet.flatten(button().props.style({ pressed: false }))).toMatchObject({
		paddingVertical: 14, paddingHorizontal: 14, borderRadius: 8
	});
	await renderer.act(async () => button().props.onPress());
	expect(global.fetch).toHaveBeenLastCalledWith(endpoint, expect.objectContaining({
		method: "POST",
		body: JSON.stringify({ url: "https://www.themoviedb.org/" + tmdbPath, title: movie.title })
	}));
	expect(button().findByType(Text).props.children).toBe("Remove from Watchlist");
	expect(button().findByType(Icon).props.name).toBe("star");
	expect(button().props.accessibilityState).toMatchObject({ disabled: false, selected: true });
	await renderer.act(async () => button().props.onPress());
	expect(global.fetch).toHaveBeenLastCalledWith(endpoint + "/" + savedID, expect.objectContaining({ method: "DELETE" }));
	expect(button().findByType(Text).props.children).toBe("Add to Watchlist");
});

it("uses the matching Watchlist ID to remove a movie from its Letterboxd review", async () => {
	const get = epilogueStorage.get.bind(epilogueStorage);
	jest.spyOn(epilogueStorage, "get").mockImplementation(key => key === keys.authToken ? Promise.resolve("token") : get(key));
	global.fetch = jest.fn(async url => url === post.url
		? { ok: true, text: async () => "<p>A review.</p>" }
		: { ok: true, json: async () => ({ items: [
			{ id: "1", title: "A Movie", _microblog: { letterboxd_url: "https://letterboxd.com/film/a-movie/" } }
		] }) });
	await renderer.act(async () => {
		screen = renderer.create(<PostDetailsScreen navigation={navigation} route={{ params: {
			post, movie: { ...movie, id: "42", letterboxdURL: "https://letterboxd.com/reviewer/film/a-movie/2/?from=feed" }
		} }} />);
	});
	const button = () => screen.root.findByType(WatchlistButton).find(node =>
		node.props.accessibilityRole === "button" && typeof node.props.style === "function"
	);
	expect(button().findByType(Text).props.children).toBe("Remove from Watchlist");

	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	global.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Try again later" }) });
	await renderer.act(async () => button().props.onPress());
	expect(global.fetch).toHaveBeenLastCalledWith("https://micro.blog/movies/watchlist/1", expect.objectContaining({ method: "DELETE" }));
	expect(alert).toHaveBeenCalledWith("Couldn’t remove from Watchlist", "Try again later");
	expect(button().findByType(Text).props.children).toBe("Remove from Watchlist");
	expect(button().props.disabled).toBe(false);
});

it.each([
	[123, "123 pages"],
	["123", "123 pages"],
	[1, "1 page"],
	[undefined, null],
	[0, null]
])("shows an optional page count from the book feed (%s)", async (pageCount, expected) => {
	const book = booksFromJSONFeed({ items: [{
		id: "book-1", title: "A Book", image: "https://example.com/book.jpg",
		content_text: "A book description.", authors: [{ name: "An Author" }],
		_microblog: { isbn: "9780140328721", page_count: pageCount }
	}] })[0];
	await renderer.act(async () => {
		screen = renderer.create(<BookDetailsScreen navigation={navigation} route={{ params: {
			...book, is_search: true, bookshelves: []
		} }} />);
	});
	const pageLabels = screen.root.findAllByType(Text).filter(node => {
		return /\b\d+ pages?$/.test(React.Children.toArray(node.props.children).join(""));
	});
	expect(pageLabels).toHaveLength(expected ? 1 : 0);
	if (expected) {
		expect(React.Children.toArray(pageLabels[0].props.children).join("")).toBe(expected);
		expect(StyleSheet.flatten(pageLabels[0].props.style).fontWeight).toBe("bold");
		const description = screen.root.findAllByType(Text).find(node => node.props.children === "A book description.");
		expect(pageLabels[0].parent).toBe(description.parent);
	}
});

it.each([["ios", "none"], ["android", undefined]])("loads and sanitizes the post preview on %s", async (platform, dataDetectorTypes) => {
	jest.replaceProperty(Platform, "OS", platform);
	let respond;
	global.fetch = jest.fn(() => new Promise(resolve => { respond = resolve; }));
	await renderer.act(async () => {
		screen = renderer.create(<PostDetailsScreen navigation={navigation} route={{ params: { post, movie } }} />);
	});
	expect(screen.root.findAllByType(Text).some(node => node.props.children === movie.title)).toBe(true);
	expect(screen.root.findAllByType(WebView)).toHaveLength(0);
	expect(global.fetch).toHaveBeenCalledWith(post.url, expect.objectContaining({ credentials: "omit" }));
	expect(StyleSheet.flatten(screen.root.findByType(ActivityIndicator).props.style).alignSelf).toBe("center");
	expect(screen.root.findAllByProps({ accessibilityElementsHidden: true }).length).toBeGreaterThan(0);
	expect(screen.root.findAllByProps({ accessibilityRole: "link" })).toHaveLength(0);

	await renderer.act(async () => respond({
		ok: true,
		text: async () => `<!doctype html><article class="h-entry"><div class="js-review-body">Outside post</div><div class="e-content post-body">
			<p>Movie &amp; more<br><a href="../review" onclick="bad()"><strong>Good link</strong></a>
			<p><a href="java&#x73;cript:alert(1)">Bad link</a><img src="/poster.jpg" onerror="bad()">
			<script>untrustedScript()</script><iframe src="https://example.com/embed"></iframe></div>
			<div class="content-reactions-strip"><span>★★★★</span></div></article>`
	}));
	const webview = screen.root.findByType(WebView);
	expect(webview.props.dataDetectorTypes).toBe(dataDetectorTypes);
	expect(webview.props.source.html).toContain('<div><span>★★★★</span></div><p>Movie &amp; more<br><strong>Good link</strong>');
	expect(webview.props.source.html).toContain('<p>Bad link');
	expect(webview.props.source.html).not.toMatch(/Outside post|onclick|onerror|javascript:|untrustedScript|<iframe|<img\b|<a\b|href=/i);
	expect(webview.props.onShouldStartLoadWithRequest({ url: "https://example.com/other" })).toBe(false);
	expect(screen.root.findAllByType(ActivityIndicator)).toHaveLength(1);
	expect(screen.root.findAllByProps({ accessibilityElementsHidden: true }).length).toBeGreaterThan(0);
	await renderer.act(async () => webview.props.onMessage({ nativeEvent: { data: '{"height":216}' } }));
	expect(webview.props.containerStyle.height).toBe(216);
	expect(screen.root.findAllByType(ActivityIndicator)).toHaveLength(0);
	expect(screen.root.findAllByProps({ accessibilityElementsHidden: true })).toHaveLength(0);
	expect(screen.root.findAllByProps({ accessibilityRole: "link" }).length).toBeGreaterThan(0);
});

it("moves a nested reactions strip above h-entry content without duplicating it", () => {
	const html = `<header>Outside post</header><article class="post h-entry">
		<p>A <a href="/review">review</a><img src="/poster.jpg"></p>
		<div class="content-reactions-strip"><a href="/rating">★★★★</a></div>
	</article>`;
	expect(extractPostContent(html)).toBe("<div>★★★★</div><p>A review</p>");
});

it("prefers the sanitized review body over h-entry when e-content is missing", () => {
	const html = `<p>Watched: A different movie</p><article class="h-entry">
		<header>Outside review</header>
		<div class="review js-review-body"><p>A <a href="/review">review</a><img src="/poster.jpg"></p></div>
	</article>`;
	expect(extractPostContent(html)).toBe("<p>A review</p>");
});

it.each([
	["p", "FINISHED <strong>reading</strong>"],
	["div", "Want to read"],
	["p", "Did not finish"],
	["div", "watched:"],
	["p", "Finished watching:"]
])("finds a %s containing %s when there is no post class", (tag, phrase) => {
	const body = `<${tag}>Today I ${phrase} A Title</${tag}>`;
	const html = `<div><p title="Finished reading">Unrelated text</p><script>Watched:</script>${body}<p>Footer</p></div>`;
	expect(extractPostContent(html)).toBe(body);
});

it("shows the Letterboxd SVG rating as text when there is no recognized post body", () => {
	const html = `<header>Outside review</header><div class="content-reactions-strip">
		<span class="inline-symbol inline-rating">
			<svg xmlns="http://www.w3.org/2000/svg" class="glyph -rating" aria-label="★★★" onload="bad()"><title>★★★</title><path d="M0 0"></path></svg>
		</span><img src="/poster.jpg">
	</div>`;
	expect(extractPostContent(html)).toMatch(/^<div><span>\s*★★★\s*<\/span><\/div>$/);
});

it.each(["Calendar book", "Discover book", "Movie"])("%s opens the author's profile even if the preview is unavailable", async source => {
	global.fetch = jest.fn(async () => ({ ok: false }));
	const postNavigation = { ...navigation, navigate: jest.fn() };
	const authorPost = { ...post, username: "@blogger", avatar: "https://example.com/avatar.jpg" };
	const book = { isbn: "9780140328721", title: "A Book", author: "An Author",
		image: "https://example.com/book.jpg", description: "", is_search: true, bookshelves: [] };
	await renderer.act(async () => {
		screen = renderer.create(source === "Calendar book"
			? <BookDetailsScreen navigation={postNavigation} route={{ params: { ...book, post: authorPost } }} />
			: <PostDetailsScreen navigation={postNavigation} route={{ params: {
				post: authorPost, ...(source === "Discover book" ? { book } : { movie })
			} }} />);
	});
	const avatar = screen.root.findAllByProps({ accessibilityLabel: "View @blogger’s profile" })[0];
	await renderer.act(async () => avatar.props.onPress());
	expect(postNavigation.navigate).toHaveBeenCalledWith("UserProfile", {
		username: "blogger", name: "Blogger", avatar: authorPost.avatar
	});
});

it.each(["Details", "PostDetails"])("%s keeps the original link when a page has no recognized post content", async screenName => {
	global.fetch = jest.fn(async () => ({ ok: true, text: async () => "<p>A theme without microformats.</p>" }));
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue();
	const book = { isbn: "9780140328721", title: "A Book", author: "An Author",
		image: "https://example.com/book.jpg", description: "", is_search: true,
		bookshelves: [{ id: 1, title: "Want to read" }] };
	await renderer.act(async () => {
		screen = renderer.create(screenName === "Details"
			? <BookDetailsScreen navigation={navigation} route={{ params: { ...book, post } }} />
			: <PostDetailsScreen navigation={navigation} route={{ params: { post, book } }} />);
	});
	const labels = screen.root.findAllByType(Text).map(node => node.props.children);
	expect(labels).toEqual(expect.arrayContaining(["Couldn’t preview this post.", "A Book", "Want to read"]));
	expect(screen.root.findAllByType(WebView)).toHaveLength(0);
	const originalLink = screen.root.findAllByProps({ accessibilityRole: "link" })[0];
	await renderer.act(async () => originalLink.props.onPress());
	expect(openURL).toHaveBeenCalledWith(post.url);
});
