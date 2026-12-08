import { keys } from "./Constants";
import epilogueStorage from "./Storage";

const endpoint = "https://micro.blog/movies/watchlist";

async function watchlistRequest(options) {
	const token = await epilogueStorage.get(keys.authToken);
	if (!token) throw new Error("Sign in to use Watchlist.");
	const response = await fetch(endpoint, {
		...options,
		headers: {
			Authorization: "Bearer " + token,
			Accept: "application/feed+json, application/json",
			...options.headers
		}
	});
	if (!response.ok) {
		const data = await response.json().catch(() => null);
		throw new Error(typeof data?.error === "string" ? data.error : "Please try again.");
	}
	return response;
}

export async function fetchMovieWatchlist(signal) {
	const response = await watchlistRequest({ signal });
	const { items } = await response.json();
	if (!Array.isArray(items)) throw new Error("Invalid Watchlist feed");

	return items.map(item => {
		const metadata = item._microblog || {};
		const tmdbURL = metadata.tmdb_url;
		const seriesID = tmdbURL?.match(/^https:\/\/(?:www\.)?themoviedb\.org\/tv\/(\d+)\/?$/i)?.[1];
		return {
			id: item.id,
			title: item.title,
			image: item.image || metadata.poster_url,
			largeImage: metadata.poster_url || item.image,
			overview: item.content_text,
			tmdbURL,
			tmdbId: metadata.tmdb_id || seriesID,
			letterboxdURL: metadata.letterboxd_url,
			isTVSeries: Boolean(seriesID)
		};
	});
}

export async function addMovieToWatchlist(movie) {
	const response = await watchlistRequest({
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			tmdb_url: movie.tmdbURL,
			title: movie.title,
			poster_url: movie.image
		})
	});
	return response.status === 201;
}
