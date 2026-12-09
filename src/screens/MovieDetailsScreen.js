import React from "react";
import { Pressable, ScrollView, Text, View, useColorScheme } from "react-native";
import FastImage from "react-native-fast-image";

import { useEpilogueStyle } from "../hooks/useEpilogueStyle";
import { Icon } from "../Icon";
import { startMoviePost } from "../MoviePost";
import { WatchlistButton } from "../WatchlistButton";

export function MovieDetailsScreen({ navigation, route, postPreview }) {
	const styles = useEpilogueStyle();
	const is_dark = (useColorScheme() == "dark");
	const movie = route.params?.movie;

	React.useEffect(() => {
		navigation.setOptions({
			headerRight: () => (
				<Pressable onPress={() => startMoviePost(navigation, movie)} hitSlop={10}>
					<Icon name="publish" color={is_dark ? "#FFFFFF" : "#000000"} size={18} style={styles.navbarNewIcon} accessibilityLabel="new post" />
				</Pressable>
			)
		});
	}, [navigation, movie, styles, is_dark]);

	return (
		<ScrollView style={styles.bookDetailsScroll}>
			{postPreview}
			<View style={[styles.movieDetails, styles.bookDetailsTop, styles.mediaDetailsTop]}>
				{movie?.largeImage ? (
					<FastImage style={styles.movieDetailsPoster} source={{ uri: movie.largeImage }} />
				) : (
					<View style={[styles.movieDetailsPoster, { backgroundColor: "#DEDEDE", borderRadius: 6 }]} />
				)}
				<Text style={styles.bookDetailsTitle}>{movie?.title}</Text>
				{movie?.year ? <Text style={styles.bookDetailsAuthor}>{movie.year}</Text> : null}
				{movie?.director ? <Text style={styles.bookDetailsAuthor}>{movie.director}</Text> : null}
			</View>
			<WatchlistButton key={movie?.tmdbURL || movie?.letterboxdURL} movie={movie} styles={styles} />
			{movie?.overview ? (
				<View style={styles.movieDescription}>
					<Text style={styles.bookDetailsDescription}>{movie.overview}</Text>
				</View>
			) : null}
			{movie?.postText ? (
				<View style={styles.bookDetailsDescription}>
					<Text></Text>
				</View>
			) : null}
		</ScrollView>
	)
}
