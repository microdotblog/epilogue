import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert, Platform, Pressable, StyleSheet, Text, View, useColorScheme } from "react-native";
import { ContextMenu } from "./ContextMenu";
import { startMoviePost } from "./MoviePost";
import { addMovieToWatchlist, movieWatchlistURL } from "./MovieWatchlist";
import { SwipeableRemoveRow } from "./SwipeableRemoveRow";

const newPostAction = { id: "post", title: "New Post", systemIcon: "square.and.pencil" };
const watchlistAction = { id: "watchlist", title: "Add to Watchlist", systemIcon: "star" };
const savedMovieActions = [
	newPostAction,
	{ id: "remove", title: "Remove", systemIcon: "trash", destructive: true, attributes: { destructive: true } }
];

export function MovieRow({ movie, navigation, onPress, onAddToWatchlist, onRemove, styles, children }) {
	if (onRemove) {
		return (
			<SwipeableRemoveRow
				onPress={onPress}
				onRemove={onRemove}
				pressedStyle={styles.bookListItemPressed}
				accessibilityLabel="Remove from Watchlist"
				menuActions={savedMovieActions}
				onMenuAction={action => {
					if (action === "post") return startMoviePost(navigation, movie);
					if (action === "remove") return onRemove();
				}}
				styles={styles}
			>
				{children}
			</SwipeableRemoveRow>
		);
	}

	const row = (
		<Pressable accessibilityRole="button" onPress={onPress} onLongPress={movie ? () => {} : undefined}>
			{children}
		</Pressable>
	);
	if (!movie) return row;

	const url = onAddToWatchlist && movieWatchlistURL(movie);
	return (
		<ContextMenu actions={url ? [newPostAction, watchlistAction] : [newPostAction]} onPress={({ nativeEvent }) => {
			if (nativeEvent.index === 0) return startMoviePost(navigation, movie);
			if (nativeEvent.index === 1 && url) return onAddToWatchlist(movie, url);
		}}>
			{row}
		</ContextMenu>
	);
}

export function useAddToWatchlist() {
	const pendingAdds = useRef(new Set());
	const [ toast, setToast ] = useState(null);

	useEffect(() => {
		if (!toast) return;
		if (Platform.OS === "ios") {
			AccessibilityInfo.announceForAccessibility(toast.title + ". " + toast.movieTitle);
		}
		const timeout = setTimeout(() => setToast(null), 3000);
		return () => clearTimeout(timeout);
	}, [toast]);

	async function saveToWatchlist(movie, url) {
		const pending = pendingAdds.current;
		if (pending.has(url)) return;

		pending.add(url);
		try {
			const { added } = await addMovieToWatchlist(movie, url);
			setToast({ title: added ? "Added to Watchlist" : "Already on Watchlist", movieTitle: movie.title });
		}
		catch (error) {
			Alert.alert("Couldn’t add to Watchlist", error.message);
		}
		finally {
			pending.delete(url);
		}
	}

	return { saveToWatchlist, toast };
}

export function WatchlistToast({ toast }) {
	const dark = useColorScheme() === "dark";
	if (!toast) return null;

	return (
		<View pointerEvents="none" style={toastStyles.overlay}>
			<View style={[toastStyles.bubble, dark && toastStyles.darkBubble]}>
				<Text accessibilityLiveRegion="polite" style={[toastStyles.message, dark && toastStyles.darkMessage]}>
					<Text style={toastStyles.title}>{toast.title}</Text>
					{"\n"}
					{toast.movieTitle}
				</Text>
			</View>
		</View>
	);
}

const toastStyles = StyleSheet.create({
	overlay: {
		position: "absolute",
		top: 12,
		left: 16,
		right: 16,
		alignItems: "center",
		zIndex: 2
	},
	bubble: {
		maxWidth: 360,
		backgroundColor: "#303030",
		borderRadius: 12,
		paddingHorizontal: 18,
		paddingVertical: 10
	},
	darkBubble: {
		backgroundColor: "#E5E7EB"
	},
	message: {
		color: "#FFFFFF",
		fontSize: 14,
		textAlign: "center"
	},
	darkMessage: {
		color: "#141723"
	},
	title: {
		fontWeight: "600"
	}
});
