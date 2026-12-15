import { DeviceEventEmitter } from "react-native";
import { keys } from "./Constants";
import epilogueStorage from "./Storage";
import { fetchWithMicroBlogSession } from "./MicroBlogSession";

const endpoint = "https://micro.blog/movies/watchlist";
const tmdbBase = "https://www.themoviedb.org";
const watchlistID = /^[1-9]\d{0,19}$/;
const letterboxdFilm = /^https?:\/\/(?:www\.)?letterboxd\.com\/(?:[^/?#]+\/)?film\/([^/?#]+)(?:\/\d+)?\/?(?:[?#].*)?$/i;
const letterboxdShortLink = /^https?:\/\/boxd\.it\/([A-Za-z0-9]+)\/?(?:[?#].*)?$/i;

export const movieWatchlistChangedEvent = "epilogueMovieWatchlistChanged";

function tmdbWatchlistURL(url) {
	const movie = url?.match(/^https?:\/\/(?:www\.)?themoviedb\.org\/movie\/([1-9]\d{0,9})(?:-[^/?#]+)?\/?(?:[?#].*)?$/i)
		|| url?.match(/^https?:\/\/(?:www\.)?callsheetapp\.com\/movie\/([1-9]\d{0,9})\/?(?:[?#].*)?$/i);
	if (movie) return tmdbBase + "/movie/" + movie[1];

	const tv = url?.match(/^https?:\/\/(?:www\.)?themoviedb\.org\/tv\/([1-9]\d{0,9})(?:-[^/?#]+)?(\/season\/\d{1,10}\/episode\/[1-9]\d{0,9})?\/?(?:[?#].*)?$/i);
	if (tv) return tmdbBase + "/tv/" + tv[1] + (tv[2] || "").toLowerCase();
}

function letterboxdWatchlistKey(url) {
	const film = url?.trim().match(letterboxdFilm);
	if (film) return "film/" + film[1];

	const shortLink = url?.trim().match(letterboxdShortLink);
	if (shortLink) return "boxd.it/" + shortLink[1];
}

export function movieWatchlistURL(movie) {
	const tmdbURL = tmdbWatchlistURL(movie?.tmdbURL);
	if (tmdbURL) return tmdbURL;

	if (letterboxdWatchlistKey(movie?.letterboxdURL)) return movie.letterboxdURL.trim();
}

export function findMovieInWatchlist(movie, items) {
	const tmdbURL = tmdbWatchlistURL(movie.tmdbURL);
	const letterboxdKey = letterboxdWatchlistKey(movie.letterboxdURL);
	return items.find(item =>
		(tmdbURL && tmdbURL === tmdbWatchlistURL(item.tmdbURL)) ||
		(letterboxdKey && letterboxdKey === letterboxdWatchlistKey(item.letterboxdURL))
	);
}

async function watchlistRequest(options, path = "") {
	const token = await epilogueStorage.get(keys.authToken);
	if (!token) throw new Error("Sign in to use Watchlist.");
	const response = await fetchWithMicroBlogSession(endpoint + path, {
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
		const tv = tmdbWatchlistURL(tmdbURL)?.match(/\/tv\/(\d+)(\/season\/\d+\/episode\/\d+)?$/);
		return {
			id: item.id,
			title: item.title,
			image: item.image || metadata.poster_url,
			largeImage: metadata.poster_url || item.image,
			overview: item.content_text,
			tmdbURL,
			tmdbId: metadata.tmdb_id || tv?.[1],
			letterboxdURL: metadata.letterboxd_url,
			isWatchlisted: true,
			isTVSeries: Boolean(tv && !tv[2]),
			isTVEpisode: Boolean(tv?.[2])
		};
	});
}

export async function addMovieToWatchlist(movie, url) {
	const response = await watchlistRequest({
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			url,
			title: movie.title,
			poster_url: movie.posterURL || movie.image
		})
	});
	const { id } = await response.json();
	if (typeof id !== "string" || !watchlistID.test(id)) throw new Error("Invalid Watchlist item.");
	DeviceEventEmitter.emit(movieWatchlistChangedEvent);
	return { id, added: response.status === 201 };
}

export async function removeMovieFromWatchlist(id) {
	if (!watchlistID.test(id)) throw new Error("Invalid Watchlist item.");
	await watchlistRequest({ method: "DELETE" }, "/" + id);
	DeviceEventEmitter.emit(movieWatchlistChangedEvent, { removedID: id });
}
