import React from "react";
import { Alert, TextInput } from "react-native";
import renderer from "react-test-renderer";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { NoteScreen } from "../src/screens/NoteScreen";
import { keys } from "../src/Constants";
import CryptoUtils from "../src/utils/crypto";

jest.mock("../src/utils/crypto", () => ({ encrypt: jest.fn() }));
const originalFetch = global.fetch;
let screen;
beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem(keys.notesKey, "secret-key");
  await AsyncStorage.setItem(keys.authToken, "token");
  CryptoUtils.encrypt.mockResolvedValue("encrypted-note");
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
  global.fetch = jest.fn(async () => ({ ok: true }));
});
afterEach(async () => {
  await renderer.act(async () => screen?.unmount());
  global.fetch = originalFetch;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
async function openNote() {
  const navigation = { setOptions: jest.fn(), goBack: jest.fn() };
  await renderer.act(async () => {
    screen = renderer.create(<NoteScreen navigation={navigation} route={{ params: { isbn: "123", note: { id: "n1", text: "My note" } } }} />);
  });
  await renderer.act(async () => screen.root.findByType(TextInput).props.onChangeText("Unsaved changes"));
  return { navigation, save: () => navigation.setOptions.mock.lastCall[0].headerRight().props.onPress() };
}
it.each(["network", "HTTP", "encryption", "missing key"])("keeps note text and allows retry after %s failure", async failure => {
  const { navigation, save } = await openNote();
  if (failure === "network") global.fetch.mockRejectedValueOnce(new Error("offline"));
  if (failure === "HTTP") global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  if (failure === "encryption") CryptoUtils.encrypt.mockRejectedValueOnce(new Error("crypto failure"));
  if (failure === "missing key") await AsyncStorage.removeItem(keys.notesKey);
  await renderer.act(async () => save());
  expect(navigation.goBack).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalled();
  expect(screen.root.findByType(TextInput).props.value).toBe("Unsaved changes");
  expect(screen.root.findByType(TextInput).props.editable).toBe(true);
  await AsyncStorage.setItem(keys.notesKey, "secret-key");
  await renderer.act(async () => save());
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  const options = global.fetch.mock.lastCall[1];
  expect(options.body.get("text")).toBe("encrypted-note");
  expect(options.body.get("id")).toBe("n1");
});
it("submits only once while a save is pending", async () => {
  const { navigation, save } = await openNote();
  let finish;
  global.fetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  let pending;
  await renderer.act(async () => { pending = save(); save(); });
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.root.findByType(TextInput).props.editable).toBe(false);
  await renderer.act(async () => { finish({ ok: true }); await pending; });
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
});
