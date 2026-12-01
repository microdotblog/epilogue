import React, { useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, View } from "react-native";
import { MenuView } from "@react-native-menu/menu";
import { RectButton } from "react-native-gesture-handler";
import Swipeable from "react-native-gesture-handler/Swipeable";
import { Icon } from "./Icon";
import { ContextMenu } from "./ContextMenu";

const swipeActivationDistance = 10;

export function SwipeableRemoveRow({
	children, onPress, pressedStyle, pressDelay, onRemove, accessibilityLabel, containerStyle, menuActions, onMenuAction, styles
}) {
	const [menuOpen, setMenuOpen] = useState(false);
	const swipeableRef = useRef(null);
	const androidMenu = useRef(null);
	const pressStartX = useRef(undefined);
	const swipeStarted = useRef(false);
	const hasMenu = Boolean(menuActions?.length);

	function onRowTouchStart({ nativeEvent }) {
		pressStartX.current = nativeEvent.pageX;
		swipeStarted.current = false;
	}

	function onRowPress(event) {
		const pageX = event?.nativeEvent?.pageX;
		// A swipe inside the row can still produce an onPress in a modal.
		if (Number.isFinite(pageX) &&
			(swipeStarted.current || Math.abs(pageX - pressStartX.current) > swipeActivationDistance)) {
			return;
		}
		return onPress(event);
	}

	function onSwipeStart() {
		swipeStarted.current = true;
	}

	function renderRightActions(progress) {
		const opacity = progress.interpolate({
			inputRange: [0, 0.2, 0.85, 1],
			outputRange: [0, 0, 1, 1],
			extrapolate: "clamp"
		});

		return (
			<View style={styles.removeContainer}>
				<RectButton style={styles.removeAction} onPress={() => {
					swipeableRef.current?.close();
					onRemove();
				}}>
					<Animated.View style={{ opacity }}>
						<View accessible accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={styles.removeCircle}>
							<Icon name="trash" color="#FFFFFF" size={18} />
						</View>
					</Animated.View>
				</RectButton>
			</View>
		);
	}

	const row = (
		<Pressable
			accessibilityRole="button"
			style={({ pressed }) => (pressed || menuOpen) ? pressedStyle : undefined}
			unstable_pressDelay={pressDelay}
			onPress={onRowPress}
			onTouchStart={onRowTouchStart}
			onLongPress={hasMenu ? () => androidMenu.current?.show() : undefined}
		>
			{children}
			{hasMenu && Platform.OS === "android" && (
				// Use the native popup as an anchor so the row keeps handling short taps.
				<View pointerEvents="none" style={StyleSheet.absoluteFill}>
					<MenuView
						ref={androidMenu}
						style={StyleSheet.absoluteFill}
						actions={menuActions}
						onOpenMenu={() => setMenuOpen(true)}
						onCloseMenu={() => setMenuOpen(false)}
						onPressAction={({ nativeEvent }) => onMenuAction(nativeEvent.event)}
					/>
				</View>
			)}
		</Pressable>
	);

	return (
		<Swipeable
			containerStyle={containerStyle}
			dragOffsetFromRightEdge={swipeActivationDistance}
			enableTrackpadTwoFingerGesture={true}
			friction={1}
			onSwipeableCloseStartDrag={onSwipeStart}
			onSwipeableOpenStartDrag={onSwipeStart}
			overshootFriction={8}
			overshootRight={false}
			ref={swipeableRef}
			renderRightActions={renderRightActions}
			rightThreshold={40}
		>
			{hasMenu && Platform.OS === "ios" ? (
				<ContextMenu
					actions={menuActions}
					previewBackgroundColor={StyleSheet.flatten(pressedStyle)?.backgroundColor}
					onPress={({ nativeEvent }) => onMenuAction(menuActions[nativeEvent.index]?.id)}
				>
					{row}
				</ContextMenu>
			) : row}
		</Swipeable>
	);
}
