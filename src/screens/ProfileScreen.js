import React, { useState } from "react";
import type { Node } from "react";
import { Alert, TextInput, ActivityIndicator, DeviceEventEmitter, Pressable, Button, Image, StyleSheet, Text, SafeAreaView, View, FlatList, useColorScheme, Animated, LayoutAnimation } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import * as Application from "expo-application";

import { keys, libbyAPIURL } from "../Constants";
import { useEpilogueStyle } from '../hooks/useEpilogueStyle';
import { useProfilePostActions } from "../hooks/useProfilePostActions";
import epilogueStorage from "../Storage";
import { clearBookCaches } from "../BookshelfCache";
import { Icon } from "../Icon";
import { readProfilePostsCache, writeProfilePostsCache, clearProfilePostsCaches, mergeProfilePosts } from "../ProfilePostsCache";
import { fetchProfilePostsPage, loadProfilePostsContext, moviePostSources, parseProfilePosts, profilePostDeletedEvent } from "../ProfilePosts";
import { ProfilePostRow } from "../ProfilePostRow";

const profilePostSources = [
	{ filter: "micro.blog/books/", media_type: "book" },
	...moviePostSources
];

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList);

export function ProfileScreen({ navigation }) {
	const styles = useEpilogueStyle()
	const colorScheme = useColorScheme();
	const is_dark = (colorScheme == "dark");
	const versionPaneOpacity = React.useRef(new Animated.Value(1)).current;
	const versionPaneTranslateY = React.useRef(new Animated.Value(0)).current;
	const hasHiddenVersionPane = React.useRef(false);
	const [ username, setUsername ] = useState("");
	const [ hostname, setHostname ] = useState("Micro.blog");
	const [ posts, setPosts ] = useState([]);
	const [ isDownloading, setDownloading ] = useState(true);
	const [ hasLoadedPosts, setHasLoadedPosts ] = useState(false);
	const [ isSearching, setSearching ] = useState(false);
	const [ searchText, setSearchText ] = useState("");
	const [ blogName, setBlogName ] = useState();
	const [ libraryName, setLibraryName ] = useState("");
	const filteredPosts = React.useMemo(() => {
		const query = searchText.trim().toLowerCase();
		return query ? posts.filter(post => post.display_text.toLowerCase().includes(query)) : posts;
	}, [posts, searchText]);
	const appVersionLabel = appVersionDisplayLabel();
	const appBuildLabel = appBuildDisplayLabel();

	const activePostsLoad = React.useRef(0);
	const postsContext = React.useRef(null);
	const { sharePost, confirmDeletePost, blocksTouches } = useProfilePostActions(postsContext);

    useFocusEffect(
		React.useCallback(() => {
			const libbyStatus = new AbortController();
			onFocus(navigation);
			loadLibbyStatus(libbyStatus.signal);
			const subscription = DeviceEventEmitter.addListener(profilePostDeletedEvent, (cacheIdentity, url) => {
				if (JSON.stringify(cacheIdentity) !== JSON.stringify(postsContext.current?.cacheIdentity)) return;
				setPosts(items => items.filter(post => post.url !== url));
				loadPosts(true);
			});
			
			return () => {
				libbyStatus.abort();
				subscription.remove();
				onBlur(navigation);
			};
		}, [])
	);

	React.useLayoutEffect(() => {
		setupSignOutButton();
	}, [is_dark, styles]);
		
	function onFocus(navigation) {
		clearDraft();		
		setupSignOutButton();
		loadPosts();
		
		epilogueStorage.get(keys.currentUsername).then(current_username => {
			setUsername(current_username);
		});

		epilogueStorage.get(keys.currentBlogName).then(blog_name => {
			if ((blog_name != undefined) && (blog_name.length > 0)) {
				setBlogName(blog_name);
			}
			else {
				setBlogName("");
			}
		});

		epilogueStorage.get(keys.micropubURL).then(micropub_url => {
			if ((micropub_url == undefined) || micropub_url.includes("micro.blog")) {
				setHostname("Micro.blog");
			}
			else {
				let pieces = micropub_url.split("/");
				let hostname = pieces[2];
				setHostname(hostname);
			}
		});
	}

	function onBlur(navigation) {
		activePostsLoad.current += 1;
	}

	async function loadLibbyStatus(signal) {
		try {
			const token = await epilogueStorage.get(keys.authToken);
			if (signal.aborted || !token) return;
			const response = await fetch(`${libbyAPIURL}/status`, {
				headers: { Authorization: `Bearer ${token}` },
				signal
			});
			if (!response.ok) return;
			const data = await response.json();
			if (signal.aborted) return;
			setLibraryName(data?.status === "connected" && typeof data.library_name === "string" ? data.library_name.trim() : "");
		}
		catch {
			// Libby status is optional on the profile screen.
		}
	}

	function clearDraft() {
		epilogueStorage.set(keys.currentTitle, "");
		epilogueStorage.set(keys.currentText, "");
		epilogueStorage.set(keys.currentTextExtra, "");				
	}

	async function loadPosts(keepCurrentPosts = false) {
		const loadID = ++activePostsLoad.current;
		setDownloading(true);
		if (!keepCurrentPosts) {
			setHasLoadedPosts(false);
			setPosts([]);
			setSearching(false);
			setSearchText("");
		}
		const context = { ...await loadProfilePostsContext(), loadID };
		if (loadID !== activePostsLoad.current) return;
		postsContext.current = context;
		const cachedPosts = await readProfilePostsCache(context.cacheIdentity);
		if (loadID !== activePostsLoad.current) {
			return;
		}
		if (cachedPosts !== null) {
			setPosts(cachedPosts);
			setHasLoadedPosts(true);
		}
		const sources = profilePostSources.map(source => {
			return {
				...source,
				// Each filtered feed must reach its own newest cached post.
				latestCachedID: cachedPosts?.find(post => post.text.includes(source.filter))?.id,
				offset: 0,
				is_done: false
			};
		});

		loadNextPostsPage(context, sources, 0, cachedPosts || [], cachedPosts !== null || keepCurrentPosts);
	}

	function loadNextPostsPage(context, sources, source_index, previous_posts, did_initial_update) {
		if (context.loadID !== activePostsLoad.current) {
			return;
		}

		if (source_index == -1) {
			setPosts(previous_posts);
			setDownloading(false);
			setHasLoadedPosts(true);
			writeProfilePostsCache(context.cacheIdentity, previous_posts);
			return;
		}

		const source = sources[source_index];
		fetchProfilePostsPage(context, source, source.offset, source.offset === 0 ? 20 : undefined).then(items => {
			if (context.loadID !== activePostsLoad.current) {
				return;
			}
			const new_items = parseProfilePosts(items, source);
			const num_posts = items.length;

			const new_sources = sources.slice();
			const reached_cache = source.latestCachedID != null && items.some(item =>
				String(item.properties?.uid?.[0]) === source.latestCachedID
			);
			if (num_posts == 0 || reached_cache) {
				new_sources[source_index] = {
					...source,
					is_done: true
				};
			}
			else {
				new_sources[source_index] = {
					...source,
					offset: source.offset + num_posts
				};
			}

			const should_update = !did_initial_update && initialPostPagesLoaded(new_sources);
			const merged_posts = mergeProfilePosts(previous_posts, new_items);
			if (should_update) {
				setPosts(merged_posts);
			}

			setTimeout(function() {
				const next_source_index = nextPostSourceIndex(new_sources, source_index);
				loadNextPostsPage(context, new_sources, next_source_index, merged_posts, did_initial_update || should_update);
			}, 500);
		}).catch(error => {
			if (context.loadID === activePostsLoad.current) {
				setDownloading(false);
				console.log("Error downloading profile posts", error);
			}
		});
	}

	function nextPostSourceIndex(sources, current_index) {
		for (let i = 1; i <= sources.length; i++) {
			const index = (current_index + i) % sources.length;
			if (!sources[index].is_done) {
				return index;
			}
		}

		return -1;
	}

	function initialPostPagesLoaded(sources) {
		return sources.every(source => {
			return source.is_done || source.offset > 0;
		});
	}

	function onChangePressed() {
		navigation.navigate("External");
	}

	function onSignOut() {		
		Alert.alert("Sign out of Epilogue?", "", [
		  {
			text: "Cancel",
			style: "cancel"
		  },
		  {
			text: "Sign Out",
			onPress: async () => {
			  await clearSettings();
			  // Profile can open above any iPad detail stack. Reset them all so
			  // Bookshelves takes the user through the normal sign-in flow.
			  navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
			}
		  }
		]);
	}
	  
	function clearSettings() {
		activePostsLoad.current += 1;
		clearProfilePostsCaches();
		clearBookCaches();
		return Promise.all([
			keys.authToken, keys.currentUsername, keys.currentBlogID,
			keys.currentBlogName, keys.blogCount, keys.currentBookshelf,
			keys.currentSearch, keys.currentText, keys.currentPostURL,
			keys.allBookshelves, keys.meURL, keys.authState, keys.authURL,
			keys.tokenURL, keys.micropubURL, keys.micropubToken,
			keys.lastMicropubToken, keys.appleUserID, keys.appleIdentityToken, keys.notesKey
		].map(key => epilogueStorage.remove(key)));
	}

	function setupSignOutButton() {
		navigation.setOptions({
			headerRight: () => (
			  <Pressable onPress={() => { onSignOut(); }}>
			  	<Text style={styles.navbarSubmit}>Sign Out</Text>
			  </Pressable>
			)
		});		
	}
	
	function onShowBlogs() {
		navigation.navigate("Blogs");
	}

	function onNotesKeyPressed() {
		navigation.navigate("NotesKey");
	}

	function toggleSearch(isVisible) {
		LayoutAnimation.configureNext({
			duration: 200,
			update: { type: LayoutAnimation.Types.easeInEaseOut }
		});
		setSearching(isVisible);
		if (!isVisible) {
			setSearchText("");
		}
	}

	function hideVersionPane() {
		if (hasHiddenVersionPane.current) {
			return;
		}

		hasHiddenVersionPane.current = true;
		Animated.parallel([
			Animated.timing(versionPaneOpacity, {
				toValue: 0,
				duration: 220,
				useNativeDriver: true
			}),
			Animated.timing(versionPaneTranslateY, {
				toValue: 16,
				duration: 220,
				useNativeDriver: true
			})
		]).start();
	}
	
	return (
		<View style={styles.container} pointerEvents={blocksTouches ? "box-only" : "auto"}>
			<View style={styles.profilePane}>
				<Image style={styles.profilePhoto} source={{ uri: "https://micro.blog/" + username + "/avatar.jpg" }} />
				<Text style={styles.profileUsername}>@{username}</Text>
				<View style={styles.profileExtras}>
					{ !isDownloading &&
						<Pressable onPress={() => { onShowBlogs(); }}>
							<Text style={styles.profileStatus}>{blogName}</Text>
						</Pressable>
					}
					{ isDownloading && 
						<Text style={styles.profileStatus}>Downloading posts</Text>
					}
					{ isDownloading &&
						<ActivityIndicator style={styles.profileSpinner} animating={isDownloading} hidesWhenStopped={true} />						
					}
				</View>
			</View>
			{isSearching ? (
				<View style={[styles.micropubPane, profileSearchStyles.searchPane]}>
					<TextInput
						style={[styles.searchField, profileSearchStyles.field]}
						value={searchText}
						onChangeText={setSearchText}
						placeholder="Search posts"
						placeholderTextColor="#777777"
						accessibilityLabel="Search posts"
						autoFocus={true}
						autoCorrect={false}
						autoCapitalize="none"
						returnKeyType="done"
						clearButtonMode="while-editing"
					/>
					<Pressable
						style={profileSearchStyles.button}
						hitSlop={10}
						accessibilityRole="button"
						accessibilityLabel="Cancel post search"
						onPress={() => toggleSearch(false)}
					>
						<Text style={styles.micropubButtonTitle}>Cancel</Text>
					</Pressable>
				</View>
			) : (
				<View style={[styles.micropubPane, profileSearchStyles.controlsPane]}>
					<Text style={[styles.micropubHostname, profileSearchStyles.hostname]} numberOfLines={1}>Posting to: {hostname}</Text>
					<Pressable style={[styles.micropubButton, styles.profileMicropubButton]} onPress={() => { onChangePressed(); }}>
						<Text style={styles.micropubButtonTitle} accessibilityLabel="change posting blog">Change...</Text>
					</Pressable>
					<Pressable style={[styles.micropubButton, styles.profileMicropubButton, profileSearchStyles.buttonGap]} onPress={() => { onNotesKeyPressed(); }}>
						<Text style={styles.micropubButtonTitle} accessibilityLabel="set secret key">Notes Key...</Text>
					</Pressable>
					<Pressable
						style={[styles.micropubButton, styles.profileMicropubButton, profileSearchStyles.button, profileSearchStyles.buttonGap, !hasLoadedPosts && profileSearchStyles.disabled]}
						hitSlop={10}
						accessibilityRole="button"
						accessibilityLabel="Search posts"
						accessibilityState={{ disabled: !hasLoadedPosts }}
						disabled={!hasLoadedPosts}
						onPress={() => toggleSearch(true)}
					>
						<Icon name="discover" color={is_dark ? "#E5E7EB" : "#000000"} size={16} />
					</Pressable>
				</View>
			)}
			<View style={[styles.profilePane, profileLibbyStyles.row]}>
				<Pressable
					style={({ pressed }) => [styles.plainButton, styles.profileLibbyButton, profileLibbyStyles.button, pressed && profileLibbyStyles.pressed]}
					accessibilityRole="button"
					hitSlop={6}
					onPress={() => navigation.navigate("Libby")}
				>
					<Image source={require("../../images/libby.png")} style={profileLibbyStyles.icon} accessible={false} />
					<Text style={[styles.micropubButtonTitle, profileLibbyStyles.title]}>{libraryName || "Connect to Libby"}</Text>
				</Pressable>
			</View>
			<AnimatedFlatList
				style={styles.profilePosts}
				contentContainerStyle={styles.profilePostsContent}
				data = {filteredPosts}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="on-drag"
				onScrollBeginDrag={hideVersionPane}
				onMomentumScrollBegin={hideVersionPane}
				renderItem={({ item }) => <ProfilePostRow item={item} navigation={navigation} styles={styles} onShare={sharePost} onDelete={confirmDeletePost} />}
				keyExtractor = { item => item.id }
			/>
			<Animated.View
				style={[
					styles.profileVersionPaneContainer,
					{
						opacity: versionPaneOpacity,
						transform: [{ translateY: versionPaneTranslateY }]
					}
				]}
			>
				<Pressable style={styles.profileVersionPane}>
					<Text style={styles.profileVersionText}>
						{appVersionLabel}
						{appBuildLabel.length > 0 ? (
							<Text style={styles.profileVersionBuildText}> {appBuildLabel}</Text>
						) : null}
					</Text>
				</Pressable>
			</Animated.View>
		</View>
	);
}

const profileLibbyStyles = StyleSheet.create({
	row: { paddingLeft: 14, paddingRight: 14, paddingTop: 10, paddingBottom: 10 },
	button: {
		flexDirection: "row",
		flexShrink: 1,
		alignItems: "center",
		gap: 8,
		minHeight: 30,
		marginLeft: 0,
		paddingLeft: 6,
		paddingRight: 6
	},
	icon: { width: 22, height: 22 },
	title: { flexShrink: 1 },
	pressed: { opacity: 0.7 }
});

const profileSearchStyles = StyleSheet.create({
	controlsPane: {
		paddingRight: 15
	},
	hostname: {
		flexShrink: 1
	},
	button: {
		marginLeft: 12,
		alignItems: "center",
		justifyContent: "center"
	},
	disabled: {
		opacity: 0.35
	},
	buttonGap: {
		marginLeft: 10
	},
	searchPane: {
		paddingRight: 15
	},
	field: {
		flex: 1,
		marginTop: 0,
		marginBottom: 0,
		marginLeft: 0,
		marginRight: 0,
		paddingTop: 0,
		paddingBottom: 0,
		textAlignVertical: "center"
	},
	emptyText: {
		padding: 20,
		textAlign: "center"
	}
});

function appVersionDisplayLabel() {
	const appVersion = Application.nativeApplicationVersion || "";
	const versionText = appVersion.length > 0 ? appVersion : "Unknown";

	return `Epilogue ${versionText}`;
}

function appBuildDisplayLabel() {
	const buildVersion = Application.nativeBuildVersion || "";

	if (buildVersion.length > 0) {
		return `(${buildVersion})`;
	}

	return "";
}
