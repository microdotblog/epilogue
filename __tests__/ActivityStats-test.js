import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { reportActivity } from "../src/ActivityStats";
import { keys } from "../src/Constants";

jest.mock("expo-modules-core", () => ({ uuid: { v4: jest.fn(() => "install-456") } }));

const initialAppState = AppState.currentState;
let originalFetch;

beforeEach(async () => {
	originalFetch = global.fetch;
	global.fetch = jest.fn().mockResolvedValue({ ok: true });
	AppState.currentState = "active";
	jest.replaceProperty(Platform, "OS", "ios");
	await AsyncStorage.clear();
});

afterEach(() => {
	AppState.currentState = initialAppState;
	global.fetch = originalFetch;
	jest.restoreAllMocks();
});

test("reports native app versions using the Micro.blog session and throttles repeat activity", async () => {
	await AsyncStorage.setItem(keys.currentUsername, "reader");
	await Promise.all([reportActivity("microblog-token"), reportActivity("microblog-token")]);
	await reportActivity("microblog-token");
	expect(global.fetch).toHaveBeenCalledTimes(1);

	const [url, options] = global.fetch.mock.calls[0];
	expect(url).toBe("https://micro.blog/account/stats");
	expect(options.method).toBe("POST");
	expect(options.headers.Authorization).toBe("Bearer microblog-token");
	expect(JSON.parse(options.body)).toEqual({
		app_name: "Epilogue",
		platform: "ios",
		app_version: "2.4",
		app_build: "131",
		os_version: String(Platform.Version),
		install_id: "install-456"
	});
});

test("skips background activity and retries an unsuccessful report", async () => {
	global.fetch.mockResolvedValueOnce({ ok: false });
	AppState.currentState = "background";
	await reportActivity("microblog-token", "reader");
	expect(global.fetch).not.toHaveBeenCalled();

	AppState.currentState = "active";
	await reportActivity("microblog-token", "reader");
	await reportActivity("microblog-token", "reader");
	await reportActivity("microblog-token", "reader");
	expect(global.fetch).toHaveBeenCalledTimes(2);
	expect(global.fetch.mock.calls[0][1].body).toEqual(global.fetch.mock.calls[1][1].body);
});
