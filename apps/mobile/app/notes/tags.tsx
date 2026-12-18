import { useState } from "react";
import { DirectorySearch, matchesDirectory } from "../../components/DirectorySearch";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNotesByTag } from "../../lib/use-notes";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";
import { Panel } from "../../components/theme/Panel";

// A plain screen (not a `[name]` dynamic segment) because Obsidian-style
// tag names can contain `/` (see the notes_module migration's TAG_REGEX,
// e.g. "project/roofing"), which a literal path segment can't hold without
// a catch-all route - a query param sidesteps that entirely.
export default function NotesByTagScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const [term, setTerm] = useState("");
  const allNotes = useNotesByTag(name);
  const notes = term.trim() ? allNotes.filter(note => matchesDirectory(term, note.title, note.body)) : allNotes;

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8}>
            <Text style={styles.link}>{"‹"} Back</Text>
          </Pressable>
          <Text style={styles.title}>#{name}</Text>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
          <View style={{ marginHorizontal: 12, marginTop: 12 }}>
            <DirectorySearch label="Search notes" value={term} set={setTerm} />
          </View>
          <Panel title="Tagged Notes" status={`${notes.length}`}>
            {notes.length === 0 ? (
              <Text style={styles.empty}>{term.trim() ? "No matching notes." : "No notes with this tag yet."}</Text>
            ) : (
              notes.map((note) => (
                <Pressable accessibilityRole="button" key={note.id} style={styles.row} onPress={() => router.push(`/notes/${note.id}`)}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{note.title}</Text>
                    <Text style={styles.preview} numberOfLines={2}>{note.body.replace(/\s+/g, " ").trim() || "No content yet"}</Text>
                  </View>
                  <Text style={styles.chevron}>{"›"}</Text>
                </Pressable>
              ))
            )}
          </Panel>
        </ScrollView>
      </SafeAreaView>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, gap: 6 },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 7, fontWeight: "800" as const, color: tokens.textPrimary, letterSpacing: 0.2, ...mono },
    empty: { color: tokens.textMuted, fontSize: font.body - 1, padding: 4, ...mono },
    row: { marginHorizontal: 12, marginVertical: 5, paddingHorizontal: 14, borderRadius: 20, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border, 
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      paddingVertical: 12,
      
      borderBottomColor: tokens.border,
      gap: 8,
    },
    rowTitle: { color: tokens.textPrimary, fontWeight: "700" as const, fontSize: font.body, flexShrink: 1, ...mono },
    preview: { color: tokens.textMuted, fontSize: font.label, marginTop: 4, ...mono },
    chevron: { color: tokens.accent, fontSize: font.body + 2 },
  };
}
