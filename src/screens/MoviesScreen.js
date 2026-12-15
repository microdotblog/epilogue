import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, Animated, DeviceEventEmitter, FlatList, Image, Keyboard, Platform, Pressable, Text, TextInput, useColorScheme, View } from "react-native";
import { useFocusEffect, useScrollToTop } from "@react-navigation/native";
import { InAppBrowser } from 'react-native-inappbrowser-reborn'
import FastImage from "react-native-fast-image";

import { keys } from "../Constants";
import { MOVIE_POSTER_HEIGHT, MOVIE_POSTER_WIDTH } from "../Styles";
import { useEpilogueStyle } from "../hooks/useEpilogueStyle";
import { useProfilePostActions } from "../hooks/useProfilePostActions";
import epilogueStorage from "../Storage";
import { useProfileHeader } from "../ProfileHeaderButton";
import { BookshelfPopupMenu, BookshelfPopupMenuTrigger } from "../BookshelfPopupMenu";
import { Icon } from "../Icon";
import { MovieRow, useAddToWatchlist, WatchlistToast } from "../MovieRow";
import { fetchMovieWatchlist, movieWatchlistChangedEvent, removeMovieFromWatchlist } from "../MovieWatchlist";
import { fetchWatchedPosts, loadProfilePostsContext, profilePostDeletedEvent, profilePostSavedEvent } from "../ProfilePosts";
import { ProfilePostRow } from "../ProfilePostRow";
import { deleteProfilePostsCache, readProfilePostsCache, WATCHED_POSTS_CACHE, writeProfilePostsCache } from "../ProfilePostsCache";
import { fetchWithMicroBlogSession } from "../MicroBlogSession";

const movieViews = [
	{ id: "movies", title: "Movies" },
	{ id: "watched", title: "Watched" },
	{ id: "watchlist", title: "Watchlist" }
];

export function MoviesScreen({ navigation }) {
	const styles = useEpilogueStyle();
	useProfileHeader(navigation, styles);
	const tint = useColorScheme() === "dark" ? "#FFFFFF" : "#000000";
	const [ selectedView, setSelectedView ] = useState(movieViews[0]);
	const isMovies = selectedView.id === "movies";
	const isWatched = selectedView.id === "watched";
	const isWatchlist = selectedView.id === "watchlist";
	const menuRef = useRef(null);
	const moviesListRef = useRef(null);

	const [ movies, setMovies ] = useState([]);
	const [ loading, setLoading ] = useState(true);
	const [ moviesError, setMoviesError ] = useState(false);
	const [ refreshing, setRefreshing ] = useState(false);
	const searchTextRef = useRef("");
	const submittedQueryRef = useRef("");
	const hasLoadedMoviesRef = useRef(false);
	const activeMoviesRequestRef = useRef(null);

	const [ watchedPosts, setWatchedPosts ] = useState(null);
	const [ watchedRefreshing, setWatchedRefreshing ] = useState(false);
	const [ watchedError, setWatchedError ] = useState(false);
	const watchedContextRef = useRef(null);
	const watchedRequestRef = useRef(null);
	const { sharePost, confirmDeletePost, blocksTouches } = useProfilePostActions(watchedContextRef);

	const [ watchlist, setWatchlist ] = useState({ items: null, refreshing: false, error: false });
	const watchlistRequestRef = useRef(null);
	const watchlistFocused = useRef(false);
	const skipWatchlistLoadOnReturn = useRef(false);
	const pendingRemovals = useRef(new Set());
	const { saveToWatchlist, toast } = useAddToWatchlist();

	const [ hideCredits, setHideCredits ] = useState(false);
	const hideCreditsTimeout = useRef(null);
	const creditsHeight = useRef(0);
	const creditsAnimating = useRef(false);
	const creditsTranslateY = useRef(new Animated.Value(0)).current;

	useScrollToTop(moviesListRef);

	React.useLayoutEffect(() => {
		navigation.setOptions({
			headerTitle: () => (
				<BookshelfPopupMenuTrigger accessibilityLabel={selectedView.title} accessibilityHint="Shows Movies, Watched, and Watchlist" menuRef={menuRef}>
					<View style={styles.navbarBookshelf}>
						<Text style={[styles.navbarBookshelfTitle, { marginLeft: Platform.OS === "ios" ? 15 : 0, color: tint }]}>{selectedView.title}</Text>
						<Icon name="popup-triangle" color={tint} size={10} style={styles.navbarBookshelfTriangle} />
					</View>
				</BookshelfPopupMenuTrigger>
			)
		});
	}, [navigation, selectedView, styles, tint]);

	useFocusEffect(React.useCallback(() => {
		if (isWatched) {
			loadWatchedPosts();
			return () => watchedRequestRef.current?.abort();
		}
		if (isWatchlist) {
			watchlistFocused.current = true;
			if (skipWatchlistLoadOnReturn.current) {
				skipWatchlistLoadOnReturn.current = false;
				setWatchlist(current => current.refreshing ? { ...current, refreshing: false } : current);
			}
			else {
				loadWatchlist();
			}
			return () => {
				watchlistFocused.current = false;
				watchlistRequestRef.current?.abort();
			};
		}
		if (isMovies && !hasLoadedMoviesRef.current && !activeMoviesRequestRef.current) {
			loadMovies(submittedQueryRef.current);
		}
	}, [isMovies, isWatched, isWatchlist]));

	React.useEffect(() => {
		const postSaved = DeviceEventEmitter.addListener(profilePostSavedEvent, () => {
			skipWatchlistLoadOnReturn.current = false;
		});
		const watchlistChanged = DeviceEventEmitter.addListener(movieWatchlistChangedEvent, ({ removedID } = {}) => {
			if (removedID != null) {
				setWatchlist(current => ({ ...current, items: current.items?.filter(item => item.id !== removedID) ?? null }));
				// Restart any read that could still contain the removed item.
				if (watchlistFocused.current && watchlistRequestRef.current) loadWatchlist(true);
				return;
			}
			skipWatchlistLoadOnReturn.current = false;
			if (watchlistFocused.current) loadWatchlist(true);
		});
		return () => {
			postSaved.remove();
			watchlistChanged.remove();
		};
	}, []);

	React.useEffect(() => {
		const subscription = DeviceEventEmitter.addListener(profilePostDeletedEvent, (cacheIdentity, url) => {
			if (JSON.stringify(cacheIdentity) !== JSON.stringify(watchedContextRef.current?.cacheIdentity)) return;
			watchedRequestRef.current?.abort();
			setWatchedPosts(posts => posts?.filter(post => post.url !== url) ?? null);
			setWatchedRefreshing(false);
			if (isWatched && navigation.isFocused?.() !== false) loadWatchedPosts();
		});
		return () => subscription.remove();
	}, [isWatched, navigation]);

	React.useEffect(() => {
		return () => {
			activeMoviesRequestRef.current = null;
			if (hideCreditsTimeout.current) {
				clearTimeout(hideCreditsTimeout.current);
			}
			creditsTranslateY.stopAnimation();
		};
	}, [creditsTranslateY]);

	function onSelectView(view) {
		if (view.id !== selectedView.id) skipWatchlistLoadOnReturn.current = false;
		setSelectedView(view);
		if (view.id !== "movies") Keyboard.dismiss();
	}

	function onChangeSearch(text) {
		searchTextRef.current = text;
		if (text.trim().length === 0 && submittedQueryRef.current) {
			loadMovies("");
		}
	}

	function onRunSearch() {
		const query = searchTextRef.current.trim();
		if (query.length > 2) {
			if (!isMovies) onSelectView(movieViews[0]);
			loadMovies(query);
		}
	}

	async function loadMovies(query, refresh = false) {
		submittedQueryRef.current = query;
		const requestID = Symbol();
		activeMoviesRequestRef.current = requestID;
		setRefreshing(refresh);
		setMoviesError(false);
		setLoading(!refresh);
		try {
			const token = await epilogueStorage.get(keys.authToken);
			const options = token ? { headers: { Authorization: "Bearer " + token } } : {};
			const endpoint = query ? "search?" + new URLSearchParams({ q: query }).toString() : "discover";
			const response = await fetchWithMicroBlogSession("https://micro.blog/movies/" + endpoint, options);
			if (response.ok === false) throw new Error("Could not download movies");
			const data = await response.json();
			if (requestID !== activeMoviesRequestRef.current) return;

			const items = data.items || [];
			setMovies(items.map((item, index) => {
				const metadata = item._microblog || {};
				const movie = {
					title: item.title,
					year: metadata.year,
					director: metadata.director,
					seasonsCount: metadata.seasons_count,
					tmdbId: metadata.tmdb_id,
					tmdbURL: metadata.tmdb_url || (query ? item.url : undefined),
					letterboxdURL: metadata.letterboxd_url,
					postText: metadata.post_text
				};
				if (query) {
					return {
						...movie,
						id: item.id?.toString() || metadata.tmdb_id || (item.title + "-" + index),
						image: item.image || metadata.poster_url,
						largeImage: metadata.large_poster_url || item.image || metadata.poster_url,
						overview: metadata.overview
					};
				}
				const author = item.authors?.[0] || {};
				const postURL = metadata.link_url || item.url;
				return {
					...movie,
					id: item.id?.toString() || item.url || (item.title + "-" + index),
					image: metadata.poster_url || item.image,
					largeImage: metadata.large_poster_url || metadata.poster_url || item.image,
					url: postURL,
					postURL: metadata.link_url,
					author: author.name,
					username: metadata.username || author._microblog?.username,
					avatar: metadata.user_avatar_url || author.avatar,
					hostname: hostnameForURL(postURL),
					overview: metadata.overview || item.content_text,
					isDiscover: true
				};
			}));
			hasLoadedMoviesRef.current = true;
		}
		catch {
			if (requestID === activeMoviesRequestRef.current) {
				hasLoadedMoviesRef.current = false;
				setMoviesError(true);
				if (!refresh) setMovies([]);
			}
		}
		finally {
			if (requestID === activeMoviesRequestRef.current) {
				activeMoviesRequestRef.current = null;
				setLoading(false);
				setRefreshing(false);
			}
		}
	}

	async function loadWatchedPosts(refresh = false) {
		watchedRequestRef.current?.abort();
		const request = new AbortController();
		watchedRequestRef.current = request;
		setWatchedError(false);
		setWatchedRefreshing(refresh);
		try {
			const context = await loadProfilePostsContext();
			if (request.signal.aborted) return;
			if (JSON.stringify(context.cacheIdentity) !== JSON.stringify(watchedContextRef.current?.cacheIdentity)) {
				setWatchedPosts(null);
			}
			watchedContextRef.current = context;
			if (refresh) {
				await deleteProfilePostsCache(context.cacheIdentity, WATCHED_POSTS_CACHE);
			}
			else {
				const cached = await readProfilePostsCache(context.cacheIdentity, WATCHED_POSTS_CACHE);
				if (request.signal.aborted) return;
				if (cached !== null) {
					setWatchedPosts(cached);
					return;
				}
				setWatchedRefreshing(true);
			}
			if (request.signal.aborted) return;
			if (!context.token) throw new Error("Missing sign-in token");

			const posts = await fetchWatchedPosts(context, request.signal);
			if (request.signal.aborted) return;
			setWatchedPosts(posts);
			await writeProfilePostsCache(context.cacheIdentity, posts, WATCHED_POSTS_CACHE);
		}
		catch {
			if (!request.signal.aborted) setWatchedError(true);
		}
		finally {
			if (!request.signal.aborted) setWatchedRefreshing(false);
		}
	}

	async function loadWatchlist(refresh = false) {
		watchlistRequestRef.current?.abort();
		const request = new AbortController();
		watchlistRequestRef.current = request;
		setWatchlist(current => ({ items: refresh ? current.items : null, refreshing: refresh, error: false }));
		try {
			const items = await fetchMovieWatchlist(request.signal);
			if (!request.signal.aborted) setWatchlist({ items, refreshing: false, error: false });
		}
		catch {
			if (!request.signal.aborted) {
				setWatchlist(current => ({ items: current.items ?? [], refreshing: false, error: true }));
			}
		}
		finally {
			if (watchlistRequestRef.current === request) watchlistRequestRef.current = null;
		}
	}

	async function removeFromWatchlist(id) {
		const pending = pendingRemovals.current;
		if (pending.has(id)) return;
		pending.add(id);
		try {
			await removeMovieFromWatchlist(id);
		}
		catch (error) {
			if (watchlistFocused.current) Alert.alert("Couldn’t remove from Watchlist", error.message);
		}
		finally {
			pending.delete(id);
		}
	}

	function onSelectMovie(item) {
		if (item.isDiscover && item.postURL) {
			navigation.navigate("PostDetails", {
				movie: item,
				post: { url: item.postURL, avatar: item.avatar, author: item.author || item.username, username: item.username }
			});
			return;
		}
		if (item.isDiscover && item.url) {
			InAppBrowser.open(item.url, {
				animated: true
			});
			return;
		}

		if (!item.tmdbURL && item.letterboxdURL && isWatchlist) {
			InAppBrowser.open(item.letterboxdURL, { animated: true });
			return;
		}

		if (isWatchlist) skipWatchlistLoadOnReturn.current = true;

		if (item.isTVEpisode) {
			navigation.navigate("TVEpisodeDetails", { episode: item });
		}
		else if (item.isTVSeries || item.seasonsCount > 0) {
			navigation.navigate("TVSeasons", { movie: item });
		}
		else {
			navigation.navigate("MovieDetails", { movie: item });
		}
	}

	function hideCreditsPane() {
		if (hideCredits || creditsAnimating.current) {
			return;
		}

		if (hideCreditsTimeout.current) {
			clearTimeout(hideCreditsTimeout.current);
			hideCreditsTimeout.current = null;
		}

		creditsAnimating.current = true;
		Animated.timing(creditsTranslateY, {
			toValue: creditsHeight.current || 120,
			duration: 250,
			useNativeDriver: true
		}).start(({ finished }) => {
			creditsAnimating.current = false;
			if (finished) {
				setHideCredits(true);
			}
		});
	}

	function hostnameForURL(url) {
		if (url == null) {
			return "";
		}

		const s = String(url).trim();
		if (s.length == 0) {
			return "";
		}

		// regex to parse out the hostname
		const without_protocol = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
		const host_with_auth = without_protocol.split(/[/?#]/)[0];
		const host = host_with_auth.includes("@") ? host_with_auth.split("@").pop() : host_with_auth;
		if (host == null) {
			return "";
		}

		return host.replace(/:\d+$/, "");
	}

	const renderMovie = ({ item }) => {
		return (
			<MovieRow
				movie={item}
				navigation={navigation}
				onPress={() => onSelectMovie(item)}
				onAddToWatchlist={isMovies ? saveToWatchlist : undefined}
				onRemove={isWatchlist ? () => removeFromWatchlist(item.id) : undefined}
				styles={styles}
			>
				<View style={{ flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, alignItems: "center", marginLeft: 5 }}>
					{item.image ? (
						<FastImage style={{ width: MOVIE_POSTER_WIDTH, height: MOVIE_POSTER_HEIGHT, borderRadius: 4, backgroundColor: "#ddd", marginRight: 12 }} source={{ uri: item.image }} />
					) : (
						<View style={{ width: MOVIE_POSTER_WIDTH, height: MOVIE_POSTER_HEIGHT, borderRadius: 4, backgroundColor: "#ddd", marginRight: 12 }} />
					)}
					<View style={{ flex: 1 }}>
						<Text style={styles.movieTitle} numberOfLines={2}>{item.title}</Text>
						{item.isDiscover ? (
							<View style={{ flexDirection: "row", alignItems: "center", marginTop: 7 }}>
								{item.avatar ? <FastImage style={{ width: 22, height: 22, borderRadius: 11, marginRight: 6 }} source={{ uri: item.avatar }} /> : null}
								<Text style={{ color: "#8a8a8a", flex: 1 }} numberOfLines={1}>{item.username ? "@" + item.username : ""}{(item.username && item.hostname) ? " \u2022 " : ""}{item.hostname}</Text>
							</View>
						) : (
							item.username ? <Text style={[styles.movieSecondary, { marginTop: 2 }]}>@{item.username}</Text> : null
						)}
						{(item.year || item.director) ? (
							<Text style={[styles.movieSecondary, { marginTop: 2 }]}>
								{item.year}{(item.year && item.director) ? " \u2022 " : ""}{item.director ? "Directed by " + item.director : ""}
							</Text>
						) : null}
						{item.seasonsCount > 0 ? <Text style={[styles.movieSecondary, { marginTop: 2 }]}>{item.seasonsCount} season{item.seasonsCount == 1 ? "" : "s"}</Text> : null}
					</View>
				</View>
			</MovieRow>
		);
	};

	const list = {
		movies: {
			data: movies,
			showSpinner: loading,
			refreshing,
			onRefresh: () => loadMovies(submittedQueryRef.current, true),
			renderItem: renderMovie,
			error: moviesError,
			emptyMessage: moviesError ? null : "No movies found."
		},
		watched: {
			data: watchedPosts,
			showSpinner: watchedPosts === null && !watchedError,
			refreshing: watchedRefreshing,
			onRefresh: () => loadWatchedPosts(true),
			renderItem: ({ item }) => <ProfilePostRow item={item} navigation={navigation} styles={styles} onShare={sharePost} onDelete={confirmDeletePost} />,
			emptyMessage: watchedError ? "Couldn’t load watched posts." : "No watched posts yet."
		},
		watchlist: {
			data: watchlist.items,
			showSpinner: watchlist.items === null,
			refreshing: watchlist.refreshing,
			onRefresh: () => loadWatchlist(true),
			renderItem: renderMovie,
			emptyMessage: watchlist.error ? "Couldn’t load Watchlist." : "Your Watchlist is empty."
		}
	}[selectedView.id];

	return (
		<View style={[styles.discoverView, { overflow: "hidden" }]} pointerEvents={blocksTouches ? "box-only" : "auto"}>
			<TextInput
				style={styles.searchField}
				defaultValue={searchTextRef.current}
				onChangeText={onChangeSearch}
				onSubmitEditing={onRunSearch}
				onFocus={() => {
					if (!isMovies) return;
					if (hideCreditsTimeout.current) {
						clearTimeout(hideCreditsTimeout.current);
					}
					hideCreditsTimeout.current = setTimeout(hideCreditsPane, 1000);
				}}
				returnKeyType="search"
				placeholder="Search for movies or TV shows"
				placeholderTextColor="#6d6d72"
				clearButtonMode="always"
			/>
			{list.showSpinner ? (
				<View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
					<ActivityIndicator size="small" />
				</View>
			) : (
				<FlatList
					key={selectedView.id}
					contentInsetAdjustmentBehavior="automatic"
					contentContainerStyle={{ flexGrow: 1 }}
					ref={moviesListRef}
					data={list.data}
					keyExtractor={(item, index) => item.id ?? index.toString()}
					renderItem={list.renderItem}
					refreshing={list.refreshing}
					onRefresh={list.onRefresh}
					onScrollBeginDrag={isMovies ? hideCreditsPane : undefined}
					ListHeaderComponent={list.error ? (
						<View style={{ padding: 20, alignItems: "center" }}>
							<Text style={styles.profilePostText}>Couldn’t load movies. Please try again.</Text>
							<Pressable accessibilityRole="button" onPress={list.onRefresh} style={{ padding: 12 }}>
								<Text style={styles.navbarSubmit}>Retry</Text>
							</Pressable>
						</View>
					) : null}
					ListEmptyComponent={list.emptyMessage ? (
						<Text style={[styles.profilePostText, { padding: 20, textAlign: "center" }]}>
							{list.emptyMessage}
						</Text>
					) : null}
				/>
			)}
			{isMovies && !hideCredits && (
				<Animated.View
					onLayout={(event) => {
						creditsHeight.current = event.nativeEvent.layout.height;
					}}
					style={[styles.moviesCreditPane, { transform: [{ translateY: creditsTranslateY }] }]}
				>
					<Image style={styles.moviesCreditImage} source={require("../../images/tmdb.png")} />
					<Text style={styles.moviesCreditText}>Micro.blog and Epilogue use TMDB but are not endorsed, certified, or otherwise approved by TMDB.</Text>
				</Animated.View>
			)}
			<BookshelfPopupMenu
				ref={menuRef}
				bookshelves={movieViews}
				selectedBookshelfID={selectedView.id}
				onSelect={onSelectView}
				dismissLabel="Close Movies menu"
			/>
			<WatchlistToast toast={toast} />
		</View>
	);
}
