import { keys } from "./Constants";
import epilogueStorage from "./Storage";

export async function startMoviePost(navigation, movie) {
	let text = movie?.postText;
	if (!text?.trim() && movie?.title) {
		const url = movie.tmdbURL || movie.letterboxdURL;
		const title = url ? `[${movie.title}](${url})` : movie.title;
		text = `Watched: ${title} 🍿`;
	}

	await Promise.all([
		epilogueStorage.set(keys.currentTitle, ""),
		epilogueStorage.set(keys.currentText, text || ""),
		epilogueStorage.set(keys.currentTextExtra, ""),
		epilogueStorage.remove(keys.currentPostURL)
	]);
	navigation.navigate("Post", { books: [] });
}
