import React, { useState, useRef } from "react";
import type { Node } from "react";
import { Alert, Linking, ActivityIndicator, useColorScheme, Pressable, Button, Image, FlatList, StyleSheet, Text, SafeAreaView, View, ScrollView, AppState, DeviceEventEmitter, Platform } from "react-native";
import { useScrollToTop } from "@react-navigation/native";
import FastImage from "react-native-fast-image";

import { BookshelfPopupMenu, BookshelfPopupMenuTrigger } from "../BookshelfPopupMenu";
import { keys, errors, libbyConnectedEvent } from "../Constants";
import { useEpilogueStyle } from '../hooks/useEpilogueStyle';
import { useShareSheet } from "../hooks/useShareSheet";
import epilogueStorage from "../Storage";
import { reportActivity } from "../ActivityStats";
import { Icon } from "../Icon";
import { Book } from "../models/Book";
import { BookSearchField } from "../BookSearchField";
import { SwipeableRemoveRow } from "../SwipeableRemoveRow";
import { refreshProfileAvatar, useProfileHeader } from "../ProfileHeaderButton";
import { SidebarBookshelvesContext, SidebarVisibleContext } from "../navigation/SidebarContext";
import {
	booksFromJSONFeed,
	cacheBookshelfDataForID,
	readLatestBooksCache,
	readBookshelfIDsContainingBook,
	searchCachedBookshelves,
	warmAllBookshelfCachesInBackground,
	refreshAllBookshelfCachesInBackground,
	writeLatestBooksCache
} from "../BookshelfCache";

function resolveBookshelfFromItems(items, preferred_bookshelf) {
	if (!items || items.length == 0) {
		return undefined;
	}

	if (preferred_bookshelf?.id != null) {
		const matching_bookshelf = items.find(item => String(item.id) == String(preferred_bookshelf.id));
		if (matching_bookshelf != undefined) {
			return matching_bookshelf;
		}
	}

	return items[0];
}

const isLibraryBookshelf = shelf => shelf.type === "loans" || shelf.type === "holds";
const bookshelfRowActions = [
	{ id: "share", title: "Share", systemIcon: "square.and.arrow.up" },
	{ id: "remove", title: "Remove", systemIcon: "trash", destructive: true, attributes: { destructive: true } }
];

export function HomeScreen({ navigation }) {
	const styles = useEpilogueStyle()
	const { share, blocksTouches } = useShareSheet();
	useProfileHeader(navigation, styles);
	const sidebarVisible = React.useContext(SidebarVisibleContext);
	const publishSidebarBookshelves = React.useContext(SidebarBookshelvesContext);
	const colorScheme = useColorScheme();
	const is_dark = (colorScheme == "dark");
	const [ books, setBooks ] = useState();
	const [ latestBooks, setLatestBooks ] = useState([]);
	const [ bookshelves, setBookshelves ] = useState([]);
	const [ currentBookshelfTitle, setCurrentBookshelfTitle ] = useState();
	const [ currentBookshelfID, setCurrentBookshelfID ] = useState();
	const [ pendingBookshelfID, setPendingBookshelfID ] = useState(null);
	const [ isLoadingBooks, setIsLoadingBooks ] = useState(false);
	const [ booksError, setBooksError ] = useState(false);
	const hydratedBooks = useRef(false);
	const [ isSearching, setIsSearching ] = useState(false);
	const searchFieldRef = useRef();
	const booksListRef = useRef(null);
	const bookshelfPopupMenuRef = useRef(null);
	const booksRequestRef = useRef(0);
	const bookshelvesRequestRef = useRef(0);
	const refreshLibbyShelvesRef = useRef(false);
	const currentBookshelfRef = useRef(null);
	const pendingBookshelfRef = useRef(null);

	function setPendingBookshelf(bookshelf) {
		pendingBookshelfRef.current = bookshelf;
		setPendingBookshelfID(bookshelf?.id ?? null);
	}

	useScrollToTop(booksListRef);

	React.useEffect(() => {
		publishSidebarBookshelves?.({
			bookshelves,
			selectedBookshelfID: pendingBookshelfID ?? currentBookshelfID,
			onSelect: bookshelf => {
				selectBookshelf(bookshelf);
				navigation.popTo("BookshelvesRoot");
			}
		});
	}, [bookshelves, currentBookshelfID, pendingBookshelfID, navigation, publishSidebarBookshelves]);

	React.useEffect(() => () => publishSidebarBookshelves?.(null), [publishSidebarBookshelves]);
    
	React.useEffect(() => {
		// Keep return URLs active while another screen or modal is focused.
		const linking_sub = setupLinking();
		const unsubscribe_focus = navigation.addListener("focus", () => {
			bookshelfPopupMenuRef.current?.setEnabled(true);
			onFocus(navigation);
		});
		const unsubscribe_blur = navigation.addListener("blur", () => {
			bookshelfPopupMenuRef.current?.setEnabled(false);
		});
		const libbySubscription = DeviceEventEmitter.addListener(libbyConnectedEvent, () => {
			refreshLibbyShelvesRef.current = true;
			loadBookshelves(navigation);
		});

		const unsubscribe_change = AppState.addEventListener("change", nextAppState => {
			if (nextAppState == "active") {
				bookshelfPopupMenuRef.current?.setEnabled(navigation.isFocused?.() ?? true);
				onBecomeActive();
			}
			else {
				bookshelfPopupMenuRef.current?.setEnabled(false);
			}
		});

		return () => {
			unsubscribe_focus();
			unsubscribe_blur();
			unsubscribe_change.remove();
			linking_sub.remove();
			libbySubscription.remove();
		};
	}, [navigation]);

	React.useEffect(() => {
		if (currentBookshelfTitle) {
			setupBookshelves(navigation, currentBookshelfTitle);
		}
	}, [is_dark, currentBookshelfTitle, navigation, styles, sidebarVisible]);

	React.useEffect(() => {
		const renderProgressSpinner = () => (
			<View style={styles.navbarProgressSpinner}>
				<ActivityIndicator size="small" color={is_dark ? "#FFFFFF" : "#000000"} />
			</View>
		);
		const shouldShowProgress = isLoadingBooks || isSearching;

		if (Platform.OS === "ios") {
			navigation.setOptions({
				unstable_headerRightItems: () => shouldShowProgress ? [{
					type: "custom",
					element: renderProgressSpinner(),
					hidesSharedBackground: true
				}] : []
			});
		}
		else {
			navigation.setOptions({
				headerRight: () => shouldShowProgress ? renderProgressSpinner() : null
			});
		}
	}, [navigation, isLoadingBooks, isSearching, is_dark, styles]);
  
	function onFocus(navigation) {
		if (!currentBookshelfTitle) {
			epilogueStorage.get(keys.allBookshelves).then(saved_bookshelves => {
				epilogueStorage.get(keys.currentBookshelf).then(current_bookshelf => {
					if (saved_bookshelves && saved_bookshelves.length > 0 && current_bookshelf) {
						currentBookshelfRef.current = current_bookshelf;
						setBookshelves(saved_bookshelves);
						setCurrentBookshelfTitle(current_bookshelf.title);
						setCurrentBookshelfID(current_bookshelf.id);
					}
				});
			});
		}
		
		epilogueStorage.get(keys.authToken).then(async auth_token => {
			if ((auth_token == null) || (auth_token.length == 0)) {
				currentBookshelfRef.current = null;
				hydratedBooks.current = false;
				refreshLibbyShelvesRef.current = false;
				setPendingBookshelf(null);
				booksRequestRef.current += 1;
				bookshelvesRequestRef.current += 1;
				setIsLoadingBooks(false);
				navigation.navigate("SignIn");
			}
			else {
				const [blogID, blogCount] = await Promise.all([
					epilogueStorage.get(keys.currentBlogID),
					epilogueStorage.get(keys.blogCount)
				]);
				// Browser sign-in verifies the token and saves the username before returning here.
				if (!blogID && !await epilogueStorage.get(keys.currentUsername)) {
					verifyToken(auth_token);
					return;
				}

				reportActivity(auth_token);
				if (!blogID || !blogCount) loadBlogs();

				const currentSearch = await epilogueStorage.get(keys.currentSearch);
				if (!currentSearch) {
					searchFieldRef.current?.clear();
					if (!hydratedBooks.current) {
						hydratedBooks.current = true;
						await hydrateSavedBooks(auth_token);
						if (await epilogueStorage.get(keys.currentSearch) || await epilogueStorage.get(keys.authToken) !== auth_token) return;
					}
					loadBookshelves(navigation);
				}
			}
		});
	}
	
	function onBecomeActive() {
		epilogueStorage.get(keys.authToken).then(auth_token => {
			if ((auth_token != null) && (auth_token.length > 0)) {
				reportActivity(auth_token);
				// no search yet, load bookshelves
				epilogueStorage.get(keys.currentSearch).then(current_search => {
					if ((current_search == null) || (current_search.length == 0)) {
						searchFieldRef.current.clear();
						loadBookshelves(navigation);
					}
				});
			}
		});
	}
  
	function setupLinking() {
		Linking.getInitialURL().then(url => {
			loadURL(url);
		});
		
		// returns EventSubscription in modern RN
		return Linking.addEventListener("url", (event) => {
			const u = event && event.url ? event.url : undefined;
			loadURL(u);
		});
	}
  
	function loadURL(url) {
		if (url != undefined) {
			if (url.includes("/signin")) {
				let pieces = url.split("/");
				let temp_token = pieces[pieces.length - 1];
				verifyToken(temp_token);
			}
			else if (url.includes("/indieauth")) {
				var args = {};
				var parts = url.replace(/[?&]+([^=&]+)=([^&]*)/gi, function(m,key,value) {
					args[key] = value;
				});
				redeemAuthCode(args["code"], args["state"]);
			}
		}
	}

	function redeemAuthCode(code, state) {
		epilogueStorage.get(keys.authState).then(saved_state => {
			// check that state matches
			if (saved_state != state) {
				Alert.alert(errors.stateDoesNotMatch);
				return;
			}
			
			// exchange authorization code for new access token
			epilogueStorage.get(keys.tokenURL).then(token_url => {
				let form = new FormData();
				form.append("grant_type", "authorization_code");
				form.append("code", code);
				form.append("client_id", "https://epilogue.micro.blog/");
				form.append("redirect_uri", "https://epilogue.micro.blog/indieauth/");
				
				var options = {
					method: "POST",
					body: form
				};
												
				fetch(token_url, options).then(response => response.json()).then(data => {
					epilogueStorage.set(keys.micropubToken, data.access_token);
				});
			});
		});
	}
	
	function verifyToken(token) {		
		let form = new FormData();
		form.append("token", token);
		
		var options = {
			method: "POST",
			body: form
		};
		
		fetch("https://micro.blog/account/verify", options).then(response => response.json()).then(data => {
			if (data.error) {
				Alert.alert("Error signing in", data.error);
			}
			else {
				let username = data.username;
				let new_token = data.token;
				let blog_name = data.default_site;
	
				// if no pref for blog, load blogs and set default
				epilogueStorage.get(keys.currentBlogID).then(blog_id => {
					if ((blog_id == null) || (blog_id.length == 0)) {
						loadBlogs();
					}
				});
			
				// Save the account before loading books or reporting activity.
				Promise.all([
					epilogueStorage.set(keys.authToken, new_token),
					epilogueStorage.set(keys.currentUsername, username)
				]).then(() => {
					reportActivity(new_token, username);
					refreshProfileAvatar();
					loadBookshelves(navigation);

					// close sign-in screen if it was open
					navigation.goBack();				
				});

			}
		});
	}
  
  	function loadBlogs() {
		epilogueStorage.get(keys.authToken).then(auth_token => {
			var use_token = auth_token;
			epilogueStorage.get(keys.micropubToken).then(micropub_token => {
				if (micropub_token != undefined) {
					use_token = micropub_token;
				}

				var options = {
					headers: {
						"Authorization": "Bearer " + use_token
					}
				};

				epilogueStorage.get(keys.micropubURL).then(micropub_url => {
					var use_url = micropub_url;
					if (use_url == undefined) {
						use_url = "https://micro.blog/micropub";
					}
					
					if (use_url.includes("?")) {
						use_url = use_url + "&q=config";
					}
					else {
						use_url = use_url + "?q=config";
					}
					
					fetch(use_url, options).then(response => response.json()).then(data => {
						const destinations = data.destination || [];
						epilogueStorage.set(keys.blogCount, destinations.length);

						epilogueStorage.get(keys.currentBlogID).then(current_blog_id => {
							var default_blog = destinations.length > 0 ? destinations[0] : null;
							var selected_blog = null;
							
							for (let blog of destinations) {
								if (blog["microblog-default"] == true) {
									default_blog = blog;
								}

								if ((current_blog_id != null) && (blog.uid == current_blog_id)) {
									selected_blog = blog;
								}
							}

							const blog = selected_blog || default_blog;
							if (blog != null) {
								epilogueStorage.set(keys.currentBlogID, blog.uid);
								epilogueStorage.set(keys.currentBlogName, blog.name);
							}
						});
					});
				});
			});
		});
	}
  
	function loadBooks(bookshelf, handler = function() {}) {
		const bookshelf_id = typeof bookshelf == "object" ? bookshelf?.id : bookshelf;
		if (bookshelf_id == undefined) {
			return;
		}
		if (pendingBookshelfRef.current != null && String(pendingBookshelfRef.current.id) != String(bookshelf_id)) {
			setPendingBookshelf(null);
		}

		const request_id = booksRequestRef.current + 1;
		booksRequestRef.current = request_id;
		setIsLoadingBooks(true);
		setBooksError(false);
		
		return epilogueStorage.get(keys.authToken).then(auth_token => {
			var options = {
				headers: {
					"Authorization": "Bearer " + auth_token
				}
			};
						
			return fetch("https://micro.blog/books/bookshelves/" + bookshelf_id, options).then(response => {
				if (response.ok === false) throw new Error("Could not load books");
				return response.json();
			}).then(data => {
				if (booksRequestRef.current != request_id) {
					return;
				}

				if (!Array.isArray(data.items)) throw new Error("Invalid bookshelf response");
				cacheBookshelfDataForID(bookshelf_id, data);
				const source_bookshelf = typeof bookshelf == "object" ? bookshelf : null;
				const new_books = booksFromJSONFeed(data, source_bookshelf);
				setBooks(new_books);
				setLatestBooks(new_books);
				writeLatestBooksCache(data);
				handler();
			});		
		}).catch(() => {
			if (booksRequestRef.current == request_id) setBooksError(true);
			if (booksRequestRef.current == request_id && String(pendingBookshelfRef.current?.id) == String(bookshelf_id)) {
				setPendingBookshelf(null);
			}
		}).finally(() => {
			if (booksRequestRef.current == request_id) {
				setIsLoadingBooks(false);
			}
		});
	}

	async function hydrateSavedBooks(token) {
		const requestID = booksRequestRef.current;
		try {
			const shelf = await epilogueStorage.get(keys.currentBookshelf);
			if (!shelf) return;
			const data = await readLatestBooksCache();
			const [currentToken, search] = await Promise.all([
				epilogueStorage.get(keys.authToken), epilogueStorage.get(keys.currentSearch)
			]);
			// A slow disk read must not replace a newer download, shelf selection,
			// search, or another account's books.
			if (requestID !== booksRequestRef.current || currentToken !== token || search || pendingBookshelfRef.current) return;
			if (currentBookshelfRef.current && String(currentBookshelfRef.current.id) !== String(shelf.id)) return;
			if (!Array.isArray(data.items)) return;
			const savedBooks = booksFromJSONFeed(data, shelf);
			setBooks(savedBooks);
			setLatestBooks(savedBooks);
		} catch {
			// Cache files are optional. The normal download reports network errors.
		}
	}

	function loadCachedBooks() {
		epilogueStorage.get(keys.currentBookshelf).then(current_bookshelf => {
			readLatestBooksCache().then(data => {
				const new_books = booksFromJSONFeed(data, current_bookshelf);
				setBooks(new_books);
				setLatestBooks(new_books);
			}).catch(() => {
				if (current_bookshelf != null) {
					loadBooks(current_bookshelf);
				}
			});
		});
	}

	function loadBookshelves(navigation) {
		const request_id = bookshelvesRequestRef.current + 1;
		bookshelvesRequestRef.current = request_id;
		setBooksError(false);

		epilogueStorage.get(keys.authToken).then(auth_token => {
			if (bookshelvesRequestRef.current != request_id || !auth_token) {
				return;
			}

			var options = {
				headers: {
					"Authorization": "Bearer " + auth_token
				}
			};

			return fetch("https://micro.blog/books/bookshelves", options).then(response => {
				if (response.ok === false) throw new Error("Could not load bookshelves");
				return response.json();
			}).then(data => {
				if (bookshelvesRequestRef.current != request_id) {
					return;
				}

				var new_items = [];
				for (let item of data.items) {
					var s;
					if (item._microblog.books_count == 1) {
						s = "1 book";
					}
					else {
						s = item._microblog.books_count + " books";
					}
					
					new_items.push({
						id: item.id.toString(),
						title: item.title,
						books_count: s,
						type: item._microblog.type
					});
				}
				
				setBookshelves(new_items);
				epilogueStorage.set(keys.allBookshelves, new_items).then(() => {
					if (bookshelvesRequestRef.current != request_id) {
						return;
					}

					const refreshLibbyShelves = refreshLibbyShelvesRef.current;
					if (refreshLibbyShelves) {
						refreshLibbyShelvesRef.current = false;
						refreshAllBookshelfCachesInBackground(new_items.filter(isLibraryBookshelf));
					}
					else {
						warmAllBookshelfCachesInBackground(new_items);
					}

					Promise.all([
						epilogueStorage.get(keys.currentBookshelf),
						refreshLibbyShelves ? epilogueStorage.get(keys.currentSearch) : null
					]).then(([stored_bookshelf, current_search]) => {
						if (bookshelvesRequestRef.current != request_id) {
							return;
						}

						const preferred_bookshelf = pendingBookshelfRef.current || currentBookshelfRef.current || stored_bookshelf;
						const current_bookshelf = resolveBookshelfFromItems(new_items, preferred_bookshelf);
						if (current_bookshelf == undefined) {
							setPendingBookshelf(null);
							return;
						}
						if (refreshLibbyShelves && (current_search || !isLibraryBookshelf(current_bookshelf))) return;

						loadBooks(current_bookshelf, function() {
							commitBookshelf(current_bookshelf);
						});
					});
				});
			});		
		}).catch(() => {
			if (bookshelvesRequestRef.current == request_id) setBooksError(true);
		});
	}

	function selectBookshelf(bookshelf) {
		const latest_bookshelf = bookshelves.find(item => String(item.id) == String(bookshelf.id)) || bookshelf;
		setPendingBookshelf(latest_bookshelf);
		loadBooks(latest_bookshelf, function() {
			commitBookshelf(latest_bookshelf);
		});
	}

	function commitBookshelf(bookshelf) {
		currentBookshelfRef.current = bookshelf;
		setPendingBookshelf(null);
		epilogueStorage.set(keys.currentBookshelf, bookshelf);
		setCurrentBookshelfTitle(bookshelf.title);
		setCurrentBookshelfID(bookshelf.id);
	}

	function setupBookshelves(navigation, currentTitle) {
		if (sidebarVisible) {
			navigation.setOptions({ headerTitle: currentTitle });
			return;
		}
		navigation.setOptions({
			headerTitle: () => (
				<BookshelfPopupMenuTrigger accessibilityLabel={currentTitle} menuRef={bookshelfPopupMenuRef}>
					<View style={styles.navbarBookshelf}>
						<Text style={[ styles.navbarBookshelfTitle, { marginLeft: Platform.OS == "ios" ? 15 : 0, color: is_dark ? "#FFFFFF" : "#000000" } ]}>{currentTitle}</Text>
						<Icon name="popup-triangle" color={is_dark ? "#FFFFFF" : "#000000"} size={10} style={styles.navbarBookshelfTriangle} />
					</View>
				</BookshelfPopupMenuTrigger>
			)
		});
	}
	function searchResultItems(new_books, searchText, local_books = []) {
		var new_items = [];

		for (let b of local_books) {
			new_items.push(b);
		}

		for (let b of new_books) {
			if (local_books.some(local_book => local_book.isbn == b.isbn || local_book.id == b.id)) {
				continue;
			}

			new_items.push({
				id: b.id,
				isbn: b.isbn,
				title: b.title,
				image: b.cover_url,
				author: b.author,
				author_id: b.author_id,
				description: b.description,
				page_count: b.page_count,
				date: "",
				background_color: b.background_color,
				background_url: b.background_url,
				is_search: true
			});
		}

		if (new_items.length == 0) {
			new_items.push({
				id: "new-book",
				is_new_book_row: true,
				searchText: searchText
			});
		}

		return new_items;
	}

	function localBookshelfMatches(searchText) {
		return epilogueStorage.get(keys.currentBookshelf).then(current_bookshelf => {
			return searchCachedBookshelves(searchText, latestBooks, current_bookshelf);
		});
	}
		
	function sendSearch(searchText) {
		setIsSearching(true);
		localBookshelfMatches(searchText).then(local_books => {
			if (Book.isISBN(searchText)) {
				Book.searchOpenLibrary(searchText, function(new_books) {
					if (new_books.length > 0) {
						setBooks(searchResultItems(new_books, searchText, local_books));
						setIsSearching(false);
					}
					else {
						Book.searchMicroBooks(searchText, function(new_books) {
							setBooks(searchResultItems(new_books, searchText, local_books));
							setIsSearching(false);
						});
					}

				});
			}
			else {
				Book.searchMicroBooks(searchText, function(new_books) {
					setBooks(searchResultItems(new_books, searchText, local_books));
					setIsSearching(false);
				});
			}
		}).catch(() => {
			Book.searchMicroBooks(searchText, function(new_books) {
				setBooks(searchResultItems(new_books, searchText));
				setIsSearching(false);
			});
		});
	}

	function onAddBookInfoPressed(searchText) {
		epilogueStorage.get(keys.currentBookshelf).then(current_bookshelf => {
			if (current_bookshelf == null) {
				return;
			}

			const params = {
				bookshelf_id: current_bookshelf.id,
				bookshelf_title: current_bookshelf.title,
				isbn: Book.isISBN(searchText) ? searchText : ""
			};
			navigation.navigate("AddBookInfo", params);
		});
	}
	
	function onShowBookPressed(item) {
		epilogueStorage.get(keys.currentBookshelf).then(current_bookshelf => {
			const item_bookshelf = item.bookshelf || (item.bookshelf_id ? {
				id: item.bookshelf_id,
				title: item.bookshelf_name,
				type: item.bookshelf_type
			} : null);
			const selected_bookshelf = item_bookshelf || current_bookshelf;
			bookshelfMembershipIDsForItem(item, selected_bookshelf).then(bookshelf_ids_with_book => {
				var params = {
					id: item.id,
					isbn: item.isbn,
					title: item.title,
					image: item.image,
					author: item.author,
					author_id: item.author_id,
					description: item.description,
					page_count: item.page_count,
					date: item.date,
					background_color: item.background_color,
					background_url: item.background_url,
					bookshelves: bookshelves,
					current_bookshelf: selected_bookshelf,
					is_search: item.is_search,
					bookshelf_ids_with_book: bookshelf_ids_with_book
				};
				navigation.navigate("Details", params);
			});
		});
	}

	function bookshelfMembershipIDsForItem(item, selected_bookshelf) {
		const fallback_ids = (!item.is_search && selected_bookshelf?.id != null) ? [String(selected_bookshelf.id)] : [];
		return readBookshelfIDsContainingBook(item.isbn, item.id).then(ids => {
			const all_ids = fallback_ids.concat(ids.map(shelf_id => String(shelf_id)));
			return Array.from(new Set(all_ids));
		}).catch(() => {
			return fallback_ids;
		});
	}

	async function shareBook(book) {
		const isbn = String(book.isbn ?? "").trim();
		const url = isbn ? "https://micro.blog/books/" + encodeURIComponent(isbn) : "";
		const title = book.author ? book.title + " by " + book.author : book.title;
		try {
			await share(Platform.OS === "ios" && url ? { url } : { message: url || title });
		}
		catch {
			Alert.alert("Couldn’t share book", "Please try again.");
		}
	}

	function removeFromBookshelf(bookID, bookshelfID = null) {
		epilogueStorage.get(keys.currentBookshelf).then(current_bookshelf => {
			const target_bookshelf_id = bookshelfID || current_bookshelf.id;
			epilogueStorage.get("auth_token").then(auth_token => {
				var options = {
					method: "DELETE",
					headers: {
						"Authorization": "Bearer " + auth_token
					}
				};

				let url = "https://micro.blog/books/bookshelves/" + target_bookshelf_id + "/remove/" + bookID;
				fetch(url, options).then(response => response.json()).then(data => {
					refreshAllBookshelfCachesInBackground();
					if (target_bookshelf_id == current_bookshelf.id) {
						loadBooks(current_bookshelf);
					}
					else {
						setBooks(current_books => (current_books || []).filter(item => {
							return !(item.id == bookID && item.bookshelf_id == target_bookshelf_id);
						}));
					}
				});
			});
		});
	}

	function onChangeSearch(text) {		
		setBooksError(false);
		if (text.length == 0) {
			epilogueStorage.remove(keys.currentSearch).then(() => {
				loadCachedBooks();
			});
		}
		else {
			epilogueStorage.set(keys.currentSearch, text);
		}
	}

	function onRunSearch() {
		epilogueStorage.get(keys.currentSearch).then(search_text => {
			let s = String(search_text);
			if ((s != "null") && (s.length > 0)) {
				sendSearch(s);
			}
			else {
				epilogueStorage.remove(keys.currentSearch).then(() => {
					loadCachedBooks();
				});
			}
		});
	}

	function renderBookRow({ item }) {
		if (item.is_new_book_row) {
			return (
				<View style={styles.bookSearchEmptyRow}>
					<Text style={styles.bookSearchEmptyText}>Can't find a book? Try searching for its ISBN or add a new book.</Text>
					<Pressable style={styles.micropubButton} onPress={() => onAddBookInfoPressed(item.searchText)}>
						<Text style={styles.micropubButtonTitle}>New Book</Text>
					</Pressable>
				</View>
			);
		}

		const removeBook = () => removeFromBookshelf(item.id, item.bookshelf_id);
		return (
			<SwipeableRemoveRow
				onPress={() => onShowBookPressed(item)}
				pressedStyle={styles.bookListItemPressed}
				pressDelay={100}
				onRemove={removeBook}
				accessibilityLabel="Remove from bookshelf"
				menuActions={item.is_search || item.is_bookshelf_match ? undefined : bookshelfRowActions}
				onMenuAction={action => {
					if (action === "share") return shareBook(item);
					if (action === "remove") return removeBook();
				}}
				styles={styles}
			>
				<View style={styles.item}>
					<FastImage style={styles.bookCover} source={{ uri: item.image.replace("http://", "https://") }} />
					<View style={styles.bookItem}>
						<Text style={styles.bookTitle} ellipsizeMode="tail" numberOfLines={2}>{item.title}</Text>
						<Text style={styles.bookAuthor}>{item.author}</Text>
						{item.is_bookshelf_match &&
							<Text style={styles.bookSecondary}>📚 {item.bookshelf_name}</Text>
						}
					</View>
				</View>
			</SwipeableRemoveRow>
		);
	}

	return (
		<View style={styles.container} pointerEvents={blocksTouches ? "box-only" : "auto"}>
			<BookSearchField styles={styles} navigation={navigation} onBook={onShowBookPressed} onManualEntry={onAddBookInfoPressed}
				onChangeText={onChangeSearch} onEndEditing={onRunSearch} ref={searchFieldRef} />
			<FlatList
				contentInsetAdjustmentBehavior="automatic"
				ref={booksListRef}
				data = {books}
				renderItem={renderBookRow}
				keyExtractor = { item => item.list_id || item.id }
				ListHeaderComponent={booksError ? (
					<View style={{ padding: 20, alignItems: "center" }}>
						<Text style={styles.profilePostText}>Couldn’t refresh books. Please try again.</Text>
						<Pressable accessibilityRole="button" onPress={() => loadBookshelves(navigation)} style={{ padding: 12 }}>
							<Text style={styles.navbarSubmit}>Retry</Text>
						</Pressable>
					</View>
				) : null}
			/>
			{!sidebarVisible && <BookshelfPopupMenu
				bookshelves={bookshelves}
				onSelect={selectBookshelf}
				ref={bookshelfPopupMenuRef}
				selectedBookshelfID={currentBookshelfID}
			/>}
		</View>
	);
}
