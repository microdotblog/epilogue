import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, View, useColorScheme } from "react-native";
import { Icon } from "./Icon";
import { addMovieToWatchlist, fetchMovieWatchlist, findMovieInWatchlist, movieWatchlistURL, removeMovieFromWatchlist } from "./MovieWatchlist";

export function WatchlistButton({ movie, styles }) {
	const url = movieWatchlistURL(movie);
	const tmdbURL = movie?.tmdbURL;
	const letterboxdURL = movie?.letterboxdURL;
	const knownSavedID = movie?.isWatchlisted === true ? movie.id : null;
	const isDark = useColorScheme() === "dark";
	const [ savedID, setSavedID ] = useState(knownSavedID);
	const [ busy, setBusy ] = useState(Boolean(url && knownSavedID == null));
	const pendingChange = useRef(false);

	useEffect(() => {
		if (!url || knownSavedID != null) return;

		const request = new AbortController();
		fetchMovieWatchlist(request.signal).then(items => {
			if (!request.signal.aborted) {
				setSavedID(findMovieInWatchlist({ tmdbURL, letterboxdURL }, items)?.id ?? null);
			}
		}).catch(() => {
			// Leave the Add action available if the Watchlist could not be loaded.
		}).finally(() => {
			if (!request.signal.aborted) setBusy(false);
		});
		return () => request.abort();
	}, [url, tmdbURL, letterboxdURL, knownSavedID]);

	const saved = savedID != null;

	async function changeWatchlist() {
		if (busy || pendingChange.current) return;
		pendingChange.current = true;
		setBusy(true);
		try {
			if (saved) {
				await removeMovieFromWatchlist(savedID);
				setSavedID(null);
			}
			else {
				const { id } = await addMovieToWatchlist(movie, url);
				setSavedID(id);
			}
		}
		catch (error) {
			Alert.alert(saved ? "Couldn’t remove from Watchlist" : "Couldn’t add to Watchlist", error.message);
		}
		finally {
			pendingChange.current = false;
			setBusy(false);
		}
	}

	if (!url) return null;

	return (
		<View style={styles.bookDetailsBookshelves}>
			<Pressable
				accessibilityRole="button"
				accessibilityState={{ busy, selected: saved, disabled: busy }}
				disabled={busy}
				onPress={changeWatchlist}
				style={({ pressed }) => [styles.bookDetailsButton, pressed && styles.bookDetailsButtonPressed]}
			>
				<Icon name="star" size={17} color={isDark ? "#E5E7EB" : "#303030"} style={styles.bookDetailsBookshelfCheck} />
				<Text style={styles.bookDetailsBookshelfTitle}>{saved ? "Remove from Watchlist" : "Add to Watchlist"}</Text>
				{busy && <ActivityIndicator size="small" />}
			</Pressable>
		</View>
	);
}
