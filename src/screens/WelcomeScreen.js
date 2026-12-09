import React from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const epilogueIcon = require("../../ios/epilogue/Images.xcassets/AppIcon.appiconset/180.png");
const microBlogIcon = require("../../images/mb.png");

export function WelcomeScreen({ onSignIn, signingIn }) {
	const dark = useColorScheme() === "dark";
	const colors = dark ? {
		background: "#1B1920",
		accent: "#FFB45A",
		title: "#FFF8EC",
		description: "#D8CDC3",
		button: "#FFF4E4",
		buttonText: "#2B2420"
	} : {
		background: "#FFF7EA",
		accent: "#9E4900",
		title: "#292D27",
		description: "#65544A",
		button: "#2B2420",
		buttonText: "#FFF7EA"
	};

	return (
		<SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
			<ScrollView bounces={false} contentContainerStyle={styles.scrollContent}>
				<View style={styles.content}>
					<View style={styles.hero}>
						<Image source={epilogueIcon} style={styles.appIcon} />
						<Text style={[styles.name, { color: colors.accent }]}>Epilogue</Text>
						<Text accessibilityRole="header" style={[styles.title, { color: colors.title }]}>
							{"Track books you’re reading and "}
							<Text style={{ color: colors.accent }}>blog about books you’ve finished.</Text>
						</Text>
						<Text style={[styles.description, { color: colors.description }]}>
							Epilogue is your Micro.blog companion for a life full of good books. And movies too! 🍿
						</Text>
					</View>
					<Pressable
						accessibilityRole="button"
						accessibilityState={{ busy: signingIn, disabled: signingIn }}
						disabled={signingIn}
						onPress={onSignIn}
						style={({ pressed }) => [
							styles.signInButton,
							{ backgroundColor: colors.button },
							pressed && styles.pressed
						]}
					>
						{signingIn ? (
							<ActivityIndicator color={colors.buttonText} style={styles.microBlogIcon} />
						) : (
							<Image source={microBlogIcon} style={styles.microBlogIcon} />
						)}
						<Text style={[styles.signInLabel, { color: colors.buttonText }]}>Sign in with Micro.blog</Text>
					</Pressable>
				</View>
			</ScrollView>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	screen: {
		flex: 1
	},
	scrollContent: {
		flexGrow: 1,
		alignItems: "center"
	},
	content: {
		flexGrow: 1,
		width: "100%",
		maxWidth: 500,
		justifyContent: "space-between",
		paddingHorizontal: 28,
		paddingTop: 48,
		paddingBottom: 24,
		gap: 42
	},
	hero: {
		alignItems: "flex-start"
	},
	appIcon: {
		width: 84,
		height: 84,
		borderRadius: 19,
		marginBottom: 16
	},
	name: {
		fontSize: 18,
		fontWeight: "700",
		marginBottom: 26
	},
	title: {
		fontSize: 34,
		fontWeight: "400",
		letterSpacing: -0.8,
		marginBottom: 22
	},
	description: {
		fontSize: 17,
		lineHeight: 25
	},
	signInButton: {
		alignItems: "center",
		justifyContent: "center",
		flexDirection: "row",
		minHeight: 56,
		gap: 10,
		paddingHorizontal: 20,
		paddingVertical: 14,
		borderRadius: 20
	},
	microBlogIcon: {
		width: 24,
		height: 24
	},
	signInLabel: {
		flexShrink: 1,
		fontSize: 17,
		fontWeight: "700",
		textAlign: "center"
	},
	pressed: {
		opacity: 0.8
	}
});
