import React from "react";
import renderer from "react-test-renderer";
import { ActivityIndicator, Alert, InputAccessoryView, Platform, Text } from "react-native";
import { PostScreen } from "../src/screens/PostScreen";
import HighlightingText from "../src/components/text/highlighting_text";
import epilogueStorage from "../src/Storage";
import { keys } from "../src/Constants";

jest.mock("@react-navigation/elements", () => ({ useHeaderHeight: () => 60 }));
jest.mock("../src/Storage", () => ({ get: jest.fn(), set: jest.fn() }));

const originalOS = Platform.OS;
const originalFetch = global.fetch;
let values;
beforeEach(() => {
  Platform.OS = "ios";
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
  values = {
    [keys.currentText]: "existing **draft**",
    [keys.currentTitle]: "",
    [keys.currentBlogName]: "example.com",
    [keys.currentBlogID]: "https://example.com/",
    [keys.blogCount]: 2,
    [keys.authToken]: "test-token",
    [keys.micropubURL]: "https://micro.blog/micropub"
  };
  epilogueStorage.get.mockImplementation(async key => values[key]);
  epilogueStorage.set.mockImplementation(async (key, value) => { values[key] = value; });
  global.fetch = jest.fn(async () => ({ ok: true }));
});
afterEach(() => { Platform.OS = originalOS; global.fetch = originalFetch; jest.restoreAllMocks(); jest.clearAllMocks(); });

async function openPost() {
  const events = {};
  const navigation = {
    addListener: jest.fn((event, callback) => { events[event] = callback; return jest.fn(); }),
    isFocused: jest.fn(() => true), setOptions: jest.fn(), goBack: jest.fn(), navigate: jest.fn()
  };
  let screen;
  await renderer.act(async () => {
    screen = renderer.create(<PostScreen navigation={navigation} route={{ params: { books: [] } }} />);
  });
  const editor = () => screen.root.findByType(HighlightingText);
  return { screen, navigation, events, editor, submit: () => navigation.setOptions.mock.calls.at(-1)[0].headerRight() };
}

it("hydrates the draft before mounting the editor and does not reset text on return from Blogs", async () => {
  const { screen, navigation, events, editor } = await openPost();
  expect(editor().props.value).toBe("existing **draft**");
  await renderer.act(async () => editor().props.onChangeText("new **text**"));
  values[keys.currentText] = "stale saved draft";
  values[keys.currentBlogName] = "different.example.com";
  navigation.isFocused.mockReturnValue(false);
  await renderer.act(async () => events.blur());
  expect(editor().props.editable).toBe(false);
  navigation.isFocused.mockReturnValue(true);
  await renderer.act(async () => events.focus());
  expect(editor().props.value).toBe("new **text**");
  expect(editor().props.editable).toBe(true);
  expect(epilogueStorage.get.mock.calls.filter(([key]) => key === keys.currentText)).toHaveLength(1);
  expect(screen.root.findAllByType(Text).some(item => item.props.children === "different.example.com")).toBe(true);
  const focus = jest.spyOn(editor().instance, "focus");
  await renderer.act(async () => events.transitionEnd({ data: { closing: false } }));
  expect(focus).toHaveBeenCalledWith();
  await renderer.act(async () => screen.unmount());
});

it("submits the newest WebView text and preserves reading-goals extra content", async () => {
  values[keys.currentTitle] = "My reading goals";
  values[keys.currentTextExtra] = '\n{{< bookgoals >}}';
  const { screen, editor, submit } = await openPost();
  jest.spyOn(editor().instance, "getText").mockResolvedValue("**Last keystroke**");
  expect(screen.root.findAllByType(InputAccessoryView)).toHaveLength(0);
  expect(screen.root.findAllByType(Text).some(item => typeof item.props.children === "string" && item.props.children.includes("Book reading goals"))).toBe(true);
  await renderer.act(async () => submit().props.onPress());
  expect(global.fetch).toHaveBeenCalledTimes(1);
  const [, options] = global.fetch.mock.calls[0];
  expect(options.body.get("content")).toBe('**Last keystroke**\n{{< bookgoals >}}');
  expect(options.body.get("name")).toBe("My reading goals");
  expect(options.headers.Authorization).toBe("Bearer test-token");
  await renderer.act(async () => screen.unmount());
});

it.each(["network rejection", "HTTP error"])("preserves the draft and allows retry after a %s", async failure => {
  const { screen, navigation, editor, submit } = await openPost();
  jest.spyOn(editor().instance, "getText").mockResolvedValue("unsent **draft**");
  if (failure === "network rejection") global.fetch.mockRejectedValueOnce(new Error("Offline"));
  else global.fetch.mockResolvedValueOnce({ ok: false, status: 503 });

  await renderer.act(async () => submit().props.onPress());
  expect(navigation.goBack).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledWith("Couldn’t send post", "Please try again.");
  expect(editor().props.value).toBe("unsent **draft**");
  expect(values[keys.currentText]).toBe("unsent **draft**");
  expect(editor().props.editable).toBe(true);
  expect(screen.root.findByType(ActivityIndicator).props.animating).toBe(false);

  await renderer.act(async () => submit().props.onPress());
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(global.fetch.mock.calls[1][1].body.get("content")).toBe("unsent **draft**");
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  await renderer.act(async () => screen.unmount());
});

it.each([keys.currentText, keys.micropubURL])("allows retry if the %s storage lookup fails before sending", async failingKey => {
  const { screen, navigation, editor, submit } = await openPost();
  jest.spyOn(editor().instance, "getText").mockResolvedValue("saved draft");
  let shouldFail = true;
  epilogueStorage.get.mockImplementation(async key => {
    if (key === failingKey && shouldFail) {
      shouldFail = false;
      throw new Error("Storage unavailable");
    }
    return values[key];
  });

  await renderer.act(async () => submit().props.onPress());
  expect(global.fetch).not.toHaveBeenCalled();
  expect(navigation.goBack).not.toHaveBeenCalled();
  expect(editor().props.editable).toBe(true);
  expect(screen.root.findByType(ActivityIndicator).props.animating).toBe(false);

  await renderer.act(async () => submit().props.onPress());
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  await renderer.act(async () => screen.unmount());
});

it("still sends edits as JSON using the Micropub token and destination", async () => {
  values[keys.currentPostURL] = "https://example.com/existing-post";
  values[keys.micropubToken] = "micropub-token";
  const { screen, navigation, editor, submit } = await openPost();
  jest.spyOn(editor().instance, "getText").mockResolvedValue("updated **text**");

  await renderer.act(async () => submit().props.onPress());
  const [, options] = global.fetch.mock.calls[0];
  expect(options.headers).toEqual({ Authorization: "Bearer micropub-token", "Content-Type": "application/json" });
  expect(JSON.parse(options.body)).toEqual({
    action: "update", url: values[keys.currentPostURL],
    replace: { content: "updated **text**" }, "mp-destination": values[keys.currentBlogID]
  });
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  await renderer.act(async () => screen.unmount());
});

it("ignores repeated Post taps while the request is still in flight", async () => {
  const { screen, navigation, editor, submit } = await openPost();
  jest.spyOn(editor().instance, "getText").mockResolvedValue("draft");
  let finish;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));

  await renderer.act(async () => submit().props.onPress());
  expect(editor().props.editable).toBe(false);
  expect(screen.root.findByType(ActivityIndicator).props.animating).toBe(true);
  await renderer.act(async () => submit().props.onPress());
  expect(global.fetch).toHaveBeenCalledTimes(1);
  await renderer.act(async () => finish({ ok: true }));
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  await renderer.act(async () => screen.unmount());
});

it.each([false, true])("publishes to an external endpoint without a destination (editing: %s)", async editing => {
  values[keys.currentBlogID] = null;
  values[keys.micropubURL] = "https://example.com/micropub";
  values[keys.micropubToken] = "external-token";
  if (editing) values[keys.currentPostURL] = "https://example.com/post";
  const { screen, navigation, editor, submit } = await openPost();
  jest.spyOn(editor().instance, "getText").mockResolvedValue("Post text");
  await renderer.act(async () => submit().props.onPress());
  expect(global.fetch).toHaveBeenCalledTimes(1);
  const [url, options] = global.fetch.mock.lastCall;
  expect(url).toBe("https://example.com/micropub");
  expect(options.headers.Authorization).toBe("Bearer external-token");
  if (editing) expect(JSON.parse(options.body)).not.toHaveProperty("mp-destination");
  else expect(options.body.get("mp-destination")).toBeNull();
  expect(navigation.goBack).toHaveBeenCalled();
  expect(Alert.alert).not.toHaveBeenCalled();
  await renderer.act(async () => screen.unmount());
});

it("defaults to Micro.blog when the endpoint and blog name have not been saved yet", async () => {
  values[keys.currentBlogName] = null;
  values[keys.micropubURL] = null;
  const { screen } = await openPost();
  expect(screen.root.findAllByType(Text).some(item => item.props.children === "micro.blog")).toBe(true);
  await renderer.act(async () => screen.unmount());
});
