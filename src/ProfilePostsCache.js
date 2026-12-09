import RNFS from "react-native-fs";

const cacheDirectory = RNFS.CachesDirectoryPath + "/ProfilePosts";
export const WATCHED_POSTS_CACHE = "WatchedPosts";
let pendingWrite = Promise.resolve();

// Rebuild Watched caches to include Letterboxd short links and Callsheet.
const cacheVersion = kind => kind === WATCHED_POSTS_CACHE ? 2 : 1;

function cachePath(identity, kind) {
	const [, endpoint, blogID] = identity;
	const hostname = (blogID || endpoint).replace(/^https?:\/\//i, "").split(/[/:?#]/)[0].toLowerCase();
	return cacheDirectory + "/" + kind + "-" + encodeURIComponent(hostname) + ".json";
}

export async function readProfilePostsCache(identity, kind = "Posts") {
	try {
		await pendingWrite;
		const contents = await RNFS.readFile(cachePath(identity, kind), "utf8");
		const cache = JSON.parse(contents);
		if (cache.identity && JSON.stringify(cache.identity) !== JSON.stringify(identity)) {
			return null;
		}
		if (cache.version !== cacheVersion(kind) || !Array.isArray(cache.posts) || !cache.posts.every(post =>
			post && (typeof post.id === "string" || Number.isFinite(post.id)) &&
			["url", "text", "display_text", "posted_at", "published_at", "cover_url"]
				.every(key => typeof post[key] === "string")
		)) {
			return null;
		}
		return mergeProfilePosts([], cache.posts);
	}
	catch {
		return null;
	}
}

export function writeProfilePostsCache(identity, posts, kind = "Posts") {
	const path = cachePath(identity, kind);
	const contents = JSON.stringify({ version: cacheVersion(kind), identity, posts });
	// Only completed downloads are saved. Serialize writes with sign-out cleanup.
	pendingWrite = pendingWrite.then(async () => {
		await RNFS.mkdir(cacheDirectory);
		await RNFS.writeFile(path, contents, "utf8");
	}).catch(error => {
		console.log("Error caching profile posts", error);
	});
	return pendingWrite;
}

export function clearProfilePostsCaches() {
	pendingWrite = pendingWrite.then(() => RNFS.unlink(cacheDirectory)).catch(() => {});
	return pendingWrite;
}

export function deleteProfilePostsCache(identity, kind = "Posts") {
	pendingWrite = pendingWrite.then(() => RNFS.unlink(cachePath(identity, kind))).catch(() => {});
	return pendingWrite;
}

export function mergeProfilePosts(cachedPosts, recentPosts) {
	const postsByID = new Map();
	for (const post of [...cachedPosts, ...recentPosts]) {
		const id = String(post.id);
		postsByID.set(id, { ...post, id });
	}
	return Array.from(postsByID.values()).sort((a, b) =>
		(b.published_at || "").localeCompare(a.published_at || "")
	);
}
