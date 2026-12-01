import React from "react";
import { Alert, Image, ScrollView, Text } from "react-native";
import renderer from "react-test-renderer";
import { WebView } from "react-native-webview";
import { UserProfileScreen } from "../src/screens/UserProfileScreen";
import epilogueStorage from "../src/Storage";
import { keys } from "../src/Constants";

const originalFetch = global.fetch;
const username = "reader@example.social";
const avatar = "https://example.com/avatar.jpg";
const hybridHTML = `<!DOCTYPE html><html class="hybrid"><head>
	<link rel="stylesheet" href="/css/hybrid.css">
	<script src="/js/hybrid.js"></script>
</head><body><div class="container"><div class="post">
	<p>Read <a href="https://example.com/book" target="_blank"><em>A Book</em></a>.</p>
	<script src="https://example.com/actions.js"></script>
	<img src="https://example.com/cover.jpg" onload="openPost()"><iframe src="https://example.com/embed"></iframe>
	<a class="post_conversation" href="microblog://open/42">Conversation</a>
</div></div></body></html>`;
let screen;

beforeEach(async () => {
	await epilogueStorage.set(keys.authToken, "test-token");
});

afterEach(async () => {
	await renderer.act(async () => screen?.unmount());
	await epilogueStorage.remove(keys.authToken);
	global.fetch = originalFetch;
	jest.restoreAllMocks();
});

async function openProfile(info) {
	global.fetch = jest.fn().mockResolvedValueOnce({ ok: true, json: async () => ({
		author: { name: "A Reader", avatar },
		_microblog: { bio: "<p>Books &amp; movies.<br>And coffee.</p>", is_you: false, is_following: false, ...info }
	}) }).mockResolvedValueOnce({ ok: true, text: async () => hybridHTML });
	const navigation = { setOptions: jest.fn(), isFocused: () => true };
	await renderer.act(async () => {
		screen = renderer.create(<UserProfileScreen navigation={navigation} route={{ params: { username, name: "Preview name" } }} />);
	});
	return () => navigation.setOptions.mock.lastCall[0].headerRight();
}

it("loads the author's profile and follows or unfollows using the account token", async () => {
	const button = await openProfile();
	expect(global.fetch).toHaveBeenCalledWith("https://micro.blog/posts/reader%40example.social?count=0", expect.objectContaining({
		headers: { Authorization: "Bearer test-token" }
	}));
	expect(screen.root.findByType(Image).props.source.uri).toBe(avatar);
	expect(screen.root.findAllByType(Text).map(text => text.props.children)).toEqual(["A Reader", "Books & movies.\nAnd coffee."]);
	expect(button().props.children.props.children).toBe("Follow");

	global.fetch.mockResolvedValue({ ok: true });
	await renderer.act(async () => button().props.onPress());
	expect(global.fetch).toHaveBeenLastCalledWith("https://micro.blog/users/follow?username=reader%40example.social", {
		method: "POST", headers: { Authorization: "Bearer test-token" }
	});
	expect(button().props.children.props.children).toBe("Unfollow");

	await renderer.act(async () => button().props.onPress());
	expect(global.fetch).toHaveBeenLastCalledWith("https://micro.blog/users/unfollow?username=reader%40example.social", {
		method: "POST", headers: { Authorization: "Bearer test-token" }
	});
	expect(button().props.children.props.children).toBe("Follow");
});

it("leaves following unchanged after a failed request", async () => {
	const button = await openProfile({ is_following: true });
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	global.fetch.mockResolvedValue({ ok: false });
	await renderer.act(async () => button().props.onPress());
	expect(button().props.children.props.children).toBe("Unfollow");
	expect(button().props.disabled).toBe(false);
	expect(alert).toHaveBeenCalled();
});

it("hides follow controls on the signed-in user's profile", async () => {
	const button = await openProfile({ is_you: true });
	expect(button()).toBeNull();
});

it("shows authenticated Hybrid posts with plain, inactive links", async () => {
	await openProfile();
	expect(global.fetch).toHaveBeenLastCalledWith(
		expect.stringMatching(/^https:\/\/micro\.blog\/hybrid\/posts\/reader%40example\.social\?theme=(light|dark)&fontsize=\d+&count=10$/),
		expect.objectContaining({ headers: { Authorization: "Bearer test-token" } })
	);
	const { source, onShouldStartLoadWithRequest } = screen.root.findByType(WebView).props;
	expect(source.baseUrl).toBe("https://micro.blog/");
	expect(source.html).toContain('href="/css/hybrid.css"');
	expect(source.html).toContain('src="https://example.com/cover.jpg"');
	expect(source.html).toContain("Read <a><em>A Book</em></a>.");
	expect(source.html).toContain("color: inherit !important; text-decoration: none !important;");
	expect(source.html).not.toMatch(/hybrid\.js|actions\.js|onload=|<iframe|href="https:\/\/example\.com\/book|microblog:\/\/open/);
	expect(source.html.match(/<script\b/g)).toHaveLength(1);
	expect(source.html).toContain("script-src 'nonce-timeline-size'");
	expect(onShouldStartLoadWithRequest({ url: source.baseUrl })).toBe(true);
	expect(onShouldStartLoadWithRequest({ url: "https://example.com/book" })).toBe(false);
	expect(onShouldStartLoadWithRequest({ url: "microblog://open/42" })).toBe(false);
});

it("sizes the timeline inside the same scroll view as the profile header", async () => {
	await openProfile();
	const page = screen.root.findByType(ScrollView);
	expect(page.findByType(Image).props.source.uri).toBe(avatar);
	const timeline = page.findByType(WebView);
	expect(timeline.props.scrollEnabled).toBe(false);
	expect(page.findAllByProps({ accessibilityLabel: "Loading recent posts" }).length).toBeGreaterThan(0);

	await renderer.act(async () => timeline.props.onMessage({ nativeEvent: { data: "845" } }));
	expect(timeline.props.containerStyle.height).toBe(845);
	expect(page.findAllByProps({ accessibilityLabel: "Loading recent posts" })).toHaveLength(0);

	await renderer.act(async () => timeline.props.onMessage({ nativeEvent: { data: "1030" } }));
	expect(timeline.props.containerStyle.height).toBe(1030);
});
