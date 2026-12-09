import AsyncStorage from "@react-native-async-storage/async-storage";
import { MenuView } from "@react-native-menu/menu";
import React from "react";
import { DeviceEventEmitter, FlatList, Linking, Platform, Share, StyleSheet, View } from "react-native";
import renderer from "react-test-renderer";

import { cacheBookshelfDataForID, refreshAllBookshelfCachesInBackground } from "../src/BookshelfCache";
import { keys, libbyConnectedEvent } from "../src/Constants";
import { HomeScreen } from "../src/screens/HomeScreen";
import { BookSearchField } from "../src/BookSearchField";
import { ContextMenu } from "../src/ContextMenu";
import { SwipeableRemoveRow } from "../src/SwipeableRemoveRow";
import { SidebarBookshelvesContext, SidebarVisibleContext } from "../src/navigation/SidebarContext";

jest.mock("@react-navigation/native", () => ({
	useScrollToTop: jest.fn()
}));

jest.mock("../src/BookshelfPopupMenu", () => {
	const React = require("react");
	const { View } = require("react-native");

	return {
		BookshelfPopupMenu: React.forwardRef((props, ref) => {
			React.useImperativeHandle(ref, () => ({
				setEnabled: jest.fn()
			}), []);
			return React.createElement(View, { ...props, testID: "bookshelf-popup" });
		}),
		BookshelfPopupMenuTrigger: ({ children }) => React.createElement(React.Fragment, null, children)
	};
});

jest.mock("../src/BookshelfCache", () => {
	const actual = jest.requireActual("../src/BookshelfCache");
	return {
		...actual,
		cacheBookshelfDataForID: jest.fn(),
		refreshAllBookshelfCachesInBackground: jest.fn(),
		warmAllBookshelfCachesInBackground: jest.fn(),
		writeLatestBooksCache: jest.fn()
	};
});

const flushPromises = () => new Promise(resolve => setImmediate(resolve));

async function flushAsyncWork(count = 4) {
	for (let index = 0; index < count; index++) {
		await flushPromises();
	}
}

function navigationHarness() {
	let focus_handler;
	const navigation = {
		addListener: jest.fn((event, handler) => {
			if (event == "focus") {
				focus_handler = handler;
			}
			return jest.fn();
		}),
		isFocused: jest.fn(() => true),
		navigate: jest.fn(),
		setOptions: jest.fn()
	};

	return {
		focus: () => focus_handler(),
		navigation
	};
}

async function seedHomeStorage(bookshelves, current_bookshelf, auth_token = "old-token") {
	await AsyncStorage.setItem(keys.allBookshelves, JSON.stringify(bookshelves));
	await AsyncStorage.setItem(keys.currentBookshelf, JSON.stringify(current_bookshelf));
	await AsyncStorage.setItem(keys.authToken, auth_token);
	await AsyncStorage.setItem(keys.currentBlogID, "blog-id");
	await AsyncStorage.setItem(keys.blogCount, "1");
	await AsyncStorage.setItem(keys.currentSearch, "keep-current-list");
}

async function storedBookshelf() {
	const value = await AsyncStorage.getItem(keys.currentBookshelf);
	return value == null ? null : JSON.parse(value);
}

function createHomeScreen(navigation) {
	return renderer.create(<HomeScreen navigation={navigation} />, {
		createNodeMock: element => element.type == View ? {} : { clear: jest.fn() }
	});
}

beforeEach(async () => {
	jest.clearAllMocks();
	await AsyncStorage.clear();
});

it("loads blogs and bookshelves after browser sign-in has already verified the account", async () => {
	await AsyncStorage.multiSet([[keys.authToken, "verified-token"], [keys.currentUsername, "reader"]]);
	const previousFetch = global.fetch;
	global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ destination: [], items: [] }) }));
	const { navigation, focus } = navigationHarness();
	let screen;
	try {
		await renderer.act(async () => { screen = createHomeScreen(navigation); });
		await renderer.act(async () => { focus(); await flushAsyncWork(); });
		const urls = global.fetch.mock.calls.map(([url]) => url);
		expect(urls).toContain("https://micro.blog/micropub?q=config");
		expect(urls).toContain("https://micro.blog/books/bookshelves");
		expect(urls).not.toContain("https://micro.blog/account/verify");
	} finally {
		await renderer.act(async () => screen?.unmount());
		global.fetch = previousFetch;
	}
});

it("updates the bookshelf menu and refreshes the new Libby shelves after setup", async () => {
	const reading = { id: "1", title: "Currently reading", type: "reading", books_count: "1 book" };
	const loans = { id: "2", title: "Library loans", type: "loans", books_count: "1 book" };
	const holds = { id: "3", title: "Library holds", type: "holds", books_count: "1 book" };
	await seedHomeStorage([reading, loans], loans);
	const previousFetch = global.fetch;
	global.fetch = jest.fn().mockResolvedValue({ json: async () => ({
		items: [reading, loans, holds].map(({ id, title, type }) => ({
			id, title, _microblog: { type, books_count: 1 }
		}))
	}) });
	let screen;
	try {
		await renderer.act(async () => { screen = createHomeScreen(navigationHarness().navigation); });
		await renderer.act(async () => {
			DeviceEventEmitter.emit(libbyConnectedEvent);
			await flushAsyncWork();
		});
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.bookshelves).toEqual([reading, loans, holds]);
		expect(JSON.parse(await AsyncStorage.getItem(keys.allBookshelves))).toEqual([reading, loans, holds]);
		expect(refreshAllBookshelfCachesInBackground).toHaveBeenCalledWith([loans, holds]);
		// The user can connect from Profile without discarding a bookshelf search.
		expect(global.fetch).toHaveBeenCalledTimes(1);
	} finally {
		await renderer.act(async () => screen?.unmount());
		global.fetch = previousFetch;
	}
});

it("opens scanned books and pre-fills manual entry from Bookshelves", async () => {
	const shelf = { id: "A", title: "Shelf A" };
	await seedHomeStorage([shelf], shelf);
	const { navigation } = navigationHarness();
	let screen;
	await renderer.act(async () => { screen = createHomeScreen(navigation); });
	const scan = { id: "/books/OL7353617M", isbn: "9780140328721", title: "Matilda", image: "https://example.com/cover.jpg", page_count: 240, is_search: true };
	await renderer.act(async () => {
		screen.root.findByType(BookSearchField).props.onBook(scan);
		await flushAsyncWork();
	});
	expect(navigation.navigate).toHaveBeenCalledWith("Details", expect.objectContaining({ ...scan, current_bookshelf: shelf }));
	await renderer.act(async () => screen.root.findByType(BookSearchField).props.onManualEntry(scan.isbn));
	expect(navigation.navigate).toHaveBeenLastCalledWith("AddBookInfo", { bookshelf_id: shelf.id, bookshelf_title: shelf.title, isbn: scan.isbn });
	await renderer.act(async () => screen.unmount());
});

it("highlights pending sidebar selections immediately, commits only on success, and restores the compact popup", async () => {
	const shelf_a = { id: "A", title: "Shelf A" };
	const shelf_b = { id: "B", title: "Shelf B" };
	const shelf_c = { id: "C", title: "Shelf C" };
	await seedHomeStorage([shelf_a, shelf_b, shelf_c], shelf_a);
	const harness = navigationHarness();
	harness.navigation.popTo = jest.fn();
	let menu;
	const publish = value => { menu = value; };
	const render = visible => <SidebarVisibleContext.Provider value={visible}>
		<SidebarBookshelvesContext.Provider value={publish}>
			<HomeScreen navigation={harness.navigation} />
		</SidebarBookshelvesContext.Provider>
	</SidebarVisibleContext.Provider>;
	const previousFetch = global.fetch;
	let resolveRequest;
	let rejectRequest;
	global.fetch = jest.fn(() => new Promise((resolve, reject) => { resolveRequest = resolve; rejectRequest = reject; }));
	let screen;
	try {
		await renderer.act(async () => {
			screen = renderer.create(render(true), { createNodeMock: () => ({ clear: jest.fn() }) });
			await flushAsyncWork();
		});
		await renderer.act(async () => { harness.focus(); await flushAsyncWork(); });
		expect(menu.bookshelves).toEqual([shelf_a, shelf_b, shelf_c]);
		expect(menu.selectedBookshelfID).toBe("A");
		expect(screen.root.findAllByProps({ testID: "bookshelf-popup" })).toHaveLength(0);
		expect(harness.navigation.setOptions).toHaveBeenCalledWith({ headerTitle: "Shelf A" });
		await renderer.act(async () => { menu.onSelect(shelf_b); await flushAsyncWork(); });
		expect(harness.navigation.popTo).toHaveBeenCalledWith("BookshelvesRoot");
		expect(menu.selectedBookshelfID).toBe("B");
		expect(await storedBookshelf()).toEqual(shelf_a);
		expect(harness.navigation.setOptions.mock.calls.filter(([options]) => options.headerTitle).at(-1)[0].headerTitle).toBe("Shelf A");
		await renderer.act(async () => { resolveRequest({ json: async () => ({ items: [] }) }); await flushAsyncWork(); });
		expect(menu.selectedBookshelfID).toBe("B");
		expect(await storedBookshelf()).toEqual(shelf_b);
		await renderer.act(async () => { menu.onSelect(shelf_a); await flushAsyncWork(); });
		expect(menu.selectedBookshelfID).toBe("A");
		await renderer.act(async () => { rejectRequest(new Error("Offline")); await flushAsyncWork(); });
		expect(menu.selectedBookshelfID).toBe("B");
		expect(await storedBookshelf()).toEqual(shelf_b);
		// A superseded request must not undo the highlight for the latest tap.
		await renderer.act(async () => { menu.onSelect(shelf_a); await flushAsyncWork(); });
		const rejectOldRequest = rejectRequest;
		await renderer.act(async () => { menu.onSelect(shelf_c); await flushAsyncWork(); });
		expect(menu.selectedBookshelfID).toBe("C");
		await renderer.act(async () => { rejectOldRequest(new Error("Offline")); await flushAsyncWork(); });
		expect(menu.selectedBookshelfID).toBe("C");
		await renderer.act(async () => { resolveRequest({ json: async () => ({ items: [] }) }); await flushAsyncWork(); });
		await renderer.act(async () => screen.update(render(false)));
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("C");
		const titleOptions = harness.navigation.setOptions.mock.calls.filter(([options]) => options.headerTitle).at(-1)[0];
		expect(typeof titleOptions.headerTitle).toBe("function");
	} finally {
		await renderer.act(async () => screen?.unmount());
		global.fetch = previousFetch;
	}
});

it("does not persist a selected bookshelf until its books load", async () => {
	const shelf_a = { id: "A", title: "Shelf A", books_count: "1 book", type: "reading" };
	const shelf_b = { id: "B", title: "Shelf B", books_count: "2 books", type: "want" };
	await seedHomeStorage([ shelf_a, shelf_b ], shelf_a);

	let resolve_books_request;
	const previous_fetch = global.fetch;
	global.fetch = jest.fn(() => new Promise(resolve => {
		resolve_books_request = resolve;
	}));
	const harness = navigationHarness();
	let screen;

	try {
		await renderer.act(async () => {
			screen = createHomeScreen(harness.navigation);
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork();
		});

		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("A");
		await renderer.act(async () => {
			screen.root.findByProps({ testID: "bookshelf-popup" }).props.onSelect(shelf_b);
			await flushAsyncWork();
		});

		expect(await storedBookshelf()).toEqual(shelf_a);
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("A");

		await renderer.act(async () => {
			resolve_books_request({
				json: () => Promise.resolve({
					items: [{
						id: "book-B",
						title: "Book from B",
						image: "https://example.com/book.jpg",
						authors: [{ name: "Author" }],
						_microblog: { isbn: "123" }
					}]
				})
			});
			await flushAsyncWork();
		});

		expect(await storedBookshelf()).toEqual(shelf_b);
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("B");
		expect(screen.root.findByType(FlatList).props.data).toContainEqual(expect.objectContaining({ id: "book-B", bookshelf_id: "B" }));
	}
	finally {
		global.fetch = previous_fetch;
		await renderer.act(async () => {
			screen?.unmount();
		});
	}
});

it("shares or removes a book from the regular Bookshelves row menu", async () => {
	const shelf = { id: "A", title: "Currently reading", books_count: "1 book", type: "reading" };
	const book = {
		id: "42", title: "Matilda", image: "https://example.com/cover.jpg",
		authors: [{ name: "Roald Dahl" }], _microblog: { isbn: "9780140328721" }
	};
	await seedHomeStorage([shelf], shelf);
	const previousFetch = global.fetch;
	let inShelf = true;
	global.fetch = jest.fn(async (url, options) => {
		if (options?.method === "DELETE") inShelf = false;
		return { json: async () => ({ items: inShelf ? [book] : [] }) };
	});
	let dismissShare;
	const share = jest.spyOn(Share, "share").mockImplementation(() => new Promise(resolve => { dismissShare = resolve; }));
	const { navigation } = navigationHarness();
	let screen;
	try {
		await renderer.act(async () => { screen = createHomeScreen(navigation); });
		await renderer.act(async () => {
			screen.root.findByProps({ testID: "bookshelf-popup" }).props.onSelect(shelf);
			await flushAsyncWork();
		});
		const menu = screen.root.findByType(ContextMenu);
		expect(menu.props.actions.map(action => action.title)).toEqual(["Share", "Remove"]);
		expect(menu.props.actions[1].destructive).toBe(true);
		const rowStyle = menu.props.children.props.style;
		expect(rowStyle({ pressed: false })).toBeUndefined();
		const pressedColor = StyleSheet.flatten(rowStyle({ pressed: true })).backgroundColor;
		expect(menu.props.previewBackgroundColor).toBe(pressedColor);
		const list = screen.root.findByType(FlatList).props;
		for (const searchFlags of [{ is_search: true }, { is_bookshelf_match: true }]) {
			expect(list.renderItem({ item: { ...list.data[0], ...searchFlags } }).props.menuActions).toBeUndefined();
		}

		await renderer.act(async () => { menu.props.onPress({ nativeEvent: { index: 0 } }); });
		expect(share).toHaveBeenCalledWith({ url: "https://micro.blog/books/9780140328721" });
		expect(screen.root.findAllByProps({ pointerEvents: "box-only" })).not.toHaveLength(0);
		await renderer.act(async () => dismissShare({ action: Share.dismissedAction }));
		expect(screen.root.findAllByProps({ pointerEvents: "box-only" })).toHaveLength(0);

		await renderer.act(async () => {
			menu.props.onPress({ nativeEvent: { index: 1 } });
			await flushAsyncWork();
		});
		expect(global.fetch).toHaveBeenCalledWith("https://micro.blog/books/bookshelves/A/remove/42", {
			method: "DELETE", headers: { Authorization: "Bearer old-token" }
		});
		expect(screen.root.findByType(FlatList).props.data).toEqual([]);
		expect(navigation.navigate).not.toHaveBeenCalled();
	} finally {
		await renderer.act(async () => screen?.unmount());
		global.fetch = previousFetch;
		share.mockRestore();
	}
});

it("keeps the Android bookshelf row highlighted until its menu closes", async () => {
	const previousOS = Platform.OS;
	const pressedStyle = { backgroundColor: "gray" };
	let row;
	try {
		Platform.OS = "android";
		await renderer.act(async () => {
			row = renderer.create(<SwipeableRemoveRow pressedStyle={pressedStyle} styles={{}} menuActions={[{ id: "share", title: "Share" }]} />);
		});
		const button = row.root.find(node => node.props.accessibilityRole === "button" && typeof node.props.style === "function");
		const menu = row.root.findByType(MenuView);
		expect(button.props.style({ pressed: true })).toEqual(pressedStyle);
		await renderer.act(async () => menu.props.onOpenMenu());
		expect(button.props.style({ pressed: false })).toEqual(pressedStyle);
		await renderer.act(async () => menu.props.onCloseMenu());
		expect(button.props.style({ pressed: false })).toBeUndefined();
	} finally {
		await renderer.act(async () => row?.unmount());
		Platform.OS = previousOS;
	}
});

it("does not cache a stale book response from the previous account", async () => {
	const shelf = { id: "A", title: "Shelf A", books_count: "1 book", type: "reading" };
	const stale_data = { items: [{ id: "old-account-book" }] };
	const current_data = { items: [] };
	await seedHomeStorage([ shelf ], shelf);

	let resolve_stale_request;
	const previous_fetch = global.fetch;
	global.fetch = jest.fn((url, options) => {
		if (options.headers.Authorization == "Bearer old-token") {
			return new Promise(resolve => {
				resolve_stale_request = resolve;
			});
		}

		return Promise.resolve({
			json: () => Promise.resolve(current_data)
		});
	});
	const harness = navigationHarness();
	let screen;

	try {
		await renderer.act(async () => {
			screen = createHomeScreen(harness.navigation);
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			screen.root.findByProps({ testID: "bookshelf-popup" }).props.onSelect(shelf);
			await flushAsyncWork();
		});
		expect(resolve_stale_request).toBeDefined();

		await AsyncStorage.setItem(keys.authToken, "new-token");
		await renderer.act(async () => {
			screen.root.findByProps({ testID: "bookshelf-popup" }).props.onSelect(shelf);
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			resolve_stale_request({
				json: () => Promise.resolve(stale_data)
			});
			await flushAsyncWork();
		});

		expect(cacheBookshelfDataForID).toHaveBeenCalledTimes(1);
		expect(cacheBookshelfDataForID).toHaveBeenCalledWith("A", current_data);
	}
	finally {
		global.fetch = previous_fetch;
		await renderer.act(async () => {
			screen?.unmount();
		});
	}
});

it("clears a pending bookshelf after its load fails", async () => {
	const shelf_a = { id: "A", title: "Shelf A", books_count: "1 book", type: "reading" };
	const shelf_b = { id: "B", title: "Shelf B", books_count: "2 books", type: "want" };
	await seedHomeStorage([ shelf_a, shelf_b ], shelf_a);

	let should_fail_b = true;
	const previous_fetch = global.fetch;
	global.fetch = jest.fn(url => {
		if (url == "https://micro.blog/books/bookshelves/B" && should_fail_b) {
			should_fail_b = false;
			return Promise.reject(new Error("Shelf B failed to load"));
		}
		if (url == "https://micro.blog/books/bookshelves") {
			return Promise.resolve({
				json: () => Promise.resolve({
					items: [ shelf_a, shelf_b ].map(shelf => ({
						id: shelf.id,
						title: shelf.title,
						_microblog: { books_count: shelf.id == "A" ? 1 : 2, type: shelf.type }
					}))
				})
			});
		}

		return Promise.resolve({
			json: () => Promise.resolve({ items: [] })
		});
	});
	const harness = navigationHarness();
	let screen;

	try {
		await renderer.act(async () => {
			screen = createHomeScreen(harness.navigation);
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			screen.root.findByProps({ testID: "bookshelf-popup" }).props.onSelect(shelf_b);
			await flushAsyncWork();
		});

		expect(await storedBookshelf()).toEqual(shelf_a);
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("A");

		global.fetch.mockClear();
		await AsyncStorage.removeItem(keys.currentSearch);
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork(8);
		});

		const requested_urls = global.fetch.mock.calls.map(call => call[0]);
		expect(requested_urls).toContain("https://micro.blog/books/bookshelves/A");
		expect(requested_urls).not.toContain("https://micro.blog/books/bookshelves/B");
		expect(await storedBookshelf()).toEqual(shelf_a);
	}
	finally {
		global.fetch = previous_fetch;
		await renderer.act(async () => {
			screen?.unmount();
		});
	}
});

it("ignores an older account's bookshelf response after a new request starts", async () => {
	const old_shelf = { id: "A", title: "Old Shelf", books_count: "1 book", type: "reading" };
	const new_shelf = { id: "B", title: "New Shelf", books_count: "0 books", type: "want" };
	await seedHomeStorage([ old_shelf ], old_shelf);

	let resolve_old_bookshelves;
	const previous_fetch = global.fetch;
	global.fetch = jest.fn((url, options) => {
		if (url == "https://micro.blog/books/bookshelves") {
			if (options.headers.Authorization == "Bearer old-token") {
				return new Promise(resolve => {
					resolve_old_bookshelves = resolve;
				});
			}

			return Promise.resolve({
				json: () => Promise.resolve({
					items: [{
						id: new_shelf.id,
						title: new_shelf.title,
						_microblog: { books_count: 0, type: new_shelf.type }
					}]
				})
			});
		}

		return Promise.resolve({
			json: () => Promise.resolve({ items: [] })
		});
	});
	const harness = navigationHarness();
	let screen;

	try {
		await renderer.act(async () => {
			screen = createHomeScreen(harness.navigation);
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork();
		});

		await AsyncStorage.removeItem(keys.currentSearch);
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork();
		});
		expect(resolve_old_bookshelves).toBeDefined();

		await AsyncStorage.removeItem(keys.allBookshelves);
		await AsyncStorage.removeItem(keys.currentBookshelf);
		await AsyncStorage.setItem(keys.authToken, "new-token");
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork(8);
		});

		await renderer.act(async () => {
			resolve_old_bookshelves({
				json: () => Promise.resolve({
					items: [{
						id: old_shelf.id,
						title: old_shelf.title,
						_microblog: { books_count: 1, type: old_shelf.type }
					}]
				})
			});
			await flushAsyncWork(8);
		});

		const requested_urls = global.fetch.mock.calls.map(call => call[0]);
		expect(requested_urls).toContain("https://micro.blog/books/bookshelves/B");
		expect(requested_urls).not.toContain("https://micro.blog/books/bookshelves/A");
		expect(await storedBookshelf()).toEqual(new_shelf);
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("B");
	}
	finally {
		global.fetch = previous_fetch;
		await renderer.act(async () => {
			screen?.unmount();
		});
	}
});

it("falls back to the first refreshed shelf when the retained shelf is absent", async () => {
	const old_shelf = { id: "A", title: "Old Shelf", books_count: "1 book", type: "reading" };
	const new_shelf = { id: "B", title: "New Shelf", books_count: "0 books", type: "want" };
	await seedHomeStorage([ old_shelf ], old_shelf);

	const previous_fetch = global.fetch;
	global.fetch = jest.fn();
	const harness = navigationHarness();
	let screen;

	try {
		await renderer.act(async () => {
			screen = createHomeScreen(harness.navigation);
			await flushAsyncWork();
		});
		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork();
		});
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("A");

		await AsyncStorage.removeItem(keys.allBookshelves);
		await AsyncStorage.removeItem(keys.currentBookshelf);
		await AsyncStorage.removeItem(keys.currentSearch);
		await AsyncStorage.setItem(keys.authToken, "new-token");
		global.fetch.mockImplementation(url => {
			if (url == "https://micro.blog/books/bookshelves") {
				return Promise.resolve({
					json: () => Promise.resolve({
						items: [{
							id: new_shelf.id,
							title: new_shelf.title,
							_microblog: { books_count: 0, type: new_shelf.type }
						}]
					})
				});
			}

			return Promise.resolve({
				json: () => Promise.resolve({ items: [] })
			});
		});

		await renderer.act(async () => {
			harness.focus();
			await flushAsyncWork(8);
		});

		expect(global.fetch.mock.calls.map(call => call[0])).toContain("https://micro.blog/books/bookshelves/B");
		expect(global.fetch.mock.calls.map(call => call[0])).not.toContain("https://micro.blog/books/bookshelves/A");
		expect(await storedBookshelf()).toEqual(new_shelf);
		expect(screen.root.findByProps({ testID: "bookshelf-popup" }).props.selectedBookshelfID).toBe("B");
	}
	finally {
		global.fetch = previous_fetch;
		await renderer.act(async () => {
			screen?.unmount();
		});
	}
});

describe("authorization return links", () => {
	const callback = "epilogue://indieauth?code=fixture-code&state=fixture-state";
	let initial_url;
	let add_listener;
	let url_handler;
	let remove_listener;
	let previous_fetch;

	beforeEach(async () => {
		const shelf = { id: "A", title: "Shelf A" };
		await seedHomeStorage([shelf], shelf);
		await AsyncStorage.setItem(keys.authState, "fixture-state");
		await AsyncStorage.setItem(keys.tokenURL, "https://example.com/auth/token");
		previous_fetch = global.fetch;
		global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ access_token: "fixture-access-token" }) });
		initial_url = jest.spyOn(Linking, "getInitialURL").mockResolvedValue(null);
		remove_listener = jest.fn();
		url_handler = undefined;
		add_listener = jest.spyOn(Linking, "addEventListener").mockImplementation((event, handler) => {
			if (event == "url") url_handler = handler;
			return { remove: remove_listener };
		});
	});

	afterEach(() => {
		initial_url.mockRestore();
		add_listener.mockRestore();
		global.fetch = previous_fetch;
	});

	it("exchanges a return code before Bookshelves receives a focus event", async () => {
		const harness = navigationHarness();
		let screen;
		try {
			await renderer.act(async () => {
				screen = createHomeScreen(harness.navigation);
				await flushAsyncWork();
			});
			expect(url_handler).toEqual(expect.any(Function));
			await renderer.act(async () => {
				url_handler({ url: callback });
				await flushAsyncWork();
			});
			expect(global.fetch).toHaveBeenCalledTimes(1);
			expect(global.fetch).toHaveBeenCalledWith("https://example.com/auth/token", {
				method: "POST", body: expect.any(FormData)
			});
			expect(await AsyncStorage.getItem(keys.micropubToken)).toBe("fixture-access-token");
		} finally {
			await renderer.act(async () => screen?.unmount());
		}
	});

	it("handles an initial return URL without a subsequent focus event", async () => {
		initial_url.mockResolvedValue(callback);
		let screen;
		try {
			await renderer.act(async () => {
				screen = createHomeScreen(navigationHarness().navigation);
				await flushAsyncWork();
			});
			expect(global.fetch).toHaveBeenCalledTimes(1);
			expect(await AsyncStorage.getItem(keys.micropubToken)).toBe("fixture-access-token");
		} finally {
			await renderer.act(async () => screen?.unmount());
		}
	});

	it("keeps one URL listener across focus events and removes it on unmount", async () => {
		const harness = navigationHarness();
		let screen;
		try {
			await renderer.act(async () => {
				screen = createHomeScreen(harness.navigation);
				await flushAsyncWork();
			});
			await renderer.act(async () => {
				harness.focus();
				harness.focus();
				await flushAsyncWork();
			});
			expect(initial_url).toHaveBeenCalledTimes(1);
			expect(add_listener).toHaveBeenCalledTimes(1);
			expect(remove_listener).not.toHaveBeenCalled();
		} finally {
			await renderer.act(async () => screen?.unmount());
		}
		expect(remove_listener).toHaveBeenCalledTimes(1);
	});
});

it("shows saved books on an offline cold launch and retries without clearing them", async () => {
  const initialURL = jest.spyOn(Linking, "getInitialURL").mockResolvedValue(null);
  const listener = jest.spyOn(Linking, "addEventListener").mockReturnValue({ remove: jest.fn() });
  const RNFS = require("react-native-fs");
  const shelf = { id: "1", title: "Currently reading", books_count: "1 book" };
  await seedHomeStorage([shelf], shelf);
  await AsyncStorage.removeItem(keys.currentSearch);
  const read = jest.spyOn(RNFS, "readFile").mockResolvedValue(JSON.stringify({ items: [{ id: "b1", title: "Saved book", content_text: "", image: "", _microblog: { isbn: "123" } }] }));
  const previousFetch = global.fetch;
  global.fetch = jest.fn().mockRejectedValue(new Error("offline"));
  const { navigation, focus } = navigationHarness();
  let screen;
  try {
    await renderer.act(async () => { screen = createHomeScreen(navigation); });
    await renderer.act(async () => { focus(); await flushAsyncWork(); });
    const list = () => screen.root.findByType(FlatList);
    expect(list().props.data[0].title).toBe("Saved book");
    expect(list().props.ListHeaderComponent).not.toBeNull();
    global.fetch.mockImplementation(async url => ({ ok: true, json: async () => ({ items: url.endsWith("/bookshelves")
      ? [{ id: "1", title: shelf.title, _microblog: { books_count: 1 } }]
      : [{ id: "b2", title: "Updated book", image: "", _microblog: { isbn: "456" } }] }) }));
    await renderer.act(async () => {
      list().props.ListHeaderComponent.props.children[1].props.onPress();
      await flushAsyncWork();
    });
    expect(list().props.data[0].title).toBe("Updated book");
    expect(list().props.ListHeaderComponent).toBeNull();
  } finally {
    await renderer.act(async () => screen?.unmount());
    global.fetch = previousFetch;
    read.mockRestore();
    initialURL.mockRestore();
    listener.mockRestore();
  }
});
