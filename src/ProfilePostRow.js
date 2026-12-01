import React, { useRef } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { MenuView } from "@react-native-menu/menu";
import FastImage from "react-native-fast-image";
import { keys } from "./Constants";
import { ContextMenu } from "./ContextMenu";
import epilogueStorage from "./Storage";
import { SwipeableRemoveRow, swipeActivationDistance } from "./SwipeableRemoveRow";

const postActions = [
	{ id: "share", title: "Share", systemIcon: "square.and.arrow.up" },
	{ id: "edit", title: "Edit Post", systemIcon: "square.and.pencil" },
	{ id: "delete", title: "Delete", systemIcon: "trash", destructive: true, attributes: { destructive: true } }
];

export function ProfilePostRow({ item, navigation, styles, onShare, onDelete }) {
	const androidMenu = useRef(null);
	const pressStartX = useRef(undefined);
	const swipeStarted = useRef(false);

	async function editPost() {
		await Promise.all([
			epilogueStorage.set(keys.currentPostURL, item.url),
			epilogueStorage.set(keys.currentText, item.text),
			epilogueStorage.set(keys.currentTitle, ""),
			epilogueStorage.set(keys.currentTextExtra, "")
		]);
		navigation.navigate("Post", { books: [] });
	}

	function onRowTouchStart({ nativeEvent }) {
		pressStartX.current = nativeEvent.pageX;
		swipeStarted.current = false;
	}

	function onRowPress(event) {
		const pageX = event?.nativeEvent?.pageX;
		// A swipe inside the row can still produce an onPress in a modal.
		if (Number.isFinite(pageX) &&
			(swipeStarted.current || Math.abs(pageX - pressStartX.current) > swipeActivationDistance)) {
			return;
		}
		return editPost();
	}

	function selectAction(action) {
		if (action === "edit") return editPost();
		if (action === "share") return onShare(item.url);
		if (action === "delete") return onDelete(item.url);
	}

	const row = (
		<Pressable
			accessibilityRole="button"
			onTouchStart={onRowTouchStart}
			onPress={onRowPress}
			onLongPress={() => androidMenu.current?.show()}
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
			{Platform.OS === "android" && (
				// Use the native popup as an anchor so the row keeps handling short taps.
				<View pointerEvents="none" style={StyleSheet.absoluteFill}>
					<MenuView
						ref={androidMenu}
						style={StyleSheet.absoluteFill}
						actions={postActions}
						onPressAction={({ nativeEvent }) => selectAction(nativeEvent.event)}
					/>
				</View>
			)}
		</Pressable>
	);

	return (
		<SwipeableRemoveRow
			onRemove={() => onDelete(item.url)}
			onSwipeStart={() => { swipeStarted.current = true; }}
			accessibilityLabel="Delete post"
			containerStyle={styles.profilePostDivider}
			styles={styles}
		>
			{Platform.OS === "ios" ? (
				<ContextMenu actions={postActions} onPress={({ nativeEvent }) => selectAction(postActions[nativeEvent.index]?.id)}>
					{row}
				</ContextMenu>
			) : row}
		</SwipeableRemoveRow>
	);
}
