import React, { useState, useEffect, useRef } from "react";
import {
  Text,
  View,
  TextInput,
  Pressable,
  StyleSheet,
  Modal,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Vibration,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { db } from "./db";
import { matchingNotes, noteHistory, revise } from "./versions";

function Action({ title, onPress, disabled, primary, wide, label }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label || title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        primary && s.primary,
        wide && { flex: 1 },
        (pressed || disabled) && { opacity: disabled ? 0.43 : 0.72 },
      ]}
    >
      <Text style={[s.buttonText, primary && { color: "#08201c" }]}>
        {title}
      </Text>
    </Pressable>
  );
}
function dateOf(item) {
  if (!item.saved_at) return "Earlier note";
  return new Date(item.saved_at).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
function versionName(v) {
  if (v.restored_from) return "Restored from v" + v.restored_from;
  return v.revision === 1 ? "Original" : "Edited";
}

function Details({ job, note, mode, dismiss, reload, reduce }) {
  const [body, setBody] = useState(note.body),
    [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const lock = useRef(false);
  const editing = mode === "edit";
  const changed = body.trim() !== note.body;
  useEffect(() => {
    if (editing) return;
    let live = true;
    setFailed(false);
    noteHistory(db, job, note.id)
      .then((rows) => {
        if (!live) return;
        if (!rows.length || rows[0].revision !== note.revision) setFailed(true);
        else setHistory(rows);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt, editing, job, note.id, note.revision]);
  function close() {
    if (lock.current) return;
    if (!editing || !changed) return dismiss();
    Alert.alert(
      "Discard unsaved changes?",
      "Your saved versions will stay in the diary.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: dismiss },
      ],
    );
  }
  async function save(change) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await revise(db, job, note.id, note.revision, change);
    } catch {
      lock.current = false;
      setBusy(false);
      Alert.alert(
        "Couldn’t save this version",
        "Your previous note is unchanged. Check the text or reopen the note to get its latest version.",
      );
      return;
    }
    try {
      Vibration.vibrate(12);
    } catch {}
    await reload();
    dismiss();
  }
  function restore(v) {
    Alert.alert(
      "Restore version " + v.revision + "?",
      "This creates version " +
        (note.revision + 1) +
        ". You can still recover the current wording from History.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Restore", onPress: () => save({ restore: v.revision }) },
      ],
    );
  }
  return (
    <Modal
      visible
      onRequestClose={close}
      animationType={reduce ? "none" : "slide"}
    >
      <SafeAreaView style={s.page}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
          <View style={s.head}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.meta}>
                {job} / NOTE {note.id}
              </Text>
              <Text accessibilityRole="header" style={s.title}>
                {editing ? "Edit note" : "Version history"}
              </Text>
            </View>
            <Action
              title={editing ? "Cancel" : "Done"}
              disabled={busy}
              onPress={close}
            />
          </View>
          {editing ? (
            <>
              <Text style={s.helper}>
                Saving keeps version {note.revision} in History.
              </Text>
              <TextInput
                value={body}
                onChangeText={setBody}
                editable={!busy}
                accessibilityLabel="Edit job note"
                multiline
                autoFocus
                maxLength={4000}
                style={s.editor}
                textAlignVertical="top"
              />
              <View style={s.footer}>
                <Text style={s.meta}>{body.length} / 4000</Text>
                <Action
                  primary
                  wide
                  title={busy ? "Saving…" : "Save changes"}
                  disabled={busy || !body.trim() || !changed}
                  onPress={() => save({ body })}
                />
              </View>
            </>
          ) : (
            <ScrollView
              contentContainerStyle={{ gap: 12, paddingVertical: 12 }}
            >
              {failed ? (
                <Action
                  title="Retry loading history"
                  onPress={() => retry((n) => n + 1)}
                />
              ) : history === null ? (
                <Text style={s.helper}>Loading versions…</Text>
              ) : (
                history.map((v, i) => (
                  <View key={v.revision} style={[s.card, i === 0 && s.current]}>
                    <View style={s.head}>
                      <Text style={s.version}>
                        v{v.revision} · {versionName(v)}
                      </Text>
                      {i === 0 && <Text style={s.badge}>CURRENT</Text>}
                    </View>
                    <Text style={s.meta}>{dateOf(v)}</Text>
                    <Text selectable style={s.body}>
                      {v.body}
                    </Text>
                    {i > 0 &&
                      (v.body === note.body ? (
                        <Text style={s.helper}>Same as current</Text>
                      ) : (
                        <Action
                          title={"Restore version " + v.revision}
                          disabled={busy}
                          onPress={() => restore(v)}
                        />
                      ))}
                  </View>
                ))
              )}
              {history?.length === 1 && (
                <Text style={s.helper}>
                  When you edit this note, the original will stay here.
                </Text>
              )}
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
export function Diary({ job, notes, reload, reduce, disabled }) {
  const [dialog, setDialog] = useState(null),
    [search, setSearch] = useState(false);
  const [query, setQuery] = useState(""),
    [matches, setMatches] = useState(null),
    [error, setError] = useState(false);
  const needle = query.trim();
  useEffect(() => {
    if (!needle) return;
    let live = true;
    const timer = setTimeout(() => {
      matchingNotes(db, job, needle)
        .then((rows) => {
          if (live) setMatches(new Set(rows.map((r) => r.id)));
        })
        .catch(() => {
          if (live) setError(true);
        });
    }, 140);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [job, needle, notes]);
  function change(value) {
    if (value.trim() !== needle) {
      setMatches(null);
      setError(false);
    }
    setQuery(value);
  }
  const visible = needle ? notes.filter((n) => matches?.has(n.id)) : notes;
  return (
    <>
      <View style={s.head}>
        <Text style={s.meta}>JOB DIARY / {notes.length}</Text>
        {!!notes.length && (
          <Action
            title={search ? "Close search" : "Search"}
            onPress={() => {
              change("");
              setSearch(!search);
            }}
          />
        )}
      </View>
      {search && (
        <TextInput
          accessibilityLabel="Search job notes and history"
          autoFocus
          value={query}
          onChangeText={change}
          autoCorrect={false}
          placeholder="Search notes and earlier versions"
          placeholderTextColor="#9db7b2"
          style={s.search}
        />
      )}
      {!notes.length ? (
        <Text style={s.helper}>No notes yet. What did you find on site?</Text>
      ) : error ? (
        <Text style={s.helper}>
          Search unavailable. Close search to see your notes.
        </Text>
      ) : !!needle && !matches ? (
        <Text style={s.helper}>Searching…</Text>
      ) : !visible.length ? (
        <Text style={s.helper}>No matching notes on {job}.</Text>
      ) : null}
      {visible.map((n) => (
        <View key={n.id} style={s.card}>
          <View style={s.head}>
            <Text style={[s.meta, { flex: 1 }]}>{dateOf(n)}</Text>
            <Text style={s.badge}>
              {n.revision === 1
                ? "v1"
                : (n.restored_from ? "Restored" : "Edited") +
                  " · v" +
                  n.revision}
            </Text>
          </View>
          <Text selectable style={s.body}>
            {n.body}
          </Text>
          {!!needle && !n.body.toLowerCase().includes(needle.toLowerCase()) && (
            <Text style={s.version}>Match in an earlier version</Text>
          )}
          <View style={s.head}>
            <Action
              wide
              title="Edit"
              label={"Edit note " + n.id}
              disabled={disabled}
              onPress={() => setDialog({ mode: "edit", note: n })}
            />
            <Action
              wide
              title={"History (" + n.revision + ")"}
              label={"History for note " + n.id}
              disabled={disabled}
              onPress={() => setDialog({ mode: "history", note: n })}
            />
          </View>
        </View>
      ))}
      {dialog && (
        <Details
          {...dialog}
          job={job}
          reload={reload}
          dismiss={() => setDialog(null)}
          reduce={reduce}
        />
      )}
    </>
  );
}
const s = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: "#071311",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    fontSize: 23,
    color: "#effbf9",
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  helper: { fontSize: 15, lineHeight: 22, color: "#aac2bd", marginVertical: 5 },
  meta: {
    fontSize: 12,
    color: "#b0c8c2",
    fontFamily: "monospace",
    letterSpacing: 0.3,
  },
  badge: {
    fontWeight: "700",
    fontSize: 12,
    color: "#59e8d3",
    backgroundColor: "#123c35",
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 11,
  },
  version: { fontSize: 15, color: "#59e8d3", fontWeight: "600", flexShrink: 1 },
  body: { fontSize: 17, lineHeight: 25, color: "#eef8f6" },
  card: {
    padding: 15,
    borderRadius: 18,
    gap: 14,
    backgroundColor: "#112321",
    borderColor: "#24403c",
    borderWidth: 1,
  },
  current: { borderColor: "#48bfae" },
  button: {
    minHeight: 46,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "#1c3532",
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontSize: 15, fontWeight: "700", color: "#eef8f6" },
  primary: { backgroundColor: "#59e8d3" },
  search: {
    fontSize: 16,
    color: "#eef8f6",
    paddingHorizontal: 15,
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: "#112321",
  },
  editor: {
    flex: 1,
    marginVertical: 12,
    padding: 16,
    borderRadius: 18,
    fontSize: 18,
    lineHeight: 26,
    color: "#eef8f6",
    backgroundColor: "#112321",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    paddingVertical: 10,
  },
});
