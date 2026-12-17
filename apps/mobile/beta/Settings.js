import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  Alert,
  Modal,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { choices, standard } from "./preferences";
import { clock } from "./schedule";
import { CompletionPanel } from "./CompletionPanel";
import { loadHome } from "./homeLayout";
import { db } from "./db";
const mint = "#59e8d3",
  ink = "#071311",
  grey = "#aac2bd",
  pale = "#eef8f6";
const titles = {
  launch: "Opening screen",
  mode: "Calendar view",
  sort: "Job list order",
  start: "Start time",
  duration: "Visit length",
  motion: "Screen transitions",
  vibrate: "Vibrate on note save",
};
const help = {
  launch: "Where JMS opens on a fresh start.",
  mode: "Your starting view when you launch the app. You can still switch views in Calendar.",
  sort: "Used when the app starts and when you reset job filters.",
  start:
    "Applies to new visits only. Adjust individual visits in 15-minute steps.",
  duration: "Existing bookings keep their original length.",
  motion:
    "System follows your phone. Reduced turns off tab and job transitions.",
  vibrate: "A short vibration confirms when a new diary note is saved.",
};
function display(k, v) {
  if (k === "start") return clock(v);
  if (k === "duration")
    return v < 60
      ? v + " min"
      : Math.floor(v / 60) + " hr" + (v % 60 ? " " + (v % 60) + " min" : "");
  return v;
}
export function Settings({ prefs, save, busy, changed, shortcuts }) {
  const [field, select] = useState(null),
    [role, setRole] = useState(null),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    loadHome(db)
      .then(({ layout }) => {
        if (active) setRole(layout.role);
      })
      .catch(() => {
        if (active) setRole("error");
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  function group(title, keys) {
    return (
      <View style={{ gap: 8 }}>
        <Text style={s.tag}>{title}</Text>
        <View style={s.box}>
          {keys.map((k, i) => (
            <Pressable
              key={k}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={titles[k] + ", " + display(k, prefs[k])}
              onPress={() => select(k)}
              style={({ pressed }) => [
                s.line,
                i > 0 && s.border,
                pressed && s.press,
              ]}
            >
              <Text style={s.name}>{titles[k]}</Text>
              <Text style={s.value}>{display(k, prefs[k])} ›</Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }
  async function choose(value) {
    if (value === prefs[field]) {
      select(null);
      return;
    }
    if (await save({ ...prefs, [field]: value })) select(null);
  }
  function reset() {
    Alert.alert(
      "Reset personal settings?",
      "Restores opening screen, job order, calendar, visit defaults and feedback. Your dashboard layout, completion rules, jobs and visits stay as they are.",
      [{ text: "Cancel" }, { text: "Reset", onPress: () => save(standard) }],
    );
  }
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={s.stack}>
      <Text accessibilityRole="header" style={s.title}>
        Settings
      </Text>
      {shortcuts}
      {group("ON THIS PHONE", ["launch", "sort", "mode"])}
      {group("NEW VISITS", ["start", "duration"])}
      {group("MOTION & FEEDBACK", ["motion", "vibrate"])}
      <View style={{ gap: 8 }}>
        <Text style={s.tag}>JOB MANAGEMENT</Text>
        <View style={[s.box, { padding: 16, gap: 10 }]}>
          {role === "Owner" ? (
            <>
              <Text style={s.name}>Job completion</Text>
              <Text style={s.body}>
                Choose whether photos and diary notes are required for practice
                jobs.
              </Text>
              <CompletionPanel settingsOnly disabled={busy} changed={changed} />
            </>
          ) : role === "Technician" ? (
            <Text style={s.body}>
              Technician preview · Completion rules are managed in the Owner
              preview.
            </Text>
          ) : role === "error" ? (
            <Pressable
              style={s.line}
              accessibilityRole="button"
              onPress={() => retry((n) => n + 1)}
            >
              <Text style={s.value}>Retry loading completion settings</Text>
            </Pressable>
          ) : (
            <Text style={s.body}>Loading completion settings…</Text>
          )}
        </View>
      </View>
      <Text style={s.body}>
        Changes save automatically on this phone. To rearrange widgets, open
        Home and tap Customise.
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={s.action}
        onPress={reset}
      >
        <Text style={s.value}>Reset personal settings</Text>
      </Pressable>
      {field && (
        <Modal
          visible
          transparent
          animationType={prefs.motion === "Reduced" ? "none" : "fade"}
          onRequestClose={() => {
            if (!busy) select(null);
          }}
        >
          <SafeAreaView style={s.overlay}>
            <View style={s.panel}>
              <Text style={s.heading}>{titles[field]}</Text>
              <Text style={s.body}>{help[field]}</Text>
              <ScrollView contentContainerStyle={s.options}>
                {choices[field].map((value) => {
                  const selected = prefs[field] === value;
                  const invalid =
                    (field === "start" && value + prefs.duration > 1440) ||
                    (field === "duration" && value + prefs.start > 1440);
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{
                        checked: selected,
                        disabled: busy || invalid,
                      }}
                      disabled={busy || invalid}
                      style={({ pressed }) => [
                        s.option,
                        field === "start" && { flexBasis: "30%" },
                        selected && { backgroundColor: mint },
                        invalid && { opacity: 0.4 },
                        pressed && s.press,
                      ]}
                      onPress={() => choose(value)}
                    >
                      <Text
                        style={[
                          s.name,
                          { color: selected ? ink : pale, textAlign: "center" },
                        ]}
                      >
                        {display(field, value)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              {((field === "start" && prefs.duration === 480) ||
                (field === "duration" && prefs.start > 960)) && (
                <Text style={s.body}>Visits must finish by midnight.</Text>
              )}
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={s.action}
                onPress={() => select(null)}
              >
                <Text style={s.value}>{busy ? "Saving…" : "Cancel"}</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </Modal>
      )}
    </ScrollView>
  );
}
const s = StyleSheet.create({
  stack: { paddingHorizontal: 17, paddingBottom: 24, gap: 20 },
  title: { fontSize: 30, color: pale, fontWeight: "800" },
  heading: { fontSize: 23, color: pale, fontWeight: "800" },
  tag: { fontSize: 12, fontWeight: "800", letterSpacing: 1.3, color: mint },
  box: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#25443f",
    backgroundColor: "#112321",
    overflow: "hidden",
  },
  line: {
    minHeight: 60,
    padding: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
  },
  border: { borderTopWidth: 1, borderColor: "#25443f" },
  name: { color: pale, fontSize: 16, fontWeight: "600", flexShrink: 1 },
  value: { color: mint, fontWeight: "700", fontSize: 15 },
  body: { fontSize: 15, lineHeight: 22, color: grey },
  press: { opacity: 0.7 },
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "#000a" },
  panel: {
    padding: 19,
    gap: 14,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: "#112321",
    maxHeight: "95%",
  },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    minHeight: 52,
    padding: 10,
    borderRadius: 15,
    backgroundColor: ink,
    alignItems: "center",
    justifyContent: "center",
    flexGrow: 1,
    flexBasis: "46%",
  },
  action: {
    minHeight: 50,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 15,
    backgroundColor: "#183633",
  },
});
