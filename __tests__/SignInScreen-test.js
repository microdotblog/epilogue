import React from "react";
import { Alert, Linking, Platform, Text, TextInput } from "react-native";
import renderer from "react-test-renderer";
import { InAppBrowser } from "react-native-inappbrowser-reborn";
import { keys } from "../src/Constants";
import { SignInScreen } from "../src/screens/SignInScreen";
import { WelcomeScreen } from "../src/screens/WelcomeScreen";
import epilogueStorage from "../src/Storage";

const originalFetch = global.fetch;
const callback = "epilogue://auth/callback";
let screen;
let navigation;
let handleLink;

beforeEach(() => {
	navigation = { goBack: jest.fn() };
	global.fetch = jest.fn();
	InAppBrowser.openAuth.mockReset();
	InAppBrowser.closeAuth.mockClear();
	jest.spyOn(Linking, "getInitialURL").mockResolvedValue(null);
	jest.spyOn(Linking, "addEventListener").mockImplementation((event, listener) => {
		handleLink = listener;
		return { remove: jest.fn() };
	});
	jest.spyOn(Alert, "alert").mockImplementation(() => {});
});

afterEach(async () => {
	await renderer.act(async () => screen?.unmount());
	screen = undefined;
	await Promise.all([
		epilogueStorage.remove(keys.authToken),
		epilogueStorage.remove(keys.currentUsername),
		epilogueStorage.remove(keys.pendingMicroBlogSignIn)
	]);
	global.fetch = originalFetch;
	jest.restoreAllMocks();
});

async function renderSignIn() {
	await renderer.act(async () => { screen = renderer.create(<SignInScreen navigation={navigation} />); });
}

function tapSignIn() {
	return renderer.act(async () => screen.root.findByType(WelcomeScreen).props.onSignIn());
}

function mockSuccessfulResponse() {
	global.fetch
		.mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "new-token" }) })
		.mockResolvedValueOnce({ ok: true, json: async () => ({ token: "verified-token", username: "reader" }) });
}

it.each(["ios", "android"])("opens Micro.blog in the in-app browser from the welcome button on %s", async platform => {
	jest.replaceProperty(Platform, "OS", platform);
	InAppBrowser.openAuth.mockResolvedValue({ type: "cancel" });
	await renderSignIn();

	const welcome = screen.root.findByType(WelcomeScreen);
	const button = welcome.find(node => node.props.accessibilityRole === "button" && typeof node.props.style === "function");
	expect(button.findByType(Text).props.children).toBe("Sign in with Micro.blog");
	await renderer.act(async () => button.props.onPress());

	const [url, redirect] = InAppBrowser.openAuth.mock.lastCall;
	expect(redirect).toBe(callback);
	const auth = new URL(url);
	expect(auth.origin + auth.pathname).toBe("https://micro.blog/indieauth/auth");
	const { state, verifier } = await epilogueStorage.get(keys.pendingMicroBlogSignIn);
	expect(Object.fromEntries(auth.searchParams)).toMatchObject({
		client_id: "https://epilogue.micro.blog/client.json",
		redirect_uri: callback,
		response_type: "code",
		state,
		code_challenge: require("node:crypto").createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
		app: "1"
	});
	expect(screen.root.findAllByType(TextInput)).toHaveLength(0);
	expect(welcome.props.signingIn).toBe(false);
	expect(global.fetch).not.toHaveBeenCalled();
	expect(navigation.goBack).not.toHaveBeenCalled();
	expect(Alert.alert).not.toHaveBeenCalled();
});

it("exchanges and verifies a browser callback once when it also arrives through Linking", async () => {
	mockSuccessfulResponse();
	InAppBrowser.openAuth.mockImplementation(async url => {
		const state = new URL(url).searchParams.get("state");
		const result = callback + "?code=new-code&state=" + state;
		void handleLink({ url: result });
		return { type: "success", url: result };
	});
	await renderSignIn();
	await tapSignIn();

	expect(global.fetch).toHaveBeenCalledTimes(2);
	const [[exchangeURL, exchange], [verifyURL, verify]] = global.fetch.mock.calls;
	expect(exchangeURL).toBe("https://micro.blog/indieauth/token");
	expect(exchange.method).toBe("POST");
	expect(Object.fromEntries(new URLSearchParams(exchange.body))).toMatchObject({
		code: "new-code",
		grant_type: "authorization_code",
		redirect_uri: callback,
		code_verifier: expect.stringMatching(/^[0-9a-f]{64}$/)
	});
	expect(verifyURL).toBe("https://micro.blog/account/verify");
	expect(verify.body.get("token")).toBe("new-token");
	expect(await epilogueStorage.get(keys.authToken)).toBe("verified-token");
	expect(await epilogueStorage.get(keys.currentUsername)).toBe("reader");
	expect(await epilogueStorage.get(keys.pendingMicroBlogSignIn)).toBeNull();
	expect(navigation.goBack).toHaveBeenCalledTimes(1);
	expect(Alert.alert).not.toHaveBeenCalled();
});

it("resumes the pending attempt when the email link opens Epilogue after a cold start", async () => {
	mockSuccessfulResponse();
	await epilogueStorage.set(keys.pendingMicroBlogSignIn, {
		state: "pending", verifier: "test-verifier", expiresAt: Date.now() + 60_000
	});
	Linking.getInitialURL.mockResolvedValue(callback + "?code=new-code&state=pending");
	await renderSignIn();

	expect(InAppBrowser.openAuth).not.toHaveBeenCalled();
	expect(navigation.goBack).toHaveBeenCalledTimes(1);
	expect(await epilogueStorage.get(keys.authToken)).toBe("verified-token");
});

it.each([
	"epilogue://other/callback?code=new-code&state=pending",
	callback + "?code=new-code&state=mismatch",
	callback + "?code=new-code&state=pending&iss=https://example.org"
])("ignores an unrelated or invalid callback %s", async url => {
	await epilogueStorage.set(keys.pendingMicroBlogSignIn, {
		state: "pending", verifier: "test-verifier", expiresAt: Date.now() + 60_000
	});
	await renderSignIn();
	await renderer.act(async () => handleLink({ url }));

	expect(global.fetch).not.toHaveBeenCalled();
	expect(navigation.goBack).not.toHaveBeenCalled();
	expect(await epilogueStorage.get(keys.authToken)).toBeNull();
});

it("keeps the welcome screen available when Micro.blog rejects the code", async () => {
	InAppBrowser.openAuth.mockImplementation(async url => ({
		type: "success",
		url: callback + "?code=old-code&state=" + new URL(url).searchParams.get("state")
	}));
	global.fetch.mockResolvedValue({ ok: false, json: async () => ({ error_description: "Expired authorization code." }) });
	await renderSignIn();
	await tapSignIn();

	expect(Alert.alert).toHaveBeenCalledWith("Error signing in", "Expired authorization code.");
	expect(screen.root.findByType(WelcomeScreen).props.signingIn).toBe(false);
	expect(await epilogueStorage.get(keys.authToken)).toBeNull();
	expect(navigation.goBack).not.toHaveBeenCalled();
});
