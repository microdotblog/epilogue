import { useRef, useState } from "react";
import { Platform, Share } from "react-native";

export function useShareSheet() {
	const active = useRef(false);
	const [ blocksTouches, setBlocksTouches ] = useState(false);

	async function share(content) {
		if (Platform.OS !== "ios") return Share.share(content);
		if (active.current) return;

		active.current = true;
		// An outside tap can reach the screen behind the iOS share sheet.
		setBlocksTouches(true);
		try {
			return await Share.share(content);
		}
		finally {
			active.current = false;
			setBlocksTouches(false);
		}
	}

	return { share, blocksTouches };
}
