import { DeviceEventEmitter } from "react-native";
import { keys } from "./Constants";
import { InvalidMicroBlogTokenError, verifyMicroBlogToken } from "./MicroBlogSignIn";
import { refreshProfileAvatar } from "./ProfileHeaderButton";
import storage from "./Storage";

const microBlogPrefix = "https://micro.blog/";
const verificationInterval = 5 * 60 * 1000;
const verificationTimeout = 10 * 1000;
const pendingRejections = new Map();
let pendingVerification;
let lastRotation;
export const microBlogTokenRejectedEvent = "epilogueMicroBlogTokenRejected";

async function clearRejectedToken(token) {
	// An in-flight request may belong to a session that has already ended.
	if (await storage.get(keys.authToken) !== token) return;
	await storage.remove(keys.authToken);
	DeviceEventEmitter.emit(microBlogTokenRejectedEvent);
}

function rejectToken(token) {
	let rejection = pendingRejections.get(token);
	if (!rejection) {
		rejection = clearRejectedToken(token).finally(() => pendingRejections.delete(token));
		pendingRejections.set(token, rejection);
	}
	return rejection;
}

export async function fetchWithMicroBlogSession(url, options) {
	let token = options?.headers?.Authorization?.match(/^Bearer (.+)$/i)?.[1];
	const isMicroBlog = url.startsWith(microBlogPrefix);
	const rotation = lastRotation;
	// An open screen may still hold the previous token after a successful rotation.
	if (isMicroBlog && rotation && token === rotation.previous && await storage.get(keys.authToken) === rotation.current) {
		token = rotation.current;
		options = { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } };
	}
	const response = await fetch(url, options);
	if (response.status === 401 && token && isMicroBlog && (!response.url || response.url.startsWith(microBlogPrefix))) {
		if (pendingVerification?.token === token) await pendingVerification.promise;
		await rejectToken(token);
	}
	return response;
}

async function verifyStoredToken(attempt) {
	const [token, lastCheck, username] = await Promise.all([
		storage.get(keys.authToken), storage.get(keys.lastMicroBlogTokenVerification), storage.get(keys.currentUsername)
	]);
	const elapsed = Date.now() - lastCheck;
	if (!token || (lastCheck != null && elapsed >= 0 && elapsed < verificationInterval)) return;

	attempt.token = token;
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), verificationTimeout);
	try {
		const account = await verifyMicroBlogToken(token, controller.signal);
		if (await storage.get(keys.authToken) !== token) return;

		const tokenChanged = account.token !== token;
		const usernameChanged = account.username !== username;
		await Promise.all([
			tokenChanged && storage.set(keys.authToken, account.token),
			usernameChanged && storage.set(keys.currentUsername, account.username)
		]);
		if (tokenChanged) {
			lastRotation = { previous: token, current: account.token };
		}
		if (usernameChanged) refreshProfileAvatar();
	} catch (error) {
		if (error instanceof InvalidMicroBlogTokenError) await rejectToken(token);
	} finally {
		clearTimeout(timeout);
	}
}

export function refreshMicroBlogSession() {
	if (!pendingVerification) {
		const attempt = {};
		attempt.promise = verifyStoredToken(attempt).finally(() => { pendingVerification = undefined; });
		pendingVerification = attempt;
	}
	return pendingVerification.promise;
}
