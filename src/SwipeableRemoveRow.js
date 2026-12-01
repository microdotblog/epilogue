import React, { useRef } from "react";
import { Animated, View } from "react-native";
import { RectButton } from "react-native-gesture-handler";
import Swipeable from "react-native-gesture-handler/Swipeable";
import { Icon } from "./Icon";

export const swipeActivationDistance = 10;

export function SwipeableRemoveRow({ children, onRemove, onSwipeStart, accessibilityLabel, containerStyle, styles }) {
	const swipeableRef = useRef(null);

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
			{children}
		</Swipeable>
	);
}
