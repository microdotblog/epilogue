import { clearBookCaches } from "./BookshelfCache";
import { keys } from "./Constants";
import { clearProfilePostsCaches } from "./ProfilePostsCache";
import storage from "./Storage";

export function clearAccountSettings() {
	const accountKeys = [
		keys.authToken, keys.currentUsername, keys.currentBlogID,
		keys.currentBlogName, keys.blogCount, keys.currentBookshelf,
		keys.currentSearch, keys.currentTitle, keys.currentText, keys.currentTextExtra,
		keys.currentPostURL, keys.allBookshelves, keys.meURL, keys.authState,
		keys.authURL, keys.tokenURL, keys.micropubURL, keys.micropubToken,
		keys.lastMicropubToken, keys.appleUserID, keys.appleIdentityToken, keys.notesKey
	];
	return Promise.all([
		clearBookCaches(),
		clearProfilePostsCaches(),
		...accountKeys.map(key => storage.remove(key))
	]);
}
