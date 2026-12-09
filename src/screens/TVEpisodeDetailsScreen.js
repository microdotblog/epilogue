import React from "react";
import { Pressable, ScrollView, Text, View, useColorScheme } from "react-native";
import FastImage from "react-native-fast-image";

import { useEpilogueStyle } from "../hooks/useEpilogueStyle";
import { Icon } from "../Icon";
import { startMoviePost } from "../MoviePost";
import { WatchlistButton } from "../WatchlistButton";

export function TVEpisodeDetailsScreen({ navigation, route }) {
	const styles = useEpilogueStyle();
	const is_dark = (useColorScheme() == "dark");
	const episode = route.params?.episode;
	const showTitle = route.params?.showTitle;

	React.useEffect(() => {
		navigation.setOptions({
			headerRight: () => (
				<Pressable onPress={() => startMoviePost(navigation, episode)} hitSlop={10}>
					<Icon name="publish" color={is_dark ? "#FFFFFF" : "#000000"} size={18} style={styles.navbarNewIcon} accessibilityLabel="new post" />
				</Pressable>
			)
		});
	}, [navigation, episode, styles, is_dark]);

	return (
		<ScrollView style={styles.bookDetailsScroll}>
			<View style={[styles.episodeDetails, styles.episodeDetailsTop, styles.mediaDetailsTop]}>
				{episode?.largeImage ? (
					<FastImage style={styles.episodeDetailsPoster} source={{ uri: episode.largeImage }} />
				) : (
					<View style={[styles.episodeDetailsPoster, { backgroundColor: "#DEDEDE", borderRadius: 6 }]} />
				)}
				<Text style={styles.bookDetailsTitle}>{episode?.title}</Text>
				{showTitle ? <Text style={styles.bookDetailsAuthor}>{showTitle}</Text> : null}
				{episode?.airDate ? <Text style={styles.bookDetailsAuthor}>{episode.airDate}</Text> : null}
			</View>
			<WatchlistButton key={episode?.tmdbURL || episode?.letterboxdURL} movie={episode} styles={styles} />
			{episode?.overview ? (
				<View style={styles.movieDescription}>
					<Text style={styles.bookDetailsDescription}>{episode.overview}</Text>
				</View>
			) : null}
			{episode?.postText ? (
				<View style={styles.bookDetailsDescription}>
					<Text></Text>
				</View>
			) : null}
		</ScrollView>
	)
}
