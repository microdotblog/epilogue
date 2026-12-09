import React from "react";
import { Linking, TextInput } from "react-native";
import renderer from "react-test-renderer";
import { ExternalScreen } from "../src/screens/ExternalScreen";

it("requests permissions for reading, creating, editing and deleting external posts", async () => {
  const previousFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ text: async () => '<html><head><link rel="authorization_endpoint" href="https://example.com/auth"/><link rel="token_endpoint" href="https://example.com/token"/><link rel="micropub" href="https://example.com/micropub"/></head></html>' }));
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue();
  let screen;
  try {
    await renderer.act(async () => { screen = renderer.create(<ExternalScreen navigation={{ addListener: () => () => {} }} />); });
    await renderer.act(async () => screen.root.findByType(TextInput).props.onChangeText("example.com"));
    await renderer.act(async () => screen.root.findByType(TextInput).props.onEndEditing());
    const url = new URL(open.mock.lastCall[0]);
    expect(url.searchParams.get("scope").split(" ")).toEqual(["read", "create", "update", "delete"]);
  } finally {
    await renderer.act(async () => screen?.unmount());
    global.fetch = previousFetch;
    open.mockRestore();
  }
});
