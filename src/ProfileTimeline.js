import React, { useEffect, useState } from "react";
import { ActivityIndicator, Button, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { WebView } from "react-native-webview";
import { defaultTreeAdapter, parse, parseFragment, serialize } from "parse5";
import { keys } from "./Constants";
import { fetchWithMicroBlogSession } from "./MicroBlogSession";
import storage from "./Storage";

const baseURL = "https://micro.blog/";
const interactiveElements = new Set(["script", "iframe", "object", "embed", "form", "button", "input", "meta", "base"]);
const linkAttributes = new Set(["href", "target", "role", "tabindex"]);

function readOnlyTimeline(html, background) {
	const document = parse(html);
	const root = document.childNodes.find(node => node.tagName === "html");
	const head = root.childNodes.find(node => node.tagName === "head");
	const body = root.childNodes.find(node => node.tagName === "body");
	const timeline = body.childNodes.find(node => node.attrs?.some(attr =>
		attr.name === "class" && attr.value.split(/\s+/).includes("container")
	));
	if (!timeline) throw new Error("Missing hybrid timeline");
	body.childNodes = [timeline];
	head.childNodes = head.childNodes.filter(node =>
		node.tagName === "link" && node.attrs.some(attr => attr.name === "rel" && attr.value === "stylesheet")
	);

	function disableActions(node) {
		if (node.attrs) {
			const isLink = node.tagName === "a" || node.tagName === "area";
			node.attrs = node.attrs.filter(attr => !attr.name.startsWith("on") && !(isLink && linkAttributes.has(attr.name)));
		}
		if (node.childNodes) {
			node.childNodes = node.childNodes.filter(child => !interactiveElements.has(child.tagName));
			node.childNodes.forEach(disableActions);
		}
	}
	disableActions(timeline);
	// Only this local script runs. It keeps the native scroll view sized to the posts.
	const decoration = parseFragment(`
		<meta charset="utf-8">
		<meta name="viewport" content="width=device-width, initial-scale=1">
		<meta name="referrer" content="no-referrer">
		<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-timeline-size'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'">
		<style>
			html, body { background-color: ${background}; margin: 0; overflow: hidden; }
			body > .container { display: flow-root; }
			html body a { color: inherit !important; text-decoration: none !important; }
			.post_actions, .post_conversation, .post_star { display: none !important; }
		</style>
		<script nonce="timeline-size">
			window.addEventListener("load", () => {
				const timeline = document.querySelector("body > .container");
				const measure = () => window.ReactNativeWebView?.postMessage(
					String(Math.ceil(timeline.getBoundingClientRect().height))
				);
				measure();
				if (window.ResizeObserver) new ResizeObserver(measure).observe(timeline);
			}, { once: true });
		</script>
	`);
	for (const node of [...decoration.childNodes]) defaultTreeAdapter.appendChild(head, node);
	return serialize(document);
}

export function ProfileTimeline({ username, dark }) {
	const { fontScale } = useWindowDimensions();
	const backgroundColor = dark ? "#212936" : "#FFFFFF";
	const color = dark ? "#E5E7EB" : "#171717";
	// Use the explicit posts route so usernames such as "timeline" don't collide with other hybrid views.
	const url = `${baseURL}hybrid/posts/${encodeURIComponent(username)}?theme=${dark ? "dark" : "light"}&fontsize=${Math.round(17 * fontScale)}&count=10`;
	const [source, setSource] = useState(undefined);
	const [height, setHeight] = useState(null);
	const [loadAttempt, setLoadAttempt] = useState(0);

	useEffect(() => {
		const controller = new AbortController();
		setSource(undefined);
		setHeight(null);
		async function loadTimeline() {
			try {
				const token = await storage.get(keys.authToken);
				if (controller.signal.aborted) return;
				if (!token) throw new Error("Sign-in required");
				const response = await fetchWithMicroBlogSession(url, {
					credentials: "omit",
					headers: { Authorization: `Bearer ${token}` },
					signal: controller.signal
				});
				if (!response.ok) throw new Error("Could not load recent posts");
				const html = await response.text();
				if (!controller.signal.aborted) setSource({ html: readOnlyTimeline(html, backgroundColor), baseUrl: baseURL });
			} catch {
				if (!controller.signal.aborted) setSource(null);
			}
		}
		loadTimeline();
		return () => controller.abort();
	}, [url, backgroundColor, loadAttempt]);

	function onTimelineSize(event) {
		const measuredHeight = Number(event.nativeEvent.data);
		if (Number.isFinite(measuredHeight) && measuredHeight >= 0) setHeight(Math.max(1, measuredHeight));
	}

	const loadingIndicator = <ActivityIndicator style={styles.status} color={color} accessibilityLabel="Loading recent posts" />;

	return (
		<View style={[styles.timeline, { backgroundColor, borderTopColor: dark ? "#394150" : "#DEDEDE" }]}>
			{source ? (
				<View>
					<WebView
						accessibilityLabel="Recent posts"
						source={source}
						containerStyle={{ flex: 0, height: height ?? 72 }}
						style={{ backgroundColor }}
						originWhitelist={["*"]}
						onShouldStartLoadWithRequest={({ url: target }) => target === baseURL || target === "about:blank"}
						onError={() => setSource(null)}
						onMessage={onTimelineSize}
						scrollEnabled={false}
						automaticallyAdjustContentInsets={false}
						allowFileAccess={false}
						domStorageEnabled={false}
						thirdPartyCookiesEnabled={false}
						allowsLinkPreview={false}
						setSupportMultipleWindows={false}
						dataDetectorTypes={Platform.OS === "ios" ? "none" : undefined}
						textZoom={100}
					/>
					{height === null && (
						<View style={[StyleSheet.absoluteFill, { backgroundColor }]}>{loadingIndicator}</View>
					)}
				</View>
			) : source === null ? (
				<View style={styles.status}>
					<Text style={{ color }}>Couldn’t load recent posts.</Text>
					<Button title="Try Again" onPress={() => setLoadAttempt(attempt => attempt + 1)} />
				</View>
			) : loadingIndicator}
		</View>
	);
}

const styles = StyleSheet.create({
	timeline: { flexGrow: 1, width: "100%", maxWidth: 640, alignSelf: "center", borderTopWidth: StyleSheet.hairlineWidth },
	status: { alignItems: "center", padding: 24 }
});
