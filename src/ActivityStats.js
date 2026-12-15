import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";

import { keys } from "./Constants";
import epilogueStorage from "./Storage";
import { fetchWithMicroBlogSession } from "./MicroBlogSession";

const installIDKey = "activity_stats_install_id";
const reportInterval = 6 * 60 * 60 * 1000;
let isReporting = false;

export async function reportActivity(token, username) {
	if (!token || !["ios", "android"].includes(Platform.OS) || isReporting) {
		return;
	}

	isReporting = true;
	try {
		username ||= await epilogueStorage.get(keys.currentUsername);
		if (!username || (AppState.currentState ?? "active") !== "active") {
			return;
		}

		const lastSentKey = `activity_stats_last_sent:${username}`;
		const lastSent = Number(await AsyncStorage.getItem(lastSentKey));
		if (lastSent > 0 && Date.now() - lastSent < reportInterval) {
			return;
		}

		let installID = await AsyncStorage.getItem(installIDKey);
		if (!installID) {
			installID = require("expo-modules-core").uuid.v4();
			await AsyncStorage.setItem(installIDKey, installID);
		}

		if ((AppState.currentState ?? "active") !== "active") {
			return;
		}

		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 5000);
		try {
			const response = await fetchWithMicroBlogSession("https://micro.blog/account/stats", {
				method: "POST",
				headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
				signal: controller.signal,
				body: JSON.stringify({
					app_name: "Epilogue",
					platform: Platform.OS,
					app_version: Application.nativeApplicationVersion || "",
					app_build: Application.nativeBuildVersion || "",
					os_version: String(Platform.OS === "android" ? Platform.constants.Release : Platform.Version),
					install_id: installID
				})
			});
			if (response.ok) {
				await AsyncStorage.setItem(lastSentKey, String(Date.now()));
			}
		}
		finally {
			clearTimeout(timeout);
		}
	}
	catch {
		// Retry on a later foreground event after a failed report.
	}
	finally {
		isReporting = false;
	}
}
