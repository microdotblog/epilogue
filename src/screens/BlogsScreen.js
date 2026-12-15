import React, { useState } from "react";
import type { Node } from "react";
import { FlatList, ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { keys } from "../Constants";
import { useEpilogueStyle } from "../hooks/useEpilogueStyle";
import epilogueStorage from "../Storage";
import { fetchWithMicroBlogSession } from "../MicroBlogSession";

export function BlogsScreen({ navigation }) {
	const styles = useEpilogueStyle()
	const [ blogs, setBlogs ] = useState([]);
	const [ currentBlogID, setCurrentBlogID ] = useState();
	
	React.useEffect(() => {
		const unsubscribe = navigation.addListener("focus", () => {
			onFocus(navigation);
		});
		return unsubscribe;
	}, [navigation]);	
	
	function onFocus(navigation) {
		epilogueStorage.get(keys.currentBlogID).then(blog_id => {
			setCurrentBlogID(blog_id);
		});
		loadBlogs();
	}
	
	function loadBlogs() {
		epilogueStorage.get("auth_token").then(auth_token => {
			var use_token = auth_token;
			epilogueStorage.get(keys.micropubToken).then(micropub_token => {
				if (micropub_token != undefined) {
					use_token = micropub_token;
				}
				
				var options = {
					headers: {
						"Authorization": "Bearer " + use_token
					}
				};

				epilogueStorage.get(keys.micropubURL).then(micropub_url => {
					var use_url = micropub_url;
					if (use_url == undefined) {
						use_url = "https://micro.blog/micropub";
					}
					
					if (use_url.includes("?")) {
						use_url = use_url + "&q=config";
					}
					else {
						use_url = use_url + "?q=config";
					}
							
					fetchWithMicroBlogSession(use_url, options).then(response => response.json()).then(data => {
						var new_items = [];
						const destinations = data.destination || [];
						for (let blog of destinations) {
							new_items.push({
								id: blog.uid,
								name: blog.name
							});
						}
						
						setBlogs(new_items);
						epilogueStorage.set(keys.blogCount, new_items.length);
					});
				});
			});
		});
	}
	
	function onSelectBlog(blog) {
		setCurrentBlogID(blog.id);
		epilogueStorage.set(keys.currentBlogID, blog.id);
		epilogueStorage.set(keys.currentBlogName, blog.name);

		navigation.goBack();
	}
	
	return (
		<View style={styles.blogListContainer}>
			<FlatList
				data = {blogs}
				renderItem = { ({item}) => {
					const is_selected = currentBlogID != null && String(item.id) == String(currentBlogID);
					return (
						<Pressable accessibilityRole="button" accessibilityState={{ selected: is_selected }} style={styles.blogListItem} onPress={() => { onSelectBlog(item) }} testID={`blog-list-row-${item.id}`}>
							<View style={styles.blogListCheckSlot}>
								{is_selected ? <Text style={styles.blogListCheckmark}>✓</Text> : null}
							</View>
							<Text style={styles.blogListName}>{item.name}</Text>
						</Pressable>
					);
				}}
				keyExtractor = { item => item.id }
			/>
		</View>
	);
}
