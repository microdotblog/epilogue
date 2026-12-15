import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Button, Image, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from "react-native";
import { parseFragment } from "parse5";
import { keys } from "../Constants";
import epilogueStorage from "../Storage";
import { ProfileTimeline } from "../ProfileTimeline";
import { useEpilogueStyle } from "../hooks/useEpilogueStyle";
import { webURL } from "../utils/postPreviewHTML";
import { fetchWithMicroBlogSession } from "../MicroBlogSession";

// Profile bios can contain HTML. Display the text and preserve line breaks.
function bioText(html) {
	if (typeof html !== "string") return "";
	function textForNode(node) {
		if (node.nodeName === "#text") return node.value;
		if (["script", "style", "template"].includes(node.tagName)) return "";
		if (node.tagName === "br") return "\n";
		const text = node.childNodes?.map(textForNode).join("") || "";
		return ["div", "p", "li"].includes(node.tagName) ? `\n${text}\n` : text;
	}
	return textForNode(parseFragment(html)).replace(/\n{3,}/g, "\n\n").trim();
}

export function UserProfileScreen({ navigation, route }) {
	const { username, name, avatar } = route.params;
	const styles = useEpilogueStyle();
	const dark = useColorScheme() === "dark";
	const color = dark ? "#E5E7EB" : "#171717";
	const [profile, setProfile] = useState(undefined);
	const [loadAttempt, setLoadAttempt] = useState(0);
	const [saving, setSaving] = useState(false);
	const followPending = useRef(false);

	useEffect(() => {
		const controller = new AbortController();
		setProfile(undefined);
		async function loadProfile() {
			try {
				const token = await epilogueStorage.get(keys.authToken);
				if (controller.signal.aborted) return;
				const response = await fetchWithMicroBlogSession(`https://micro.blog/posts/${encodeURIComponent(username)}?count=0`, {
					signal: controller.signal,
					headers: token ? { Authorization: `Bearer ${token}` } : {}
				});
				if (!response.ok) throw new Error("Could not load profile");
				const data = await response.json();
				const info = data._microblog;
				if (controller.signal.aborted) return;
				setProfile({
					name: data.author?.name?.trim(),
					avatar: webURL(data.author?.avatar),
					bio: bioText(info?.bio),
					showTimeline: Boolean(token),
					following: info?.is_following,
					canFollow: Boolean(token) && info?.is_you === false && typeof info.is_following === "boolean"
				});
			} catch {
				if (!controller.signal.aborted) setProfile(null);
			}
		}
		loadProfile();
		return () => controller.abort();
	}, [username, loadAttempt]);

	useLayoutEffect(() => {
		const label = profile?.following ? "Unfollow" : "Follow";
		async function toggleFollow() {
			if (saving || followPending.current) return;
			followPending.current = true;
			setSaving(true);
			try {
				const token = await epilogueStorage.get(keys.authToken);
				if (!token) throw new Error("Sign-in required");
				const action = profile.following ? "unfollow" : "follow";
				const response = await fetchWithMicroBlogSession(`https://micro.blog/users/${action}?username=${encodeURIComponent(username)}`, {
					method: "POST",
					headers: { Authorization: `Bearer ${token}` }
				});
				if (!response.ok) throw new Error("Could not update following");
				setProfile(current => ({ ...current, following: !profile.following }));
			} catch {
				if (navigation.isFocused()) Alert.alert(`Couldn’t ${label.toLowerCase()} @${username}`, "Please try again.");
			} finally {
				followPending.current = false;
				setSaving(false);
			}
		}
		navigation.setOptions({
			headerRight: () => profile?.canFollow ? (
				<Pressable onPress={toggleFollow} disabled={saving} hitSlop={8}
					accessibilityRole="button" accessibilityState={{ disabled: saving, busy: saving }}>
					<Text style={[styles.navbarSubmit, saving && layout.saving]}>{label}</Text>
				</Pressable>
			) : null
		});
	}, [navigation, profile, saving, styles, username]);

	return (
		<ScrollView style={styles.container} contentContainerStyle={layout.scrollContent} contentInsetAdjustmentBehavior="automatic">
			<View style={layout.content}>
				<Image style={layout.avatar} source={{ uri: profile?.avatar || webURL(avatar) || "https://micro.blog/images/blank_avatar.png" }} />
				<Text accessibilityRole="header" style={[layout.name, { color }]}>{profile?.name || name || `@${username}`}</Text>
				{profile === undefined && <ActivityIndicator color={color} accessibilityLabel="Loading profile" />}
				{profile === null && (
					<>
						<Text style={[layout.error, { color }]}>Couldn’t load this profile.</Text>
						<Button title="Try Again" onPress={() => setLoadAttempt(attempt => attempt + 1)} />
					</>
				)}
				{profile?.bio ? <Text style={[layout.bio, { color }]}>{profile.bio}</Text> : null}
			</View>
			{profile?.showTimeline && <ProfileTimeline username={username} dark={dark} />}
		</ScrollView>
	);
}

const layout = StyleSheet.create({
	scrollContent: { flexGrow: 1 },
	content: { width: "100%", maxWidth: 560, alignSelf: "center", alignItems: "center", padding: 24, gap: 16 },
	avatar: { width: 88, height: 88, borderRadius: 44 },
	name: { fontSize: 22, fontWeight: "600", textAlign: "center" },
	bio: { fontSize: 16, alignSelf: "stretch" },
	error: { textAlign: "center" },
	saving: { opacity: 0.55 }
});
