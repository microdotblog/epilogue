import React, { useState, useEffect } from "react";
import type { Node } from "react";
import { AppState, Alert, LogBox, ActivityIndicator, useColorScheme, Pressable, Button, Image, FlatList, StyleSheet, Text, SafeAreaView, View, ScrollView, Platform, StatusBar } from "react-native";
import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { MenuView } from "@react-native-menu/menu";
import changeNavigationBarColor from "react-native-navigation-bar-color";
import "react-native-gesture-handler";

import { keys } from "./src/Constants";
import { androidNavbarTitleStyle } from "./src/Styles";
import { useEpilogueStyle } from './src/hooks/useEpilogueStyle';
import epilogueStorage from "./src/Storage";
import { NavbarLeadingButton } from "./src/navigation/NavbarLeadingButton";

import { HomeScreen } from "./src/screens/HomeScreen";
import { TabsScreen } from "./src/screens/TabsScreen";
import { contentStackScreens } from "./src/navigation/ContentStackScreens";
import { LibbyStack } from "./src/navigation/LibbyStack";
import { PostScreen } from "./src/screens/PostScreen";
import { SignInScreen } from "./src/screens/SignInScreen";
import { BlogsScreen } from "./src/screens/BlogsScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { ExternalScreen } from "./src/screens/ExternalScreen";
import { CreateAccountScreen } from "./src/screens/CreateAccountScreen";
import { NotesKeyScreen } from "./src/screens/NotesKeyScreen";

import { reportStats } from "./src/utils/Stats";

const Stack = createNativeStackNavigator();

const EpilogueDarkTheme = {
  dark: true,
  colors: {
    background: "#131724",
    card: "#131724",
    text: "#FFFFFF",
    primary: "#FFFFFF",
    border: "#242A3D",
    notification: "#FFFFFF"
  },
  fonts: DefaultTheme.fonts
};

const App: () => Node = () => {	
  useEffect(() => {
    const report = async () => {
      const token = await epilogueStorage.get(keys.authToken);
      reportStats(token);
    };
    report();
    const listener = AppState.addEventListener("change", state => {
      if (state === "active") report();
    });
    const timer = setInterval(report, 5 * 60 * 1000);
    return () => {
      listener.remove();
      clearInterval(timer);
    };
  }, []);

  const styles = useEpilogueStyle()
  const is_dark = (useColorScheme() == "dark");
  const navbarTint = is_dark ? "#FFFFFF" : "#000000";
  const systemBarBackgroundColor = is_dark ? "#141723" : "#FFFFFF";
  const statusBarStyle = is_dark ? "light-content" : "dark-content";

  LogBox.ignoreAllLogs();
  epilogueStorage.remove(keys.currentSearch);
  
  if (Platform.OS == "android") {
    changeNavigationBarColor(systemBarBackgroundColor, !is_dark);
  }

  return (
    <>
      <StatusBar
        backgroundColor={systemBarBackgroundColor}
        barStyle={statusBarStyle}
        translucent={false}
      />
      <NavigationContainer
        onReady={async () => reportStats(await epilogueStorage.get(keys.authToken))}
        onStateChange={async () => reportStats(await epilogueStorage.get(keys.authToken))}
        theme={is_dark ? EpilogueDarkTheme : DefaultTheme}
      >
      <Stack.Navigator
        screenOptions={{
          headerTitleStyle: androidNavbarTitleStyle,
          headerLeftContainerStyle: { paddingLeft: 15 },
          headerRightContainerStyle: { paddingRight: 15 },
          headerTintColor: is_dark ? "#FFFFFF" : "#000000"
        }}
      >
          <Stack.Group>
            <Stack.Screen name="Tabs" component={TabsScreen} options={{
              headerShown: false
            }} />
          </Stack.Group>
          <Stack.Group>
            <Stack.Screen name="Home" component={HomeScreen} options={{
              title: "",
              headerTintColor: is_dark ? "#FFFFFF" : "#000000",
              headerLeft: () => (
                <Image style={styles.profileIcon} source={{ uri: "https://micro.blog/images/blank_avatar.png" }} />
              )
            }} />
          </Stack.Group>
          {contentStackScreens(Stack, styles, is_dark)}
          <Stack.Group screenOptions={({ navigation }) => ({
            presentation: "modal",
            headerLeft: () => <NavbarLeadingButton navigation={navigation} styles={styles} tint={navbarTint} close />,
          })}>
            <Stack.Screen name="Post" component={PostScreen} options={({ navigation, route }) => ({
              title: "",
              headerRight: () => (
                <Pressable onPress={() => { }}>
                  <Text style={styles.navbarSubmit}>Post</Text>
                </Pressable>
              )
            })} />
            <Stack.Screen name="Blogs" component={BlogsScreen} options={({ navigation, route }) => ({
              title: "Blogs",
              headerTintColor: is_dark ? "#FFFFFF" : "#000000",
            })} />
            <Stack.Screen name="NotesKey" component={NotesKeyScreen} options={({ navigation, route }) => ({
              title: "",
            })} />
            <Stack.Screen name="Libby" component={LibbyStack} options={{ headerShown: false }} />
            <Stack.Screen name="Profile" component={ProfileScreen} options={({ navigation, route }) => ({
              title: "",
              headerRight: () => (
                <Pressable onPress={() => { }}>
                  <Text style={styles.navbarSubmit}>Sign Out</Text>
                </Pressable>
              )
            })} />
            <Stack.Screen name="External" component={ExternalScreen} options={({ navigation, route }) => ({
              title: "",
            })} />
          </Stack.Group>
          <Stack.Group>
            <Stack.Screen name="SignIn" component={SignInScreen} options={({ navigation, route }) => ({
              title: "Epilogue",
              headerBackVisible: false,
              headerBackTitle: "",
              headerBackTitleVisible: false,
              headerLeft: () => null,
              headerTintColor: is_dark ? "#FFFFFF" : "#000000"
            })} />
          </Stack.Group>
          <Stack.Group>
            <Stack.Screen name="Username" component={CreateAccountScreen} options={({navigation, route}) => ({
              title: "Username",
              headerLeft: Platform.OS === "android" ? undefined : () => (
                <NavbarLeadingButton navigation={navigation} styles={styles} tint={navbarTint} />
              ),
            })}/>
          </Stack.Group>
      </Stack.Navigator>
      </NavigationContainer>
    </>
  	
  );
}

export default App;
