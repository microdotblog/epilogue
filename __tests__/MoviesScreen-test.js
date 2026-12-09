import React from "react";
import { Alert, DeviceEventEmitter, FlatList, Modal, Platform, Share, Text, TextInput } from "react-native";
import { MenuView } from "@react-native-menu/menu";
import { InAppBrowser } from "react-native-inappbrowser-reborn";
import { RectButton } from "react-native-gesture-handler";
import FastImage from "react-native-fast-image";
import RNFS from "react-native-fs";
import renderer from "react-test-renderer";
import { BookshelfPopupMenu } from "../src/BookshelfPopupMenu";
import HighlightingText from "../src/components/text/highlighting_text";
import { keys } from "../src/Constants";
import { ContextMenu } from "../src/ContextMenu";
import { WatchlistToast } from "../src/MovieRow";
import { removeMovieFromWatchlist } from "../src/MovieWatchlist";
import { profilePostSavedEvent } from "../src/ProfilePosts";
import { ProfilePostRow } from "../src/ProfilePostRow";
import { MoviesScreen } from "../src/screens/MoviesScreen";
import { PostScreen } from "../src/screens/PostScreen";
import { TVEpisodesScreen } from "../src/screens/TVEpisodesScreen";
import { TVSeasonsScreen } from "../src/screens/TVSeasonsScreen";
import epilogueStorage from "../src/Storage";
import { SwipeableRemoveRow } from "../src/SwipeableRemoveRow";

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
	},
	useScrollToTop: jest.fn()
}));
jest.mock("../src/ProfileHeaderButton", () => ({ useProfileHeader: jest.fn() }));
jest.mock("@react-navigation/elements", () => ({ useHeaderHeight: () => 0 }));
jest.mock("../src/Storage", () => ({ get: jest.fn(), set: jest.fn(), remove: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 })
}));
const mockShowMenu = jest.fn();
jest.mock("@react-native-menu/menu", () => {
	const React = require("react");
	return {
		MenuView: React.forwardRef((props, ref) => {
			React.useImperativeHandle(ref, () => ({ show: mockShowMenu }));
			return null;
		})
	};
});

const originalFetch = global.fetch;
const originalOS = Platform.OS;
const identity = ["reader", "https://micro.blog/micropub", "https://example.com/"];
let screen;

beforeEach(() => {
	const settings = {
		[keys.currentUsername]: identity[0],
		[keys.micropubURL]: identity[1],
		[keys.currentBlogID]: identity[2],
		[keys.currentBlogName]: "Example",
		[keys.authToken]: "test-token",
		[keys.micropubToken]: "micropub-token"
	};
	epilogueStorage.get.mockImplementation(async key => settings[key]);
	epilogueStorage.set.mockImplementation(async (key, value) => { settings[key] = value; });
	epilogueStorage.remove.mockImplementation(async key => { delete settings[key]; });
});

afterEach(async () => {
	await renderer.act(async () => screen?.unmount());
	jest.useRealTimers();
	global.fetch = originalFetch;
	Platform.OS = originalOS;
	jest.restoreAllMocks();
	jest.clearAllMocks();
});

it("opens blogged movies and saves TMDB and Letterboxd Discovery rows to Watchlist", async () => {
	jest.useFakeTimers({ doNotFake: ["setImmediate"] });
	const postURL = "https://example.com/review";
	const externalURL = "https://letterboxd.com/film/a-film/";
	const tmdbURL = "https://www.themoviedb.org/movie/42";
	const discoveryURL = "https://themoviedb.org/movie/42-a-film/?language=en-US";
	const postText = `Finished watching: [A blogged movie](${tmdbURL}) 🎬`;
	const avatar = "https://example.com/avatar.jpg";
	const poster = "https://example.com/poster.jpg";
	global.fetch = jest.fn(async () => ({ json: async () => ({
		items: [
			{ id: 1, title: "A blogged movie", url: postURL, content_text: "A movie overview.", authors: [{ name: "Blogger", avatar }],
				_microblog: { link_url: postURL, poster_url: poster, username: "viewer", tmdb_url: discoveryURL,
					letterboxd_url: externalURL, post_text: postText } },
			{ id: 2, title: "A film", url: externalURL, _microblog: { letterboxd_url: externalURL } }
		]
	}) }));
	const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
	await renderer.act(async () => { screen = renderer.create(<MoviesScreen navigation={navigation} />); });
	const list = screen.root.findByType(FlatList).props;
	list.renderItem({ item: list.data[0] }).props.onPress();
	expect(navigation.navigate).toHaveBeenCalledWith("PostDetails", {
		post: { url: postURL, avatar, author: "Blogger", username: "viewer" },
		movie: expect.objectContaining({ title: "A blogged movie", largeImage: poster, overview: "A movie overview.",
			tmdbURL: discoveryURL, letterboxdURL: externalURL, postText })
	});
	expect(InAppBrowser.open).not.toHaveBeenCalled();
	list.renderItem({ item: list.data[1] }).props.onPress();
	expect(InAppBrowser.open).toHaveBeenCalledWith(externalURL, { animated: true });

	const [bloggedMenu, letterboxdMenu] = screen.root.findAllByType(ContextMenu).map(menu => menu.props);
	expect(bloggedMenu.actions.map(action => action.title)).toEqual(["New Post", "Add to Watchlist"]);
	expect(letterboxdMenu.actions.map(action => action.title)).toEqual(["New Post", "Add to Watchlist"]);
	await renderer.act(async () => letterboxdMenu.onPress({ nativeEvent: { index: 0 } }));
	expect(await epilogueStorage.get(keys.currentText)).toContain(`[A film](${externalURL})`);

	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	global.fetch.mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ id: "1" }) });
	await renderer.act(async () => bloggedMenu.onPress({ nativeEvent: { index: 1 } }));
	const [url, options] = global.fetch.mock.lastCall;
	expect(url).toBe("https://micro.blog/movies/watchlist");
	expect(JSON.parse(options.body)).toEqual({ title: "A blogged movie", url: tmdbURL, poster_url: poster });

	global.fetch.mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({ id: "2" }) });
	await renderer.act(async () => letterboxdMenu.onPress({ nativeEvent: { index: 1 } }));
	const [letterboxdEndpoint, letterboxdOptions] = global.fetch.mock.lastCall;
	expect(letterboxdEndpoint).toBe("https://micro.blog/movies/watchlist");
	expect(JSON.parse(letterboxdOptions.body)).toEqual({ title: "A film", url: externalURL });
	const toast = () => screen.root.findByType(WatchlistToast);
	expect(toast().props.toast).toEqual({ title: "Added to Watchlist", movieTitle: "A film" });
	expect(toast().findAllByProps({ pointerEvents: "none" }).length).toBeGreaterThan(0);
	expect(alert).not.toHaveBeenCalled();

	await renderer.act(async () => { jest.advanceTimersByTime(2000); });
	global.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: "2" }) });
	await renderer.act(async () => letterboxdMenu.onPress({ nativeEvent: { index: 1 } }));
	expect(toast().props.toast).toEqual({ title: "Already on Watchlist", movieTitle: "A film" });
	await renderer.act(async () => { jest.advanceTimersByTime(1000); });
	expect(toast().props.toast).not.toBeNull();
	await renderer.act(async () => { jest.advanceTimersByTime(2000); });
	expect(toast().props.toast).toBeNull();

	global.fetch.mockResolvedValue({ json: async () => ({ items: [
		{ id: "movie-1", title: "A movie", _microblog: { tmdb_url: tmdbURL, post_text: postText } },
		{ id: "tv-1", title: "A series", _microblog: { seasons_count: 2 } }
	] }) });
	const input = screen.root.findByType(TextInput);
	input.props.onChangeText("movie");
	await renderer.act(async () => input.props.onSubmitEditing());
	const search = screen.root.findByType(FlatList).props;
	await renderer.act(async () => search.onRefresh());
	expect(global.fetch).toHaveBeenLastCalledWith("https://micro.blog/movies/search?q=movie", {
		headers: { Authorization: "Bearer test-token" }
	});
	search.renderItem({ item: search.data[0] }).props.onPress();
	expect(navigation.navigate).toHaveBeenLastCalledWith("MovieDetails", { movie: expect.objectContaining({ id: "movie-1", tmdbURL, postText }) });
	search.renderItem({ item: search.data[1] }).props.onPress();
	expect(navigation.navigate).toHaveBeenLastCalledWith("TVSeasons", { movie: expect.objectContaining({ id: "tv-1" }) });
});

it("starts a new post from search and adds movies and TV shows to the Watchlist feed", async () => {
	Platform.OS = "android";
	const endpoint = "https://micro.blog/movies/watchlist";
	const poster = "https://image.tmdb.org/t/p/w185/poster.jpg";
	const filmURL = "https://www.themoviedb.org/movie/42";
	const seriesURL = "https://www.themoviedb.org/tv/42";
	const seriesPost = `Finished watching: [A series](${seriesURL}) 📺`;
	const results = [
		{ id: "movie-42", title: "A film", image: poster, _microblog: { tmdb_url: filmURL } },
		{ id: "tv-42", title: "A series", _microblog: { tmdb_url: seriesURL, post_text: seriesPost } }
	];
	const saved = [];
	global.fetch = jest.fn(async (url, options) => {
		if (url.includes("/movies/search")) return { ok: true, json: async () => ({ items: results }) };
		if (url !== endpoint) return { ok: true, json: async () => ({ items: [] }) };
		if (options.method === "POST") {
			const movie = JSON.parse(options.body);
			saved.unshift({
				id: String(saved.length + 1), title: movie.title, image: movie.poster_url, url: movie.url,
				_microblog: { tmdb_id: "42", tmdb_url: movie.url }
			});
			return { ok: true, status: 201, json: async () => saved[0] };
		}
		return { ok: true, json: async () => ({ items: saved }) };
	});

	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
	await renderer.act(async () => { screen = renderer.create(<MoviesScreen navigation={navigation} />); });
	const input = screen.root.findByType(TextInput).props;
	input.onChangeText("a title");
	await renderer.act(async () => input.onSubmitEditing());
	const list = () => screen.root.findByType(FlatList).props;
	const resultMenu = index => screen.root.findAllByType(ContextMenu)[index].props;
	for (const index of [0, 1]) {
		expect(resultMenu(index).actions.map(action => action.title)).toEqual(["New Post", "Add to Watchlist"]);
	}
	const searchRow = screen.root.findAllByType(ContextMenu)[0];
	const rowPressable = searchRow.find(node => typeof node.props.onLongPress === "function");
	await renderer.act(async () => rowPressable.props.onLongPress({ nativeEvent: { pageX: 100, pageY: 200 } }));
	const menuModal = searchRow.findByType(Modal);
	expect(menuModal.props.visible).toBe(true);
	expect(menuModal.findAllByType(Text).map(label => label.props.children)).toEqual(["New Post", "Add to Watchlist"]);
	expect(navigation.navigate).not.toHaveBeenCalled();
	await renderer.act(async () => menuModal.props.onRequestClose());

	await epilogueStorage.set(keys.currentPostURL, "https://example.com/old-post");
	await renderer.act(async () => resultMenu(1).onPress({ nativeEvent: { index: 0 } }));
	expect(await epilogueStorage.get(keys.currentText)).toBe(seriesPost);
	expect(await epilogueStorage.get(keys.currentPostURL)).toBeUndefined();
	expect(navigation.navigate).toHaveBeenCalledWith("Post", { books: [] });

	for (const index of [0, 1]) {
		await renderer.act(async () => resultMenu(index).onPress({ nativeEvent: { index: 1 } }));
		expect(screen.root.findByType(WatchlistToast).props.toast).toEqual({ title: "Added to Watchlist", movieTitle: results[index].title });
	}
	expect(alert).not.toHaveBeenCalled();
	const posts = global.fetch.mock.calls.filter(([url, options]) => url === endpoint && options.method === "POST");
	expect(posts).toHaveLength(2);
	expect(posts[0][1].headers).toMatchObject({ Authorization: "Bearer test-token", "Content-Type": "application/json" });
	expect(posts.map(([, options]) => JSON.parse(options.body))).toEqual([
		{ title: "A film", url: filmURL, poster_url: poster },
		{ title: "A series", url: seriesURL }
	]);

	const menu = screen.root.findByType(BookshelfPopupMenu).props;
	await renderer.act(async () => menu.onSelect(menu.bookshelves.find(view => view.id === "watchlist")));
	expect(global.fetch).toHaveBeenLastCalledWith(endpoint, {
		headers: { Authorization: "Bearer test-token", Accept: "application/feed+json, application/json" },
		signal: expect.anything()
	});
	expect(screen.root.findByType(TextInput).props.placeholder).toBe("Search for movies or TV shows");
	const savedItems = list().data;
	const fetchCount = global.fetch.mock.calls.length;
	expect(savedItems.map(item => item.title)).toEqual(["A series", "A film"]);
	list().renderItem({ item: savedItems[0] }).props.onPress();
	expect(navigation.navigate).toHaveBeenLastCalledWith("TVSeasons", {
		movie: expect.objectContaining({ title: "A series", tmdbId: "42" })
	});
	mockBlur();
	await renderer.act(async () => mockFocus());
	expect(global.fetch).toHaveBeenCalledTimes(fetchCount);

	list().renderItem({ item: savedItems[1] }).props.onPress();
	expect(navigation.navigate).toHaveBeenLastCalledWith("MovieDetails", {
		movie: expect.objectContaining({ title: "A film", largeImage: poster })
	});
	mockBlur();
	await renderer.act(async () => mockFocus());
	expect(global.fetch).toHaveBeenCalledTimes(fetchCount);
	expect(list().data).toBe(savedItems);

	await renderer.act(async () => list().onRefresh());
	expect(global.fetch).toHaveBeenCalledTimes(fetchCount + 1);

	list().renderItem({ item: list().data[1] }).props.onPress();
	mockBlur();
	DeviceEventEmitter.emit(profilePostSavedEvent);
	await renderer.act(async () => mockFocus());
	expect(global.fetch).toHaveBeenCalledTimes(fetchCount + 2);

	const film = list().data[1];
	list().renderItem({ item: film }).props.onPress();
	mockBlur();
	global.fetch.mockResolvedValueOnce({ ok: true, status: 204 });
	await renderer.act(async () => removeMovieFromWatchlist(film.id));
	await renderer.act(async () => mockFocus());
	expect(global.fetch).toHaveBeenCalledTimes(fetchCount + 3);
	expect(list().data.map(item => item.title)).toEqual(["A series"]);
});

it.each(["ios", "android"])("posts and removes saved Watchlist movies from the row menu and swipe action on %s", async platform => {
	Platform.OS = platform;
	const endpoint = "https://micro.blog/movies/watchlist";
	const letterboxdURL = "https://letterboxd.com/film/a-film/";
	const tmdbId = "9007199254740993";
	let items = [
		{ id: "12", title: "A film", _microblog: { letterboxd_url: letterboxdURL } },
		{ id: tmdbId, title: "A show", _microblog: { tmdb_url: "https://www.themoviedb.org/tv/12" } }
	];
	global.fetch = jest.fn(async (url, options) => {
		if (options.method === "DELETE") {
			items = items.filter(item => `${endpoint}/${item.id}` !== url);
			return { ok: true, status: 204 };
		}
		return { ok: true, json: async () => ({ items: url === endpoint ? items : [] }) };
	});
	const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
	await renderer.act(async () => { screen = renderer.create(<MoviesScreen navigation={navigation} />); });
	const picker = screen.root.findByType(BookshelfPopupMenu).props;
	await renderer.act(async () => picker.onSelect(picker.bookshelves.find(view => view.id === "watchlist")));

	const rows = () => screen.root.findAllByType(SwipeableRemoveRow);
	const filmRow = rows()[0];
	const menu = filmRow.findByType(platform === "ios" ? ContextMenu : MenuView).props;
	expect(menu.actions.map(action => action.title)).toEqual(["New Post", "Remove"]);
	expect(menu.actions[1].attributes.destructive).toBe(true);
	const selectMenuItem = (index, event) => platform === "ios"
		? menu.onPress({ nativeEvent: { index } })
		: menu.onPressAction({ nativeEvent: { event } });
	if (platform === "android") {
		await renderer.act(async () => filmRow.find(node => typeof node.props.onLongPress === "function").props.onLongPress());
		expect(mockShowMenu).toHaveBeenCalledTimes(1);
		expect(navigation.navigate).not.toHaveBeenCalled();
	}

	await renderer.act(async () => selectMenuItem(0, "post"));
	expect(await epilogueStorage.get(keys.currentText)).toBe(`Watched: [A film](${letterboxdURL}) 🍿`);
	expect(navigation.navigate).toHaveBeenCalledWith("Post", { books: [] });

	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	global.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Try again later" }) });
	await renderer.act(async () => selectMenuItem(1, "remove"));
	expect(rows()).toHaveLength(2);
	expect(alert).toHaveBeenCalledWith("Couldn’t remove from Watchlist", "Try again later");

	await renderer.act(async () => selectMenuItem(1, "remove"));
	expect(rows()).toHaveLength(1);
	expect(global.fetch).toHaveBeenLastCalledWith(endpoint + "/12", expect.objectContaining({
		method: "DELETE", headers: expect.objectContaining({ Authorization: "Bearer test-token" })
	}));

	const trash = rows()[0].findByType(RectButton);
	expect(trash.findAllByProps({ accessibilityLabel: "Remove from Watchlist" })).not.toHaveLength(0);
	await renderer.act(async () => trash.props.onPress());
	expect(global.fetch).toHaveBeenLastCalledWith(endpoint + "/" + tmdbId, expect.objectContaining({ method: "DELETE" }));
	expect(screen.root.findByType(FlatList).props.data).toEqual([]);
});

it("prefills posts for seasons and episodes and saves individual episodes to Watchlist", async () => {
	const seriesURL = "https://www.themoviedb.org/tv/42";
	const episodeURL = seriesURL + "/season/2/episode/1";
	const seasonPost = `Watched: [A show Season 2](${seriesURL}/season/2) 📺`;
	const episodePost = `Watched: [A show S2E1, Pilot](${episodeURL}) 📺`;
	const episodeTitle = "A show S2E1: Pilot";
	const poster = "https://image.tmdb.org/t/p/w185/episode.jpg";
	const endpoint = "https://micro.blog/movies/watchlist";
	const saved = [];
	global.fetch = jest.fn(async (url, options) => {
		if (options.method === "POST") {
			saved.push({ id: "1", title: episodeTitle, image: poster, _microblog: { tmdb_url: episodeURL } });
			return { ok: true, status: 201, json: async () => saved[0] };
		}
		const feeds = {
			"https://micro.blog/movies/discover/42": {
				items: [{ id: "season", title: "Season 2", _microblog: { season_number: 2, post_text: seasonPost } }]
			},
			"https://micro.blog/movies/discover/42/seasons/2": {
				items: [{ id: "episode", title: episodeTitle, image: "https://micro.blog/photos/100x/episode.jpg",
					_microblog: { tmdb_url: episodeURL, post_text: episodePost, still_url: poster } }]
			},
			[endpoint]: { items: saved }
		};
		return { ok: true, json: async () => feeds[url] || { items: [] } };
	});
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const navigation = {
		navigate: jest.fn(),
		setOptions: jest.fn(),
		addListener: (_event, callback) => {
			callback();
			return () => {};
		}
	};
	const route = { params: { movie: { title: "A show", tmdbId: "42", tmdbURL: seriesURL } } };
	await renderer.act(async () => { screen = renderer.create(<TVSeasonsScreen navigation={navigation} route={route} />); });
	const seasonMenu = screen.root.findByType(ContextMenu).props;
	expect(seasonMenu.actions.map(action => action.title)).toEqual(["New Post"]);
	await renderer.act(async () => seasonMenu.onPress({ nativeEvent: { index: 0 } }));
	expect(await epilogueStorage.get(keys.currentText)).toBe(seasonPost);
	seasonMenu.children.props.onPress();
	const [screenName, episodeListParams] = navigation.navigate.mock.lastCall;
	expect(screenName).toBe("TVEpisodes");

	await renderer.act(async () => screen.update(<TVEpisodesScreen navigation={navigation} route={{ params: episodeListParams }} />));
	const episodeMenu = screen.root.findByType(ContextMenu).props;
	expect(episodeMenu.actions.map(action => action.title)).toEqual(["New Post", "Add to Watchlist"]);
	await renderer.act(async () => episodeMenu.onPress({ nativeEvent: { index: 0 } }));
	expect(await epilogueStorage.get(keys.currentText)).toBe(episodePost);
	await renderer.act(async () => episodeMenu.onPress({ nativeEvent: { index: 1 } }));
	expect(screen.root.findByType(WatchlistToast).props.toast).toEqual({ title: "Added to Watchlist", movieTitle: episodeTitle });
	expect(alert).not.toHaveBeenCalled();
	expect(global.fetch).toHaveBeenLastCalledWith(endpoint, expect.objectContaining({
		method: "POST",
		body: JSON.stringify({ url: episodeURL, title: episodeTitle, poster_url: poster })
	}));

	await renderer.act(async () => screen.update(<MoviesScreen navigation={navigation} />));
	const menu = screen.root.findByType(BookshelfPopupMenu).props;
	await renderer.act(async () => menu.onSelect(menu.bookshelves.find(view => view.id === "watchlist")));
	const list = screen.root.findByType(FlatList).props;
	list.renderItem({ item: list.data[0] }).props.onPress();
	expect(navigation.navigate).toHaveBeenLastCalledWith("TVEpisodeDetails", {
		episode: expect.objectContaining({ title: episodeTitle, tmdbURL: episodeURL, largeImage: poster })
	});
});

it.each(["watched", "watchlist"])("runs a Movies search from %s", async view => {
	const searchURL = "https://micro.blog/movies/search?q=Arrival";
	let finishDiscovery;
	global.fetch = jest.fn(async url => {
		if (url === "https://micro.blog/movies/discover") {
			return new Promise(resolve => { finishDiscovery = resolve; });
		}
		const items = url === searchURL ? [{ id: "movie-42", title: "Arrival" }] : [];
		return { ok: true, json: async () => ({ items }) };
	});

	const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
	await renderer.act(async () => { screen = renderer.create(<MoviesScreen navigation={navigation} />); });
	const menu = () => screen.root.findByType(BookshelfPopupMenu).props;
	await renderer.act(async () => menu().onSelect(menu().bookshelves.find(item => item.id === view)));
	const input = screen.root.findByType(TextInput).props;
	expect(input.placeholder).toBe("Search for movies or TV shows");

	input.onChangeText("Arrival");
	expect(menu().selectedBookshelfID).toBe(view);
	await renderer.act(async () => input.onSubmitEditing());
	expect(menu().selectedBookshelfID).toBe("movies");
	expect(global.fetch.mock.calls.filter(([url]) => url === searchURL)).toHaveLength(1);

	await renderer.act(async () => finishDiscovery({ json: async () => ({ items: [{ id: "discover", title: "A discovered movie" }] }) }));
	expect(screen.root.findByType(FlatList).props.data.map(item => item.title)).toEqual(["Arrival"]);
});

it("rebuilds older Watched caches to include Letterboxd short links and Callsheet", async () => {
	RNFS.readFile.mockResolvedValueOnce(JSON.stringify({ version: 1, identity, posts: [] }));
	global.fetch = jest.fn(async url => {
		const filter = new URL(url).searchParams.get("filter");
		const offset = new URL(url).searchParams.get("offset");
		const links = { "boxd.it": "https://boxd.it/Film", "callsheetapp.com": "https://callsheetapp.com/movie/42" };
		const items = links[filter] && offset === "0" ? [{ properties: {
			uid: [filter],
			url: ["https://example.com/" + filter],
			content: [`Watched: [A movie](${links[filter]})`],
			published: [filter === "boxd.it" ? "2026-12-01T12:00:00Z" : "2026-12-02T12:00:00Z"]
		} }] : [];
		return { ok: true, json: async () => ({ items }) };
	});

	const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
	await renderer.act(async () => { screen = renderer.create(<MoviesScreen navigation={navigation} />); });
	const menu = screen.root.findByType(BookshelfPopupMenu).props;
	await renderer.act(async () => menu.onSelect(menu.bookshelves.find(view => view.id === "watched")));
	expect(screen.root.findByType(FlatList).props.data.map(item => item.id)).toEqual(["callsheetapp.com", "boxd.it"]);
});

it("switches between discovery and watched posts and refetches watched posts after invalidation", async () => {
	const files = new Map();
	RNFS.readFile.mockImplementation(async path => files.get(path));
	RNFS.writeFile.mockImplementation(async (path, data) => { files.set(path, data); });
	RNFS.unlink.mockImplementation(async path => { files.delete(path); });

	const post = (id, text, date, thumbnail = "https://example.com/poster.jpg") => ({
		properties: {
			uid: [id],
			content: [text],
			published: [`2026-11-${date}T12:00:00Z`],
			url: [`https://example.com/${id}`],
			"microblog-thumbnail": [thumbnail]
		}
	});
	const poster = encodeURIComponent("https://image.tmdb.org/t/p/w154/poster.jpg");
	const tmdbThumbnail = `https://micro.blog/photos/200x/${poster}`;
	const tmdbPost = post(1, "Watched: [Arrival](https://themoviedb.org/movie/1) 🎬", "01", tmdbThumbnail);
	const letterboxdPost = post(2, "Watched: [Jaws](https://letterboxd.com/film/jaws/)", "02");
	let reviews = [tmdbPost, letterboxdPost];
	const discovery = { id: "discover", title: "Discover a film" };
	global.fetch = jest.fn(async (url, options) => {
		if (url.includes("/movies/discover")) return { json: async () => ({ items: [discovery] }) };
		if (options.method === "POST") {
			const fields = JSON.parse(options.body);
			reviews = reviews.filter(post => post.properties.url[0] !== fields.url);
			return { ok: true };
		}
		expect(url).toContain("mp-destination=https%3A%2F%2Fexample.com%2F");
		expect(options.headers.Authorization).toBe("Bearer micropub-token");
		const filter = url.match(/filter=([^&]+)/)[1];
		const offset = Number(url.match(/offset=(\d+)/)[1]);
		const items = reviews.filter(item => item.properties.content[0].includes(filter)).slice(offset, offset + 1);
		return { json: async () => ({ items }) };
	});

	const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
	await renderer.act(async () => { screen = renderer.create(<MoviesScreen navigation={navigation} />); });
	const menu = () => screen.root.findByType(BookshelfPopupMenu).props;
	const title = () => navigation.setOptions.mock.calls.at(-1)[0].headerTitle().props.accessibilityLabel;
	const list = () => screen.root.findByType(FlatList).props;
	const select = async index => {
		await renderer.act(async () => menu().onSelect(menu().bookshelves[index]));
	};
	expect(title()).toBe("Movies");
	expect(menu().bookshelves.map(item => item.title)).toEqual(["Movies", "Watched", "Watchlist"]);
	expect(list().data.map(item => item.id)).toEqual(["discover"]);

	await select(1);
	expect(title()).toBe("Watched");
	expect(menu().selectedBookshelfID).toBe("watched");
	expect(screen.root.findByType(TextInput).props.placeholder).toBe("Search for movies or TV shows");
	expect(list().data.map(item => item.id)).toEqual(["2", "1"]);
	expect(list().data[1]).toMatchObject({ display_text: "Watched: Arrival ", cover_url: tmdbThumbnail });
	expect(files.has("/tmp/cache/ProfilePosts/WatchedPosts-example.com.json")).toBe(true);
	expect(screen.root.findAllByType(ProfilePostRow)[0].props.item.id).toBe("2");
	expect(screen.root.findAllByType(FastImage).map(image => image.props.source.uri)).toEqual([
		"https://example.com/poster.jpg",
		tmdbThumbnail
	]);
	const fetchCount = global.fetch.mock.calls.length;
	await select(0);
	expect(list().data.map(item => item.id)).toEqual(["discover"]);
	await select(1);
	expect(list().data.map(item => item.id)).toEqual(["2", "1"]);
	expect(global.fetch).toHaveBeenCalledTimes(fetchCount);

	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const deleteRow = screen.root.findAllByType(ProfilePostRow).find(post => post.props.item.id === "2");
	const swipeDelete = deleteRow.findByType(RectButton);
	expect(swipeDelete.findAllByProps({ accessibilityLabel: "Delete post" })).not.toHaveLength(0);
	await renderer.act(async () => swipeDelete.props.onPress());
	expect(global.fetch).toHaveBeenCalledTimes(fetchCount);
	const confirm = alert.mock.lastCall[2].find(button => button.style === "destructive");
	await renderer.act(async () => confirm.onPress());
	expect(list().data.map(item => item.id)).toEqual(["1"]);

	await renderer.act(async () => list().onRefresh());
	expect(list().data.map(item => item.id)).toEqual(["1"]);
	expect(RNFS.unlink).toHaveBeenCalledWith("/tmp/cache/ProfilePosts/WatchedPosts-example.com.json");

	const row = screen.root.findByType(ProfilePostRow);
	const button = row.findAllByProps({ accessibilityRole: "button" }).find(node => node.props.onPress);
	await renderer.act(async () => button.props.onPress());
	expect(navigation.navigate).toHaveBeenCalledWith("Post", { books: [] });
	navigation.navigate.mockClear();

	const contextMenu = row.findByType(ContextMenu).props;
	expect(contextMenu.actions.map(action => action.title)).toEqual(["Share", "Edit Post", "Delete"]);
	let dismissShare;
	const share = jest.spyOn(Share, "share").mockImplementation(() => new Promise(resolve => { dismissShare = resolve; }));
	await renderer.act(async () => { contextMenu.onPress({ nativeEvent: { index: 0 } }); });
	expect(share).toHaveBeenCalledWith({ url: tmdbPost.properties.url[0] });
	expect(screen.root.findAllByProps({ pointerEvents: "box-only" })).not.toHaveLength(0);
	await renderer.act(async () => dismissShare({ action: Share.dismissedAction }));
	expect(screen.root.findAllByProps({ pointerEvents: "box-only" })).toHaveLength(0);
	expect(navigation.navigate).not.toHaveBeenCalled();
	await renderer.act(async () => contextMenu.onPress({ nativeEvent: { index: 1 } }));
	expect(navigation.navigate).toHaveBeenCalledWith("Post", { books: [] });
	mockBlur();

	const editorNav = { ...navigation, isFocused: () => true, addListener: () => () => {}, goBack: jest.fn() };
	let editor;
	try {
		await renderer.act(async () => {
			editor = renderer.create(<PostScreen navigation={editorNav} route={{ params: { books: [] } }} />);
		});
		const text = editor.root.findByType(HighlightingText);
		expect(text.props.value).toBe(tmdbPost.properties.content[0]);
		jest.spyOn(text.instance, "getText").mockResolvedValue("Updated without the movie link.");
		const submit = editorNav.setOptions.mock.calls.at(-1)[0].headerRight();
		expect(submit.props.children.props.children).toBe("Update");
		await renderer.act(async () => submit.props.onPress());
		expect(editorNav.goBack).toHaveBeenCalled();
		expect(files.has("/tmp/cache/ProfilePosts/WatchedPosts-example.com.json")).toBe(false);
	} finally {
		await renderer.act(async () => editor?.unmount());
	}

	await renderer.act(async () => mockFocus());
	expect(list().data).toEqual([]);
	expect(list().ListEmptyComponent.props.children).toBe("No watched posts yet.");
});

it("opens the Android system menu on hold and shares the post permalink", async () => {
	Platform.OS = "android";
	const item = {
		url: "https://example.com/movie-review",
		text: "Watched: Arrival",
		display_text: "Watched: Arrival",
		posted_at: "2026-11-01"
	};
	const navigation = { navigate: jest.fn() };
	const share = jest.fn();
	const confirmDelete = jest.fn();
	await renderer.act(async () => {
		screen = renderer.create(<ProfilePostRow item={item} navigation={navigation} styles={{}} onShare={share} onDelete={confirmDelete} />);
	});
	const button = screen.root.findAllByProps({ accessibilityRole: "button" }).find(node => node.props.onLongPress);
	await renderer.act(async () => button.props.onLongPress());
	expect(mockShowMenu).toHaveBeenCalledTimes(1);
	expect(navigation.navigate).not.toHaveBeenCalled();

	const menu = screen.root.findByType(MenuView).props;
	expect(menu.actions.map(action => action.title)).toEqual(["Share", "Edit Post", "Delete"]);
	expect(menu.actions[2].attributes.destructive).toBe(true);
	await renderer.act(async () => menu.onPressAction({ nativeEvent: { event: "share" } }));
	expect(share).toHaveBeenCalledWith(item.url);
	await renderer.act(async () => menu.onPressAction({ nativeEvent: { event: "edit" } }));
	expect(navigation.navigate).toHaveBeenCalledWith("Post", { books: [] });
	await renderer.act(async () => menu.onPressAction({ nativeEvent: { event: "delete" } }));
	expect(confirmDelete).toHaveBeenCalledWith(item.url);
});

it("shows a retry action after a failed movie load and preserves rows on refresh failure", async () => {
  global.fetch = jest.fn().mockRejectedValueOnce(new Error("offline"));
  const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
  await renderer.act(async () => { screen = renderer.create(<MoviesScreen navigation={navigation} />); });
  const retry = () => screen.root.findAllByProps({ accessibilityRole: "button" }).find(node => node.findAllByType(Text).some(text => text.props.children === "Retry"));
  expect(retry()).toBeDefined();
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ items: [{ id: "m1", title: "A movie" }] }) });
  await renderer.act(async () => retry().props.onPress());
  expect(screen.root.findByType(FlatList).props.data[0].title).toBe("A movie");
  expect(retry()).toBeUndefined();
  global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  await renderer.act(async () => screen.root.findByType(FlatList).props.onRefresh());
  expect(screen.root.findByType(FlatList).props.data[0].title).toBe("A movie");
  expect(screen.root.findByType(FlatList).props.refreshing).toBe(false);
  expect(retry()).toBeDefined();
});
