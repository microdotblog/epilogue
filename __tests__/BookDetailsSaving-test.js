import React from "react";
import { ActivityIndicator, Alert, Text } from "react-native";
import renderer from "react-test-renderer";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BookDetailsScreen } from "../src/screens/BookDetailsScreen";
import { keys } from "../src/Constants";
import { refreshAllBookshelfCachesInBackground } from "../src/BookshelfCache";
jest.mock("../src/BookshelfCache", () => ({ refreshAllBookshelfCachesInBackground: jest.fn() }));
const originalFetch = global.fetch;
let screen;
beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem(keys.authToken, "token");
  await AsyncStorage.setItem(keys.currentSearch, "title");
  jest.spyOn(Alert, "alert").mockImplementation(() => {});
  global.fetch = jest.fn(async () => ({ ok: true }));
});
afterEach(async () => {
  await renderer.act(async () => screen?.unmount());
  global.fetch = originalFetch;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
async function openBook(is_search) {
  const shelf = { id: "s1", title: "Want to read", books_count: "1 book" };
  const navigation = { setOptions: jest.fn(), addListener: () => () => {}, goBack: jest.fn() };
  await renderer.act(async () => {
    screen = renderer.create(<BookDetailsScreen navigation={navigation} route={{ params: {
      id: "b1", isbn: "123", title: "Title", image: "", author: "Author", description: "",
      is_search, bookshelves: [shelf], current_bookshelf: shelf
    } }} />);
  });
  const button = () => screen.root.findAll(node => typeof node.props.onPress === "function").find(node => node.findAllByType(Text).some(text => text.props.children === shelf.title));
  return { navigation, button };
}
it.each([[true, "network"], [true, "HTTP"], [false, "network"], [false, "HTTP"]])("allows retry after shelf save fails (search: %s, %s)", async (isSearch, failure) => {
  const { navigation, button } = await openBook(isSearch);
  if (failure === "network") global.fetch.mockRejectedValueOnce(new Error("offline"));
  else global.fetch.mockResolvedValueOnce({ ok: false, status: 500 });
  await renderer.act(async () => button().props.onPress());
  expect(navigation.goBack).not.toHaveBeenCalled();
  expect(refreshAllBookshelfCachesInBackground).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalled();
  expect(button().props.disabled).toBe(false);
  expect(screen.root.findAllByType(ActivityIndicator).every(node => !node.props.animating)).toBe(true);
  expect(await AsyncStorage.getItem(keys.currentSearch)).toBe("title");
  await renderer.act(async () => button().props.onPress());
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  expect(refreshAllBookshelfCachesInBackground).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.lastCall[0]).toBe(isSearch ? "https://micro.blog/books" : "https://micro.blog/books/bookshelves/s1/assign");
  expect(global.fetch.mock.lastCall[1].body.get(isSearch ? "bookshelf_id" : "book_id")).toBe(isSearch ? "s1" : "b1");
});
it("ignores repeated shelf taps while saving", async () => {
  const { navigation, button } = await openBook(true);
  let finish;
  global.fetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await renderer.act(async () => { button().props.onPress(); button().props.onPress(); });
  expect(button().props.disabled).toBe(true);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  await renderer.act(async () => finish({ ok: true }));
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
});
