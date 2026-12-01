import React from "react";
import { Text, View } from "react-native";
import FastImage from "react-native-fast-image";
import { keys } from "./Constants";
import epilogueStorage from "./Storage";
import { SwipeableRemoveRow } from "./SwipeableRemoveRow";

const postActions = [
	{ id: "share", title: "Share", systemIcon: "square.and.arrow.up" },
	{ id: "edit", title: "Edit Post", systemIcon: "square.and.pencil" },
	{ id: "delete", title: "Delete", systemIcon: "trash", destructive: true, attributes: { destructive: true } }
];

export function ProfilePostRow({ item, navigation, styles, onShare, onDelete }) {
	async function editPost() {
		await Promise.all([
			epilogueStorage.set(keys.currentPostURL, item.url),
			epilogueStorage.set(keys.currentText, item.text),
			epilogueStorage.set(keys.currentTitle, ""),
			epilogueStorage.set(keys.currentTextExtra, "")
		]);
		navigation.navigate("Post", { books: [] });
	}

	function selectAction(action) {
		if (action === "edit") return editPost();
		if (action === "share") return onShare(item.url);
		if (action === "delete") return onDelete(item.url);
	}

	return (
		<SwipeableRemoveRow
			onPress={editPost}
			onRemove={() => onDelete(item.url)}
			accessibilityLabel="Delete post"
			containerStyle={styles.profilePostDivider}
			menuActions={postActions}
			onMenuAction={selectAction}
			styles={styles}
		>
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
		</SwipeableRemoveRow>
	);
}
