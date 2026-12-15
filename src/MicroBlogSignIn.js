import * as Crypto from "expo-crypto";
import { keys } from "./Constants";
import storage from "./Storage";

const issuer = "https://micro.blog";
const clientID = "https://epilogue.micro.blog/client.json";
export const microBlogSignInRedirect = "epilogue://auth/callback";

async function randomHex(byteCount) {
	const bytes = await Crypto.getRandomBytesAsync(byteCount);
	return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function prepareMicroBlogSignIn() {
	const [state, verifier] = await Promise.all([randomHex(16), randomHex(32)]);
	const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
		encoding: Crypto.CryptoEncoding.BASE64
	});
	const challenge = digest.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	const params = new URLSearchParams({
		client_id: clientID,
		redirect_uri: microBlogSignInRedirect,
		response_type: "code",
		scope: "read write follow",
		state,
		code_challenge: challenge,
		code_challenge_method: "S256",
		app: "1"
	});
	return {
		url: issuer + "/indieauth/auth?" + params.toString(),
		attempt: { state, verifier, expiresAt: Date.now() + 20 * 60 * 1000 }
	};
}

export function microBlogSignInCallback(url) {
	const prefix = microBlogSignInRedirect + "?";
	if (!url?.startsWith(prefix)) return null;
	const params = new URLSearchParams(url.slice(prefix.length));
	const responseIssuer = params.get("iss");
	if (responseIssuer && responseIssuer !== issuer && responseIssuer !== issuer + "/") return null;
	return { state: params.get("state"), code: params.get("code"), error: params.get("error") };
}

const invalidTokenMessage = "App token was not valid.";
export class InvalidMicroBlogTokenError extends Error {
	constructor() {
		super(invalidTokenMessage);
	}
}

export async function verifyMicroBlogToken(token, signal) {
	const form = new FormData();
	form.append("token", token);
	await storage.set(keys.lastMicroBlogTokenVerification, Date.now());
	const response = await fetch(issuer + "/account/verify", { method: "POST", body: form, signal });
	if (response.status === 401) throw new InvalidMicroBlogTokenError();
	const account = await response.json();
	if (response.ok && account?.error === invalidTokenMessage) throw new InvalidMicroBlogTokenError();
	if (!response.ok || account?.error || typeof account?.token !== "string" || !account.token ||
		typeof account.username !== "string" || !account.username) {
		throw new Error(account?.error || "Micro.blog could not verify your account.");
	}
	return account;
}

export async function exchangeMicroBlogSignInCode(code, verifier) {
	const body = new URLSearchParams({
		client_id: clientID,
		redirect_uri: microBlogSignInRedirect,
		grant_type: "authorization_code",
		code,
		code_verifier: verifier
	});
	const response = await fetch(issuer + "/indieauth/token", {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
		body: body.toString()
	});
	const payload = await response.json();
	if (!response.ok || !payload.access_token) {
		throw new Error(payload.error_description || "Micro.blog could not finish signing you in.");
	}
	return payload.access_token;
}
