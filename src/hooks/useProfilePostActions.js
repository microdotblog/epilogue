import { useRef } from "react";
import { Alert, Platform } from "react-native";
import { deleteProfilePost } from "../ProfilePosts";
import { useShareSheet } from "./useShareSheet";

export function useProfilePostActions(contextRef) {
	const { share, blocksTouches } = useShareSheet();
	const deleting = useRef(new Set());

	async function sharePost(url) {
		try {
			await share(Platform.OS === "ios" ? { url } : { message: url });
		}
		catch {
			Alert.alert("Couldn’t share post", "Please try again.");
		}
	}

	function confirmDeletePost(url) {
		if (deleting.current.has(url)) return;
		const context = contextRef.current;
		Alert.alert("Delete post?", "This will delete the post from your blog.", [
			{ text: "Cancel", style: "cancel" },
			{
				text: "Delete",
				style: "destructive",
				onPress: async () => {
					if (deleting.current.has(url)) return;
					deleting.current.add(url);
					try {
						await deleteProfilePost(context, url);
					}
					catch {
						Alert.alert("Couldn’t delete post", "Please try again.");
					}
					finally {
						deleting.current.delete(url);
					}
				}
			}
		]);
	}

	return { sharePost, confirmDeletePost, blocksTouches };
}
