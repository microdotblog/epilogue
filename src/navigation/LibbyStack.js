import React from "react";
import { useColorScheme } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { NavbarLeadingButton } from "./NavbarLeadingButton";
import { androidNavbarTitleStyle } from "../Styles";
import { useEpilogueStyle } from "../hooks/useEpilogueStyle";
import { ConnectLibbyScreen, LibbyLibraryScreen } from "../screens/ConnectLibbyScreen";

const Stack = createNativeStackNavigator();

export function LibbyStack({ navigation }) {
	const styles = useEpilogueStyle();
	const tint = useColorScheme() === "dark" ? "#FFFFFF" : "#000000";
	const close = () => <NavbarLeadingButton navigation={navigation} styles={styles} tint={tint} close />;

	return (
		<Stack.Navigator screenOptions={{
			title: "Libby",
			headerTitleStyle: androidNavbarTitleStyle,
			headerTintColor: tint,
			headerBackButtonDisplayMode: "minimal"
		}}>
			<Stack.Screen name="LibbyLibrary" component={LibbyLibraryScreen} options={{ headerLeft: close }} />
			<Stack.Screen name="ConnectLibby" component={ConnectLibbyScreen} options={({ route }) => (
				route.params?.reconnect ? {} : { headerLeft: close }
			)} />
		</Stack.Navigator>
	);
}
