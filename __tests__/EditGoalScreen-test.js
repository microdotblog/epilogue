import AsyncStorage from "@react-native-async-storage/async-storage";
import React from "react";
import { FlatList } from "react-native";
import renderer from "react-test-renderer";
import { NavigationContainer, createNavigationContainerRef } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { ScreenStack } from "react-native-screens";

import { readBookshelfIDsContainingBook } from "../src/BookshelfCache";
import { keys } from "../src/Constants";
import { light } from "../src/Styles";
import { contentStackScreens } from "../src/navigation/ContentStackScreens";
import { SectionStack } from "../src/navigation/SectionStack";
import { GoalsScreen } from "../src/screens/GoalsScreen";

jest.mock("../src/screens/GoalsScreen", () => ({
	GoalsScreen: props => require("react").createElement("GoalsHome", props)
}));
jest.mock("../src/screens/BookDetailsScreen", () => ({
	BookDetailsScreen: props => require("react").createElement("BookDetail", props)
}));
jest.mock("../src/BookshelfCache", () => ({
	...jest.requireActual("../src/BookshelfCache"),
	readBookshelfIDsContainingBook: jest.fn()
}));

const Tab = createBottomTabNavigator();
const Root = createNativeStackNavigator();
const originalFetch = global.fetch;
const finishedShelf = { id: "7", title: "Finished reading", type: "finished" };
const item = {
	id: "42", title: "A Book", image: "https://example.com/book.jpg",
	authors: [{ name: "An Author" }], content_text: "A description.",
	_microblog: { isbn: "9780140328721", author_id: 9, page_count: 240,
		background_url: "https://example.com/background.jpg" }
};
let screen;

beforeEach(async () => {
	jest.clearAllMocks();
	await AsyncStorage.clear();
	await AsyncStorage.setItem(keys.authToken, "test-token");
	await AsyncStorage.setItem(keys.allBookshelves, JSON.stringify([finishedShelf]));
	readBookshelfIDsContainingBook.mockResolvedValue(["7"]);
	global.fetch = jest.fn(async () => ({ json: async () => ({ items: [item] }) }));
});

afterEach(async () => {
	await renderer.act(async () => screen?.unmount());
	global.fetch = originalFetch;
});

async function openGoal(tablet) {
	const navigation = createNavigationContainerRef();
	function Tabs() {
		return (
			<Tab.Navigator screenOptions={{ headerShown: false, animation: "none" }}>
				<Tab.Screen name="Goals" component={tablet ? SectionStack : GoalsScreen} />
			</Tab.Navigator>
		);
	}
	await renderer.act(async () => {
		screen = renderer.create(
			<NavigationContainer ref={navigation}>
				<Root.Navigator screenOptions={{ animation: "none" }}>
					<Root.Screen name="Tabs" component={Tabs} />
					{contentStackScreens(Root, light, false)}
				</Root.Navigator>
			</NavigationContainer>
		);
	});
	await renderer.act(async () => {
		screen.root.findByType("GoalsHome").props.navigation.navigate("EditGoal", {
			id: 12, name: "Reading 2026", year: 2026
		});
	});
	expect(global.fetch).toHaveBeenCalledWith("https://micro.blog/books/goals/12", {
		headers: { Authorization: "Bearer test-token" }
	});
	return navigation;
}

it.each([false, true])("opens a goal's book on the underlying stack (tablet=%s)", async tablet => {
	const navigation = await openGoal(tablet);
	const finishTransition = screen.root.findAllByType(ScreenStack)
		.filter(stack => typeof stack.props.onFinishTransitioning === "function").at(-1).props.onFinishTransitioning;
	const list = screen.root.findByType(FlatList);
	const row = list.props.renderItem({ item: list.props.data[0] });
	await renderer.act(async () => row.props.onPress());
	expect(readBookshelfIDsContainingBook).toHaveBeenCalledWith(item._microblog.isbn, item.id);
	// JS removes the modal before its native dismissal has finished.
	expect(navigation.getCurrentRoute().name).toBe(tablet ? "GoalsRoot" : "Goals");
	expect(screen.root.findAllByType("BookDetail")).toHaveLength(0);
	await renderer.act(async () => finishTransition());
	expect(navigation.getCurrentRoute()).toMatchObject({ name: "Details", params: {
		id: item.id, isbn: item._microblog.isbn, title: item.title, author: "An Author",
		author_id: 9, image: item.image, description: item.content_text, page_count: 240,
		background_url: item._microblog.background_url,
		bookshelves: [finishedShelf], current_bookshelf: finishedShelf,
		bookshelf_ids_with_book: ["7"], is_search: false
	} });
	const state = navigation.getRootState();
	if (tablet) {
		expect(state.routes.map(route => route.name)).toEqual(["Tabs"]);
		expect(state.routes[0].state.routes[0].state.routes.map(route => route.name)).toEqual(["GoalsRoot", "Details"]);
	} else {
		expect(state.routes.map(route => route.name)).toEqual(["Tabs", "Details"]);
	}
	// The book's own transition completion must not open a second copy.
	await renderer.act(async () => finishTransition());
	await renderer.act(async () => navigation.goBack());
	expect(navigation.getCurrentRoute().name).toBe(tablet ? "GoalsRoot" : "Goals");
});

it("does not open a book if the goal was closed during the bookshelf lookup", async () => {
	const navigation = await openGoal(false);
	let finishLookup;
	readBookshelfIDsContainingBook.mockImplementation(() => new Promise(resolve => { finishLookup = resolve; }));
	const list = screen.root.findByType(FlatList);
	const row = list.props.renderItem({ item: list.props.data[0] });
	let selection;
	await renderer.act(async () => { selection = row.props.onPress(); });
	await renderer.act(async () => navigation.goBack());
	await renderer.act(async () => { finishLookup(["7"]); await selection; });
	expect(navigation.getCurrentRoute().name).toBe("Goals");
});
