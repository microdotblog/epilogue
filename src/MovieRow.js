import React, { useRef } from "react";
import { Alert, Pressable } from "react-native";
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

export function useAddToWatchlist(onSaved) {
	const pendingAdds = useRef(new Set());

	return async (movie, url) => {
		const pending = pendingAdds.current;
		if (pending.has(url)) return;

		pending.add(url);
		try {
			const added = await addMovieToWatchlist(movie, url);
			onSaved?.();
			Alert.alert(added ? "Added to Watchlist" : "Already on Watchlist", movie.title);
		}
		catch (error) {
			Alert.alert("Couldn’t add to Watchlist", error.message);
		}
		finally {
			pending.delete(url);
		}
	};
}
