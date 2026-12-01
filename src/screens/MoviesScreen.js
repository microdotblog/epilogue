import React, { useRef, useState } from "react";
import { ActivityIndicator, Animated, DeviceEventEmitter, FlatList, Image, Keyboard, Platform, Pressable, Text, TextInput, useColorScheme, View } from "react-native";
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
import { fetchWatchedPosts, loadProfilePostsContext, profilePostDeletedEvent } from "../ProfilePosts";
import { ProfilePostRow } from "../ProfilePostRow";
import { deleteProfilePostsCache, readProfilePostsCache, WATCHED_POSTS_CACHE, writeProfilePostsCache } from "../ProfilePostsCache";

const movieViews = [
	{ id: "movies", title: "Movies" },
	{ id: "watched", title: "Watched" }
];

export function MoviesScreen({ navigation }) {
	const styles = useEpilogueStyle();
	useProfileHeader(navigation, styles);
	const tint = useColorScheme() === "dark" ? "#FFFFFF" : "#000000";
	const [ selectedView, setSelectedView ] = useState(movieViews[0]);
	const isWatched = selectedView.id === "watched";
	const menuRef = useRef(null);
	const moviesListRef = useRef(null);

	const [ movies, setMovies ] = useState([]);
	const [ loading, setLoading ] = useState(true);
	const [ refreshing, setRefreshing ] = useState(false);
	const searchTextRef = useRef("");
	const submittedQueryRef = useRef("");
	const hasLoadedMoviesRef = useRef(false);
	const activeMoviesRequestRef = useRef(0);

	const [ watchedPosts, setWatchedPosts ] = useState(null);
	const [ watchedRefreshing, setWatchedRefreshing ] = useState(false);
	const [ watchedError, setWatchedError ] = useState(false);
	const watchedContextRef = useRef(null);
	const watchedRequestRef = useRef(null);
	const { sharePost, confirmDeletePost, blocksTouches } = useProfilePostActions(watchedContextRef);

	const [ hideCredits, setHideCredits ] = useState(false);
	const hideCreditsTimeout = useRef(null);
	const creditsHeight = useRef(0);
	const creditsAnimating = useRef(false);
	const creditsTranslateY = useRef(new Animated.Value(0)).current;

	useScrollToTop(moviesListRef);

	React.useLayoutEffect(() => {
		navigation.setOptions({
			headerTitle: () => (
				<BookshelfPopupMenuTrigger accessibilityLabel={selectedView.title} accessibilityHint="Shows Movies and Watched" menuRef={menuRef}>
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
		if (!hasLoadedMoviesRef.current) {
			loadMovies(submittedQueryRef.current);
		}
	}, [isWatched]));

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
			activeMoviesRequestRef.current += 1;
			if (hideCreditsTimeout.current) {
				clearTimeout(hideCreditsTimeout.current);
			}
			creditsTranslateY.stopAnimation();
		};
	}, [creditsTranslateY]);

	function onSelectView(view) {
		setSelectedView(view);
		if (view.id === "watched") Keyboard.dismiss();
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
			loadMovies(query);
		}
	}

	async function loadMovies(query, refresh = false) {
		submittedQueryRef.current = query;
		const requestID = ++activeMoviesRequestRef.current;
		setRefreshing(refresh);
		setLoading(!refresh);
		try {
			const token = await epilogueStorage.get(keys.authToken);
			const options = token ? { headers: { Authorization: "Bearer " + token } } : {};
			const endpoint = query ? "search?" + new URLSearchParams({ q: query }).toString() : "discover";
			const response = await fetch("https://micro.blog/movies/" + endpoint, options);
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
					tmdbURL: metadata.tmdb_url,
					letterboxdURL: metadata.letterboxd_url,
					postText: metadata.post_text
				};
				if (query) {
					return {
						...movie,
						id: item.id?.toString() || metadata.tmdb_id || (item.title + "-" + index),
						image: item.image,
						largeImage: metadata.large_poster_url || item.image,
						overview: metadata.overview,
						isDiscover: false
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
				if (!refresh) setMovies([]);
			}
		}
		finally {
			if (requestID === activeMoviesRequestRef.current) {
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

		if ((item.seasonsCount != null) && (item.seasonsCount > 0)) {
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
			<Pressable onPress={() => { onSelectMovie(item); }}>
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
							item.username ? <Text style={{ color: "#5f5f5f", marginTop: 2 }}>@{item.username}</Text> : null
						)}
						{(item.year || item.director) ? (
							<Text style={{ color: "#5f5f5f", marginTop: 2 }}>
								{item.year}{(item.year && item.director) ? " \u2022 " : ""}{item.director ? "Directed by " + item.director : ""}
							</Text>
						) : null}
						{item.seasonsCount > 0 ? <Text style={{ color: "#5f5f5f", marginTop: 2 }}>{item.seasonsCount} season{item.seasonsCount == 1 ? "" : "s"}</Text> : null}
					</View>
				</View>
			</Pressable>
		);
	};

	const showSpinner = isWatched ? watchedPosts === null && !watchedError : loading;

	return (
		<View style={[styles.discoverView, { overflow: "hidden" }]} pointerEvents={blocksTouches ? "box-only" : "auto"}>
			{!isWatched && (
				<TextInput style={styles.searchField} defaultValue={searchTextRef.current} onChangeText={onChangeSearch} onEndEditing={onRunSearch} onFocus={() => {
					if (hideCreditsTimeout.current) {
						clearTimeout(hideCreditsTimeout.current);
					}
					hideCreditsTimeout.current = setTimeout(hideCreditsPane, 1000);
				}} returnKeyType="search" placeholder="Search for movies or TV shows" placeholderTextColor="#6d6d72" clearButtonMode="always" />
			)}
			{showSpinner ? (
				<View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
					<ActivityIndicator size="small" />
				</View>
			) : (
				<FlatList
					key={selectedView.id}
					contentInsetAdjustmentBehavior="automatic"
					contentContainerStyle={{ flexGrow: 1 }}
					ref={moviesListRef}
					data={isWatched ? watchedPosts : movies}
					keyExtractor={(item, index) => item.id ?? index.toString()}
					renderItem={isWatched
						? ({ item }) => <ProfilePostRow item={item} navigation={navigation} styles={styles} onShare={sharePost} onDelete={confirmDeletePost} />
						: renderMovie}
					refreshing={isWatched ? watchedRefreshing : refreshing}
					onRefresh={isWatched ? () => loadWatchedPosts(true) : () => loadMovies(submittedQueryRef.current, true)}
					onScrollBeginDrag={isWatched ? undefined : hideCreditsPane}
					ListEmptyComponent={isWatched ? (
						<Text style={[styles.profilePostText, { padding: 20, textAlign: "center" }]}>
							{watchedError ? "Couldn’t load watched posts." : "No watched posts yet."}
						</Text>
					) : null}
				/>
			)}
			{!isWatched && !hideCredits && (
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
		</View>
	);
}
