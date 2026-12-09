import AsyncStorage from "@react-native-async-storage/async-storage";
import React from "react";
import { Alert, FlatList, Share, StyleSheet, TextInput } from "react-native";
import Swipeable from "react-native-gesture-handler/Swipeable";
import renderer from "react-test-renderer";
import RNFS from "react-native-fs";

import { ProfileScreen } from "../src/screens/ProfileScreen";
import { readProfilePostsCache, WATCHED_POSTS_CACHE, writeProfilePostsCache } from "../src/ProfilePostsCache";
import { keys } from "../src/Constants";
import { ContextMenu } from "../src/ContextMenu";
import { ProfilePostRow } from "../src/ProfilePostRow";

let cacheFiles;
beforeEach(() => {
	cacheFiles = new Map();
	RNFS.readFile.mockImplementation(async path => {
		if (!cacheFiles.has(path)) throw new Error("Not found");
		return cacheFiles.get(path);
	});
	RNFS.writeFile.mockImplementation(async (path, contents) => { cacheFiles.set(path, contents); });
	jest.clearAllMocks();
});

let mockFocus;
let mockBlur;
jest.mock("@react-navigation/native", () => ({
	useFocusEffect: callback => {
		const React = require("react");
		React.useEffect(() => {
			mockFocus = () => { mockBlur = callback(); };
			mockFocus();
			return () => mockBlur?.();
		}, [callback]);
	}
}));

const flushPromises = () => new Promise(resolve => setImmediate(resolve));
const post = (id, content) => ({
	properties: {
		uid: [id], url: [`https://example.com/${id}`], content: [content],
		published: [`2026-09-${id.padStart(2, "0")}T12:00:00Z`]
	}
});

it("shows the connected library on profile focus while posts are downloading", async () => {
	await AsyncStorage.setItem(keys.authToken, "libby-profile-token");
	const navigation = { setOptions: jest.fn(), navigate: jest.fn() };
	const previousFetch = global.fetch;
	const statusURL = "https://micro.blog/books/libby/status";
	let status = { status: "connected", library_name: "Austin Public Library" };
	global.fetch = jest.fn(url => {
		if (url === statusURL) return Promise.resolve({ ok: true, json: async () => status });
		return new Promise(() => {});
	});
	let screen;
	const buttonWithTitle = title => screen.root.findAllByProps({ accessibilityRole: "button" }).find(node =>
		node.findAllByProps({ children: title }).length > 0
	);
	try {
		await renderer.act(async () => { screen = renderer.create(<ProfileScreen navigation={navigation} />); });
		expect(global.fetch).toHaveBeenCalledWith(statusURL, expect.objectContaining({
			headers: { Authorization: "Bearer libby-profile-token" }
		}));
		await renderer.act(async () => buttonWithTitle("Austin Public Library").props.onPress());
		expect(navigation.navigate).toHaveBeenCalledWith("Libby");
		status = { status: "not_connected", library_name: "" };
		await renderer.act(async () => { mockBlur(); mockFocus(); });
		expect(buttonWithTitle("Connect to Libby")).toBeDefined();
	} finally {
		await renderer.act(async () => screen?.unmount());
		global.fetch = previousFetch;
		await AsyncStorage.removeItem(keys.authToken);
	}
});

it("clears credentials before resetting all section stacks on sign-out", async () => {
	await AsyncStorage.clear();
	await AsyncStorage.setItem(keys.authToken, "test-token");
	await AsyncStorage.setItem(keys.currentUsername, "test-user");
	await AsyncStorage.setItem(keys.notesKey, "old-account-notes-key");
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const previousFetch = global.fetch;
	global.fetch = jest.fn(() => new Promise(() => {}));
	const navigation = { setOptions: jest.fn(), reset: jest.fn() };
	let screen;
	try {
		await renderer.act(async () => { screen = renderer.create(<ProfileScreen navigation={navigation} />); });
		navigation.setOptions.mock.calls.at(-1)[0].headerRight().props.onPress();
		const confirm = alert.mock.calls.at(-1)[2].find(button => button.text === "Sign Out").onPress;
		let finishing;
		await renderer.act(async () => {
			finishing = confirm();
			expect(navigation.reset).not.toHaveBeenCalled();
			await finishing;
		});
		expect(await AsyncStorage.getItem(keys.authToken)).toBeNull();
		expect(await AsyncStorage.getItem(keys.currentUsername)).toBeNull();
	expect(await AsyncStorage.getItem(keys.notesKey)).toBeNull();
		expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: "Tabs" }] });
	} finally {
		await renderer.act(async () => screen?.unmount());
		alert.mockRestore();
		global.fetch = previousFetch;
	}
});

it("shares profile posts and only removes deleted posts after Micropub succeeds", async () => {
	jest.useFakeTimers({ doNotFake: ["setImmediate"] });
	const previousFetch = global.fetch;
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.dismissedAction });
	const [username, endpoint, blogID] = ["reader", "https://example.com/micropub", "https://example.com/"];
	const identity = [username, endpoint, blogID];
	const url = "https://example.com/1";
	const cachedPosts = [
		{ id: "1", url, text: "Watched: [Arrival](https://themoviedb.org/movie/1)", display_text: "Watched: Arrival", posted_at: "2026-09-01", published_at: "2026-09-01T12:00:00Z", cover_url: "" },
		{ id: "2", url: "https://example.com/2", text: "A book", display_text: "A book", posted_at: "2026-09-02", published_at: "2026-09-02T12:00:00Z", cover_url: "" }
	];
	let finishOldLoad;
	let deleteSucceeded = false;
	let screen;
	const navigation = { setOptions: jest.fn(), navigate: jest.fn() };
	RNFS.unlink.mockImplementation(async path => { cacheFiles.delete(path); });
	global.fetch = jest.fn(async (requestURL, options) => {
		if (options.method === "POST") return { ok: deleteSucceeded };
		if (requestURL.includes("/libby/status")) return { ok: false };
		if (!finishOldLoad) return new Promise(resolve => { finishOldLoad = resolve; });
		return { ok: true, json: async () => ({ items: [] }) };
	});

	try {
		await AsyncStorage.multiSet([
			[keys.currentUsername, username], [keys.micropubURL, endpoint], [keys.currentBlogID, blogID],
			[keys.authToken, "account-token"], [keys.micropubToken, "blog-token"]
		]);
		await writeProfilePostsCache(identity, cachedPosts);
		await writeProfilePostsCache(identity, [cachedPosts[0]], WATCHED_POSTS_CACHE);
		await renderer.act(async () => {
			screen = renderer.create(<ProfileScreen navigation={navigation} />);
		});
		const row = screen.root.findAllByType(ProfilePostRow).find(post => post.props.item.url === url);
		const swipeable = row.findByType(Swipeable);
		expect(StyleSheet.flatten(swipeable.props.containerStyle)).toMatchObject({ borderBottomWidth: 0.5 });
		const rowButton = row.findAllByProps({ accessibilityRole: "button" }).find(node => node.props.onPress && node.props.onTouchStart);
		const at = pageX => ({ nativeEvent: { pageX } });
		await renderer.act(async () => {
			rowButton.props.onTouchStart(at(180));
			rowButton.props.onPress(at(100));
			rowButton.props.onTouchStart(at(180));
			swipeable.props.onSwipeableOpenStartDrag("right");
			rowButton.props.onPress(at(178));
		});
		expect(navigation.navigate).not.toHaveBeenCalled();
		await renderer.act(async () => {
			rowButton.props.onTouchStart(at(180));
			await rowButton.props.onPress(at(178));
		});
		expect(navigation.navigate).toHaveBeenCalledWith("Post", { books: [] });

		const menu = row.findByType(ContextMenu);
		expect(menu.props.actions.map(action => action.title)).toEqual(["Share", "Edit Post", "Delete"]);
		await renderer.act(async () => menu.props.onPress({ nativeEvent: { index: 0 } }));
		expect(share).toHaveBeenCalledWith({ url });

		const requests = () => global.fetch.mock.calls.filter(([, options]) => options.method === "POST");
		const listURLs = () => screen.root.findByType(FlatList).props.data.map(item => item.url);
		await renderer.act(async () => menu.props.onPress({ nativeEvent: { index: 2 } }));
		expect(alert.mock.lastCall.slice(0, 2)).toEqual(["Delete post?", "This will delete the post from your blog."]);
		expect(alert.mock.lastCall[2][0]).toMatchObject({ text: "Cancel", style: "cancel" });
		expect(requests()).toHaveLength(0);
		await renderer.act(async () => alert.mock.lastCall[2][1].onPress());
		expect(alert.mock.lastCall[0]).toBe("Couldn’t delete post");
		expect(listURLs()).toContain(url);
		expect(await readProfilePostsCache(identity, WATCHED_POSTS_CACHE)).toEqual([cachedPosts[0]]);

		deleteSucceeded = true;
		await renderer.act(async () => menu.props.onPress({ nativeEvent: { index: 2 } }));
		await renderer.act(async () => alert.mock.lastCall[2][1].onPress());
		expect(requests().at(-1)).toEqual([endpoint, {
			method: "POST",
			headers: { Authorization: "Bearer blog-token", "Content-Type": "application/json" },
			body: JSON.stringify({ action: "delete", url, "mp-destination": blogID })
		}]);
		expect(listURLs()).toEqual(["https://example.com/2"]);
		expect(await readProfilePostsCache(identity)).toBeNull();
		expect(await readProfilePostsCache(identity, WATCHED_POSTS_CACHE)).toBeNull();
		await renderer.act(async () => finishOldLoad({ ok: true, json: async () => ({ items: [post("1", cachedPosts[0].text)] }) }));
		expect(listURLs()).toEqual(["https://example.com/2"]);
	} finally {
		await renderer.act(async () => screen?.unmount());
		await AsyncStorage.clear();
		alert.mockRestore();
		share.mockRestore();
		RNFS.unlink.mockImplementation(async () => {});
		global.fetch = previousFetch;
		jest.useRealTimers();
	}
});

it("waits for every page, searches cached posts live, and restores the list on cancel", async () => {
	jest.useFakeTimers({ doNotFake: ["setImmediate"] });
	await AsyncStorage.clear();
	const previousFetch = global.fetch;
	let finishLastPage;
	const pages = [
		[post("1", "Reading [Dune](https://micro.blog/books/1).")],
		[post("2", "Watching [Arrival](https://themoviedb.org/movie/2).")],
		[],
		[post("3", "Finished [DUNE Messiah](https://micro.blog/books/3).")],
		[]
	];
	global.fetch = jest.fn()
		.mockImplementation(() => {
			if (pages.length > 0) {
				const items = pages.shift();
				return Promise.resolve({ json: async () => ({ items }) });
			}
			return new Promise(resolve => {
				finishLastPage = () => resolve({ json: async () => ({ items: [] }) });
			});
		});
	let screen;
	const searchButton = () => screen.root.findAllByProps({ accessibilityLabel: "Search posts", accessibilityRole: "button" })[0];
	const listIDs = () => screen.root.findByType(FlatList).props.data.map(item => item.id);
	try {
		await renderer.act(async () => {
			screen = renderer.create(<ProfileScreen navigation={{ setOptions: jest.fn() }} />);
			await flushPromises();
		});
		expect(searchButton().props.disabled).toBe(true);
		for (let page = 0; page < 5; page++) {
			await renderer.act(async () => {
				jest.advanceTimersByTime(500);
				await flushPromises();
			});
		}
		expect(global.fetch).toHaveBeenCalledTimes(6);
		expect(listIDs()).toEqual(["2", "1"]);
		expect(searchButton().props.disabled).toBe(true);
		expect(RNFS.writeFile).not.toHaveBeenCalled();
		await renderer.act(async () => {
			finishLastPage();
			await flushPromises();
		});
		await renderer.act(async () => {
			jest.advanceTimersByTime(500);
			await flushPromises();
		});
		expect(searchButton().props.disabled).toBe(false);
		expect(listIDs()).toEqual(["3", "2", "1"]);
		expect(JSON.parse([...cacheFiles.values()][0]).posts.map(item => item.id)).toEqual(["3", "2", "1"]);
		await renderer.act(async () => { searchButton().props.onPress(); });
		expect(searchButton()).toBeUndefined();
		const input = () => screen.root.findByType(TextInput);
		await renderer.act(async () => { input().props.onChangeText("  dune  "); });
		expect(listIDs()).toEqual(["3", "1"]);
		await renderer.act(async () => { input().props.onChangeText("arrival"); });
		expect(listIDs()).toEqual(["2"]);
		await renderer.act(async () => { input().props.onChangeText("no matches"); });
		expect(listIDs()).toEqual([]);
		await renderer.act(async () => { input().props.onChangeText(""); });
		expect(listIDs()).toEqual(["3", "2", "1"]);
		await renderer.act(async () => { input().props.onChangeText("dune"); });
		await renderer.act(async () => {
			screen.root.findByProps({ accessibilityLabel: "Cancel post search" }).props.onPress();
		});
		expect(listIDs()).toEqual(["3", "2", "1"]);
		expect(searchButton().props.disabled).toBe(false);
		expect(global.fetch).toHaveBeenCalledTimes(6);
		await renderer.act(async () => {
			mockBlur();
			mockFocus();
			await flushPromises();
		});
		// A complete cache is searchable while refreshing on re-entry.
		expect(searchButton().props.disabled).toBe(false);
	}
	finally {
		await renderer.act(async () => { screen?.unmount(); });
		global.fetch = previousFetch;
		jest.useRealTimers();
	}
});

const cacheIdentity = ["", "https://micro.blog/micropub", ""];
const cachedPost = (id, text) => ({
	id, text, display_text: text, url: `https://example.com/${id}`,
	posted_at: `2026-09-${id.padStart(2, "0")}`,
	published_at: `2026-09-${id.padStart(2, "0")}T12:00:00Z`, cover_url: ""
});

it("loads the file immediately and stops each source at its own cached newest post", async () => {
	jest.useFakeTimers({ doNotFake: ["setImmediate"] });
	await AsyncStorage.clear();
	await writeProfilePostsCache(cacheIdentity, [
		{ ...cachedPost("3", "Old [Dune Messiah](https://micro.blog/books/3)"), id: 3 },
		{ ...cachedPost("2", "Old [Arrival](https://themoviedb.org/movie/2)"), id: 2 },
		{ ...cachedPost("1", "Reading [Dune](https://micro.blog/books/1)"), id: 1 }
	]);
	RNFS.writeFile.mockClear();
	const previousFetch = global.fetch;
	const pages = [
		[post("4", "New [Book](https://micro.blog/books/4)")],
		[post("2", "Updated [Arrival](https://themoviedb.org/movie/2)")],
		[],
		[post("3", "Updated [Dune Messiah](https://micro.blog/books/3)")]
	];
	for (const page of pages) {
		for (const item of page) item.properties.uid[0] = Number(item.properties.uid[0]);
	}
	global.fetch = jest.fn(async () => ({ json: async () => ({ items: pages.shift() }) }));
	let screen;
	try {
		await renderer.act(async () => {
			screen = renderer.create(<ProfileScreen navigation={{ setOptions: jest.fn() }} />);
			await flushPromises();
		});
		expect(screen.root.findByType(FlatList).props.data.map(item => item.id)).toEqual(["3", "2", "1"]);
		for (let page = 0; page < 4; page++) {
			await renderer.act(async () => {
				jest.advanceTimersByTime(500);
				await flushPromises();
			});
		}
		expect(global.fetch).toHaveBeenCalledTimes(4);
		expect(global.fetch.mock.calls[3][0]).toContain("offset=1");
		const merged = screen.root.findByType(FlatList).props.data;
		expect(merged.map(item => item.id)).toEqual(["4", "3", "2", "1"]);
		expect(merged[1].display_text).toContain("Updated Dune Messiah");
		expect(merged[2].display_text).toContain("Updated Arrival");
		expect(RNFS.writeFile).toHaveBeenCalledTimes(1);
		expect(JSON.parse([...cacheFiles.values()][0]).posts).toEqual(merged);
	}
	finally {
		await renderer.act(async () => { screen?.unmount(); });
		global.fetch = previousFetch;
		jest.useRealTimers();
	}
});

it.each(["failure", "blur"])("preserves the complete file after a refresh %s", async mode => {
	await AsyncStorage.clear();
	const cached = [cachedPost("1", "Reading https://micro.blog/books/1")];
	await writeProfilePostsCache(cacheIdentity, cached);
	RNFS.writeFile.mockClear();
	const previousFetch = global.fetch;
	let finish;
	global.fetch = jest.fn(() => new Promise(resolve => { finish = resolve; }));
	let screen;
	try {
		await renderer.act(async () => {
			screen = renderer.create(<ProfileScreen navigation={{ setOptions: jest.fn() }} />);
			await flushPromises();
		});
		await renderer.act(async () => {
			if (mode === "blur") mockBlur();
			finish(mode === "failure" ? { ok: false } : { json: async () => ({ items: [] }) });
			await flushPromises();
		});
		expect(RNFS.writeFile).not.toHaveBeenCalled();
		expect(JSON.parse([...cacheFiles.values()][0]).posts).toEqual(cached);
		expect(screen.root.findByType(FlatList).props.data).toEqual(cached);
	}
	finally {
		await renderer.act(async () => { screen?.unmount(); });
		global.fetch = previousFetch;
	}
});
