import React from "react";
import { Platform, Pressable } from "react-native";
import { Icon } from "../Icon";

export function NavbarLeadingButton({ navigation, styles, tint, close = false }) {
	return (
		<Pressable
			onPress={() => navigation.goBack()}
			hitSlop={10}
			accessibilityRole="button"
			accessibilityLabel={close ? "close" : "back"}
			style={close && Platform.OS === "android" ? styles.navbarCloseButtonAndroid : undefined}
		>
			<Icon
				name={close ? "close" : "navbar-back"}
				color={tint}
				size={18}
				style={close ? styles.navbarCloseIcon : styles.navbarBackIcon}
			/>
		</Pressable>
	);
}
