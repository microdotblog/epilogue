import React from "react";
import { Pressable, Text, View } from "react-native";
import FastImage from "react-native-fast-image";
import { keys } from "./Constants";
import epilogueStorage from "./Storage";

export function ProfilePostRow({ item, navigation, styles }) {
	async function editPost() {
		await Promise.all([
			epilogueStorage.set(keys.currentPostURL, item.url),
			epilogueStorage.set(keys.currentText, item.text),
			epilogueStorage.set(keys.currentTitle, ""),
			epilogueStorage.set(keys.currentTextExtra, "")
		]);
		navigation.navigate("Post", { books: [] });
	}

	return (
		<Pressable accessibilityRole="button" onPress={editPost}>
			<View style={styles.profilePost}>
				{item.cover_url ? (
					<FastImage style={styles.profilePostCover} source={{ uri: item.cover_url }} />
				) : (
					<View style={styles.profilePostCover} />
				)}
				<View style={styles.profilePostContent}>
					<Text style={styles.profilePostText} ellipsizeMode="tail" numberOfLines={4}>{item.display_text}</Text>
					<Text style={styles.profilePostDate}>{item.posted_at}</Text>
				</View>
			</View>
		</Pressable>
	);
}
