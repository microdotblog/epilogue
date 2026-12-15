import React, { useRef, useState } from "react";
import { Alert, TextInput, Pressable, Text, View } from "react-native";

import { useEpilogueStyle } from "../hooks/useEpilogueStyle";
import epilogueStorage from "../Storage";
import { keys } from "../Constants";
import CryptoUtils from '../utils/crypto';
import { fetchWithMicroBlogSession } from "../MicroBlogSession";

export function NoteScreen({ route, navigation }) {
  const styles = useEpilogueStyle();
  const initialText = route.params.note?.text ?? "";
  const isbn = route.params.isbn;
  const [text, setText] = useState(initialText);
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);

  React.useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={onSubmit} disabled={isSaving}>
          <Text style={styles.navbarSubmit}>{isSaving ? "Saving…" : "Save"}</Text>
        </Pressable>
      )
    });
  }, [navigation, text, isSaving, styles]);

  async function onSubmit() {
    if (saving.current) return;
    saving.current = true;
    setIsSaving(true);
    try {
      const secretKey = await epilogueStorage.get(keys.notesKey);
      if (!secretKey) throw new Error("Missing Notes key");
      const encryptedText = await CryptoUtils.encrypt(text, secretKey);
      const form = new FormData();
      form.append("text", encryptedText);
      form.append("is_encrypted", "1");
      form.append("attached_book_isbn", isbn);
      if (route.params.note?.id != null) form.append("id", route.params.note.id);

      const token = await epilogueStorage.get(keys.authToken);
      const response = await fetchWithMicroBlogSession("https://micro.blog/notes", {
        method: "POST",
        body: form,
        headers: { Authorization: "Bearer " + token }
      });
      if (!response.ok) throw new Error("Could not save note");
      navigation.goBack();
    } catch {
      Alert.alert("Couldn’t save note", "Your text is still here. Please try again.");
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  function onChangeText(t) {
    setText(t);
  }

  return (
    <View style={styles.postTextBox}>
      <TextInput
        style={[styles.postTextInput, styles.postEditorTextInput]}
        value={text}
        editable={!isSaving}
        onChangeText={onChangeText}
        placeholder=""
        multiline={true}
        autoFocus={true}
      />
    </View>
  );
}
