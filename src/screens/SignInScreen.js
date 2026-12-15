import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking } from "react-native";
import { InAppBrowser } from "react-native-inappbrowser-reborn";
import { clearAccountSettings } from "../AccountSettings";
import { keys } from "../Constants";
import { exchangeMicroBlogSignInCode, microBlogSignInCallback, microBlogSignInRedirect, prepareMicroBlogSignIn, verifyMicroBlogToken } from "../MicroBlogSignIn";
import { refreshProfileAvatar } from "../ProfileHeaderButton";
import epilogueStorage from "../Storage";
import { WelcomeScreen } from "./WelcomeScreen";

export function SignInScreen({ navigation, route }) {
	const [openingBrowser, setOpeningBrowser] = useState(false);
	const [finishingSignIn, setFinishingSignIn] = useState(false);
	const browserOpen = useRef(false);
	const handledState = useRef(null);
	const didSignIn = useRef(false);
	const reauthenticate = route?.params?.reauthenticate;

	const finishSignIn = useCallback(async url => {
		const callback = microBlogSignInCallback(url);
		if (!callback?.state) return false;

		const attempt = await epilogueStorage.get(keys.pendingMicroBlogSignIn);
		// Android can deliver the same callback through Linking and the browser.
		if (handledState.current === callback.state) return true;
		if (attempt?.state !== callback.state || attempt.expiresAt <= Date.now()) return false;
		handledState.current = callback.state;
		setFinishingSignIn(true);

		try {
			await epilogueStorage.remove(keys.pendingMicroBlogSignIn);
			if (browserOpen.current) InAppBrowser.closeAuth();
			if (callback.error === "access_denied") return true;
			if (!callback.code || callback.error) throw new Error("Micro.blog did not return an authorization code.");

			const accessToken = await exchangeMicroBlogSignInCode(callback.code, attempt.verifier);
			const account = await verifyMicroBlogToken(accessToken);
			const previousUsername = reauthenticate ? await epilogueStorage.get(keys.currentUsername) : null;
			const changedAccount = previousUsername != null && String(previousUsername).toLowerCase() !== account.username.toLowerCase();
			if (changedAccount) await clearAccountSettings();
			await Promise.all([
				epilogueStorage.set(keys.authToken, account.token),
				epilogueStorage.set(keys.currentUsername, account.username)
			]);
			refreshProfileAvatar();
			didSignIn.current = true;
			if (changedAccount) {
				navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
			} else {
				navigation.goBack();
			}
		}
		catch (error) {
			Alert.alert("Error signing in", error.message);
		}
		finally {
			setFinishingSignIn(false);
		}
		return true;
	}, [navigation, reauthenticate]);

	useEffect(() => {
		if (!reauthenticate) return;
		return navigation.addListener("beforeRemove", event => {
			if (!didSignIn.current) event.preventDefault();
		});
	}, [navigation, reauthenticate]);

	useEffect(() => {
		const subscription = Linking.addEventListener("url", event => finishSignIn(event.url));
		Linking.getInitialURL().then(finishSignIn);
		return () => subscription.remove();
	}, [finishSignIn]);

	async function openSignIn() {
		if (browserOpen.current || finishingSignIn) return;
		browserOpen.current = true;
		setOpeningBrowser(true);
		try {
			const { url, attempt } = await prepareMicroBlogSignIn();
			// Keep the attempt available if a sign-in email opens the app in a new session.
			await epilogueStorage.set(keys.pendingMicroBlogSignIn, attempt);
			const result = await InAppBrowser.openAuth(url, microBlogSignInRedirect);
			browserOpen.current = false;
			if (result.type === "success" && !await finishSignIn(result.url)) {
				Alert.alert("Error signing in", "Micro.blog sign-in could not be verified. Please try again.");
			}
		}
		catch {
			Alert.alert("Error signing in", "Could not open Micro.blog sign-in. Please try again.");
		}
		finally {
			browserOpen.current = false;
			setOpeningBrowser(false);
		}
	}

	return <WelcomeScreen onSignIn={openSignIn} signingIn={openingBrowser || finishingSignIn} />;
}

/* Previous native email, app-token, and Apple sign-in form.

import React, { useState } from "react";
import { TextInput, Pressable, Text, View, ScrollView, Alert, BackHandler, Keyboard, Linking, Platform, useColorScheme, ActivityIndicator } from "react-native";
import { appleAuth, AppleButton } from '@invertase/react-native-apple-authentication';

import { keys } from "../Constants";
import { useEpilogueStyle } from '../hooks/useEpilogueStyle';
import epilogueStorage from "../Storage";
import { Icon } from "../Icon";
import { WelcomeScreen } from "./WelcomeScreen";

export function SignInScreen({ navigation }) {
	const styles = useEpilogueStyle();
	const colorScheme = useColorScheme();
	const is_dark = (colorScheme == "dark");
	
	const [ showSignIn, setShowSignIn ] = useState(false);
	const [ email, setEmail ] = useState("");
	const [ emailSent, setEmailSent ] = useState(false);
	const [ isLoading, setIsLoading ] = useState(false);

	const closeSignIn = React.useCallback(() => {
		if (isLoading) return;
		Keyboard.dismiss();
		setShowSignIn(false);
		setEmailSent(false);
		setEmail("");
	}, [isLoading]);

	React.useLayoutEffect(() => {
		navigation.setOptions({
			headerShown: showSignIn,
			headerLeft: showSignIn ? () => (
				<Pressable onPress={closeSignIn} disabled={isLoading} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back to welcome">
					<Icon name="navbar-back" color={is_dark ? "#FFFFFF" : "#000000"} size={18} style={styles.navbarBackIcon} />
				</Pressable>
			) : undefined,
			headerRight: showSignIn && !emailSent ? () => (
				<Pressable onPress={onSendEmail} disabled={isLoading} accessibilityRole="button">
					<Text style={styles.navbarSubmit}>Sign In</Text>
				</Pressable>
			) : undefined
		});
	}, [navigation, showSignIn, email, emailSent, is_dark, styles, isLoading, closeSignIn]);

	React.useEffect(() => {
		if (Platform.OS !== "android" || !showSignIn) return;
		const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
			if (navigation.isFocused?.() === false) return false;
			closeSignIn();
			return true;
		});
		return () => subscription.remove();
	}, [showSignIn, closeSignIn, navigation]);

	React.useEffect(() => {
		if (Platform.OS !== "ios") return;
		return appleAuth.onCredentialRevoked(async () => {
			console.warn("Credentials revoked");
		});
	}, []);
	
	async function onAppleButtonPress() {
		try {
			setIsLoading(true);
			const appleAuthRequestResponse = await appleAuth.performRequest({
				requestedOperation: appleAuth.Operation.LOGIN,
				requestedScopes: [appleAuth.Scope.FULL_NAME, appleAuth.Scope.EMAIL]
			});
			
			const credentialState = await appleAuth.getCredentialStateForUser(appleAuthRequestResponse.user);
			
			if (credentialState === appleAuth.State.AUTHORIZED) {
				const user_id = appleAuthRequestResponse.user;
				const identity_token = appleAuthRequestResponse.identityToken;
				const email = appleAuthRequestResponse.email;
				const full_name = appleAuthRequestResponse.fullName.givenName + " " + appleAuthRequestResponse.fullName.familyName;

				let form = new FormData();
				form.append("user_id", user_id);
				form.append("identity_token", identity_token);
				form.append("email", email);
				form.append("full_name", full_name);
				form.append("app_name", "Epilogue");
				
				var options = {
					method: "POST",
					body: form
				};
				
				fetch("https://micro.blog/account/apple", options).then(response => response.json()).then(data => {
					if (data.error != undefined) {
						Alert.alert(data.error);
						setIsLoading(false);
					}
					else if (data.username.length == 0) {
						epilogueStorage.set(keys.appleUserID, user_id).then(() => {
							epilogueStorage.set(keys.appleIdentityToken, identity_token).then(() => {
								setIsLoading(false);
								navigation.navigate("Username");
							});
						});
					}
					else {
						epilogueStorage.set(keys.authToken, data.token).then(() => {
							setIsLoading(false);
							Linking.openURL("epilogue://signin/" + data.token);
						});
					}
				}).catch(() => {
					setIsLoading(false);
					Alert.alert("Error signing in");
				});
			}
			else {
				setIsLoading(false);
			}
		}
		catch (e) {
			setIsLoading(false);
			Alert.alert("Error signing in");
		}
	}
	
	function onSendEmail() {
		const value = email.trim();
		if (!isLoading && value.length > 0) {
			// allow pasting in an app token
			if (!value.includes("@")) {
				setIsLoading(true);
				epilogueStorage.set(keys.authToken, value).then(() => {
					setIsLoading(false);
					navigation.goBack();
				});
			}
			else {
				setIsLoading(true);
				let form = new FormData();
				form.append("email", value);
				form.append("app_name", "Epilogue");
				form.append("redirect_url", "epilogue://signin/");
	
				var options = {
					method: "POST",
					body: form
				};
			
				fetch("https://micro.blog/account/signin", options).then(async response => {
					const data = await response.json();
					if (!response.ok || data.error) throw new Error(data.error || "Please try again.");
					setEmail(value);
					setEmailSent(true);
					setIsLoading(false);
				}).catch(error => {
					setIsLoading(false);
					Alert.alert("Error signing in", error.message);
				});
			}
		}
	}
	
	if (!showSignIn) return <WelcomeScreen onSignIn={() => setShowSignIn(true)} />;

	return (
		<View style={{ flex: 1 }}>
			{ emailSent === false ? (
				<ScrollView style={styles.signIn} keyboardShouldPersistTaps="handled">
					<View style={styles.signInContent}>
						<Text style={[styles.signInText, { fontWeight: "500" }]}>
							Enter your Micro.blog account email address and you'll receive a link to sign in:
						</Text>
						<TextInput style={styles.signInInput} value={email} onChangeText={setEmail} onSubmitEditing={onSendEmail} returnKeyType="done" placeholder="email@email.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoFocus={true} />
					
						{ Platform.OS == "ios" &&
							<Text style={styles.signInWithAppleIntro}>Don't have an account? Sign in with your Apple ID:</Text>
						}
						{ Platform.OS == "ios" &&
							<View style={styles.signInWithAppleButton}>
								<AppleButton 
									buttonStyle={
										is_dark ? AppleButton.Style.WHITE : AppleButton.Style.BLACK
									}
									buttonType={AppleButton.Type.SIGN_IN}
									style={{ width: 200, height: 40 }} // Required
									onPress={() => { if (!isLoading) { onAppleButtonPress(); } } }
								/>
							</View>
						}
					</View>
				</ScrollView>
				
				
			) : (
				<View style={styles.signIn}>
					<View style={styles.signInContent}>
						<Text style={styles.signInText}>
							We sent an email to: <Text style={{ fontWeight: "600" }}>{email}</Text>
						</Text>
						<Text style={styles.signInText}>
							Check your email on this device for a link to finish signing in.
						</Text>
						<Pressable onPress={() => { setEmailSent(false); setEmail(""); }}>
							<Text style={styles.signInLink}>Try a different email</Text>
						</Pressable>
					</View>
				</View>
			) }
			{ isLoading &&
				<View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.2)" }}>
					<ActivityIndicator size="large" color={is_dark ? "#FFFFFF" : "#000000"} />
				</View>
			}
		</View>
	);
}
*/
