import AsyncStorage from "@react-native-async-storage/async-storage";
import { DeviceEventEmitter } from "react-native";
import { keys } from "../src/Constants";
import { fetchWithMicroBlogSession, microBlogTokenRejectedEvent, refreshMicroBlogSession } from "../src/MicroBlogSession";

const originalFetch = global.fetch;
const bookshelvesURL = "https://micro.blog/books/bookshelves";
const verifyURL = "https://micro.blog/account/verify";
const options = { headers: { Authorization: "Bearer old-token" } };
const unauthorized = { status: 401, ok: false };
let rejected;
let subscription;

beforeEach(async () => {
	await AsyncStorage.clear();
	await AsyncStorage.setItem(keys.authToken, "old-token");
	await AsyncStorage.setItem(keys.currentUsername, "reader");
	global.fetch = jest.fn().mockResolvedValue(unauthorized);
	rejected = jest.fn();
	subscription = DeviceEventEmitter.addListener(microBlogTokenRejectedEvent, rejected);
});

afterEach(() => {
	subscription.remove();
	global.fetch = originalFetch;
	jest.restoreAllMocks();
});

it("clears the token once when concurrent Micro.blog requests get a 401", async () => {
	const tokenWhenNotified = jest.fn();
	rejected.mockImplementation(async () => tokenWhenNotified(await AsyncStorage.getItem(keys.authToken)));
	await Promise.all([
		fetchWithMicroBlogSession(bookshelvesURL, options),
		fetchWithMicroBlogSession("https://micro.blog/movies/watchlist", options)
	]);
	expect(rejected).toHaveBeenCalledTimes(1);
	expect(tokenWhenNotified).toHaveBeenCalledWith(null);
});

it("keeps a replacement token when a stale request gets a 401", async () => {
	let finishRequest;
	global.fetch.mockImplementationOnce(() => new Promise(resolve => { finishRequest = resolve; }));
	const request = fetchWithMicroBlogSession(bookshelvesURL, options);
	await AsyncStorage.setItem(keys.authToken, "new-token");
	finishRequest(unauthorized);
	await request;
	expect(await AsyncStorage.getItem(keys.authToken)).toBe("new-token");
	expect(rejected).not.toHaveBeenCalled();
});

it.each([
	["an external endpoint", "https://example.com/micropub", options, unauthorized],
	["a redirect to another host", bookshelvesURL, options, { ...unauthorized, url: "https://example.com/" }],
	["a different bearer token", bookshelvesURL, { headers: { Authorization: "Bearer other-token" } }, unauthorized],
	["an unauthenticated request", bookshelvesURL, {}, unauthorized],
	["a permissions error", bookshelvesURL, options, { status: 403, ok: false }],
	["a server error", bookshelvesURL, options, { status: 500, ok: false }]
])("keeps the sign-in after a failure from %s", async (_description, url, requestOptions, response) => {
	global.fetch.mockResolvedValueOnce(response);
	await expect(fetchWithMicroBlogSession(url, requestOptions)).resolves.toBe(response);
	expect(await AsyncStorage.getItem(keys.authToken)).toBe("old-token");
	expect(rejected).not.toHaveBeenCalled();
});

const verified = token => ({ ok: true, json: async () => ({ token, username: "reader" }) });

it("coalesces foreground checks and waits five minutes before verifying the refreshed token", async () => {
	const clock = jest.spyOn(Date, "now").mockReturnValue(1000000);
	global.fetch.mockResolvedValueOnce(verified("rotated-token"));
	await Promise.all([refreshMicroBlogSession(), refreshMicroBlogSession()]);
	expect(global.fetch).toHaveBeenCalledTimes(1);
	const [url, request] = global.fetch.mock.lastCall;
	expect(url).toBe(verifyURL);
	expect(request.method).toBe("POST");
	expect(request.body.get("token")).toBe("old-token");
	expect(await AsyncStorage.getItem(keys.authToken)).toBe("rotated-token");

	clock.mockReturnValue(1299999);
	await refreshMicroBlogSession();
	expect(global.fetch).toHaveBeenCalledTimes(1);

	clock.mockReturnValue(1300000);
	global.fetch.mockResolvedValueOnce(verified("rotated-token"));
	await refreshMicroBlogSession();
	expect(global.fetch).toHaveBeenCalledTimes(2);
	expect(global.fetch.mock.lastCall[1].body.get("token")).toBe("rotated-token");
});

it("waits for an in-flight rotation before handling an API 401 for the old token", async () => {
	let finishVerification;
	let verificationStarted;
	const started = new Promise(resolve => { verificationStarted = resolve; });
	global.fetch.mockImplementationOnce(() => new Promise(resolve => {
		finishVerification = resolve;
		verificationStarted();
	}));
	const refresh = refreshMicroBlogSession();
	await started;
	const request = fetchWithMicroBlogSession(bookshelvesURL, options);
	await new Promise(resolve => setImmediate(resolve));
	expect(await AsyncStorage.getItem(keys.authToken)).toBe("old-token");
	finishVerification(verified("fresh-token"));
	await Promise.all([refresh, request]);
	expect(await AsyncStorage.getItem(keys.authToken)).toBe("fresh-token");
	expect(rejected).not.toHaveBeenCalled();

	global.fetch.mockResolvedValueOnce({ ok: true, status: 200 });
	await fetchWithMicroBlogSession(bookshelvesURL, options);
	expect(global.fetch).toHaveBeenLastCalledWith(bookshelvesURL, { headers: { Authorization: "Bearer fresh-token" } });
});

it("keeps a replacement login when its predecessor's verification returns late", async () => {
	let finishVerification;
	let verificationStarted;
	const started = new Promise(resolve => { verificationStarted = resolve; });
	global.fetch.mockImplementationOnce(() => new Promise(resolve => {
		finishVerification = resolve;
		verificationStarted();
	}));
	const refresh = refreshMicroBlogSession();
	await started;
	await AsyncStorage.setItem(keys.authToken, "signed-in-again");
	finishVerification(verified("stale-rotation"));
	await refresh;
	expect(await AsyncStorage.getItem(keys.authToken)).toBe("signed-in-again");
});

it.each([
	unauthorized,
	{ ok: true, status: 200, json: async () => ({ error: "App token was not valid." }) }
])("requires sign-in when the verification endpoint rejects the stored token (%j)", async response => {
	global.fetch.mockResolvedValueOnce(response);
	await refreshMicroBlogSession();
	expect(await AsyncStorage.getItem(keys.authToken)).toBeNull();
	expect(rejected).toHaveBeenCalledTimes(1);
});

it("keeps the token and throttles further checks when verification is offline", async () => {
	global.fetch.mockRejectedValueOnce(new Error("offline"));
	await refreshMicroBlogSession();
	await refreshMicroBlogSession();
	expect(global.fetch).toHaveBeenCalledTimes(1);
	expect(await AsyncStorage.getItem(keys.authToken)).toBe("old-token");
	expect(rejected).not.toHaveBeenCalled();
});
