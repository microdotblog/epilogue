import React from "react";
import { TextInput } from "react-native";
import { MenuView } from "@react-native-menu/menu";
import renderer from "react-test-renderer";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AddBookInfoScreen } from "../src/screens/AddBookInfoScreen";
import { keys } from "../src/Constants";
jest.mock("../src/BookshelfCache", () => ({
  deleteLatestBooksCache: jest.fn(async () => {}), refreshAllBookshelfCachesInBackground: jest.fn()
}));
it("saves to the shelf selected after entering the book fields", async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem(keys.allBookshelves, JSON.stringify([{ id: "a", title: "Reading" }, { id: "b", title: "Finished" }]));
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true }));
  const navigation = { setOptions: jest.fn(), goBack: jest.fn() };
  let screen;
  try {
    await renderer.act(async () => { screen = renderer.create(<AddBookInfoScreen navigation={navigation} route={{ params: { bookshelf_id: "a" } }} />); });
    await renderer.act(async () => {
      screen.root.findAllByType(TextInput).forEach((field, index) => field.props.onChangeText(["Title", "Author", "123"][index]));
    });
    await renderer.act(async () => screen.root.findByType(MenuView).props.onPressAction({ nativeEvent: { event: "b" } }));
    await renderer.act(async () => navigation.setOptions.mock.lastCall[0].headerRight().props.onPress());
    expect(new URLSearchParams(global.fetch.mock.lastCall[1].body).get("bookshelf_id")).toBe("b");
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  } finally {
    await renderer.act(async () => screen?.unmount());
    global.fetch = previousFetch;
  }
});
