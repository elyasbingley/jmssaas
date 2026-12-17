import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  Modal,
  ScrollView,
  StyleSheet,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { db } from "./db";
import {
  modes,
  panelState,
  rulesForJobs,
  saveRules,
  completed,
  finish,
  reopen,
} from "./completion";

const mint = "#59e8d3",
  ink = "#071311",
  muted = "#aac2bd",
  gold = "#ffd08a";
function Action({
  label,
  onPress,
  primary = false,
  disabled = false,
  choice = false,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected: choice ? primary : undefined }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.action,
        primary && { backgroundColor: mint },
        (pressed || disabled) && { opacity: 0.55 },
      ]}
    >
      <Text
        style={{
          color: primary ? ink : mint,
          fontWeight: "700",
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function CompletionPanel({
  job,
  settingsOnly = false,
  changed,
  disabled,
  counts,
  pending,
  draft,
  photo,
  note,
}) {
  const [rules, setRules] = useState(null),
    [edit, setEdit] = useState(null),
    [done, setDone] = useState(false);
  const [page, setPage] = useState(null),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const lock = useRef(false);
  async function refresh() {
    try {
      const current = await rulesForJobs(db);
      if (!settingsOnly) setDone((await completed(db)).includes(job));
      setRules(current);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  if (failed)
    return <Action label="Reload completion checks" onPress={refresh} />;
  if (!rules) return null;
  const { blocked, warn, settings, visible } = panelState(
    settingsOnly,
    page,
    rules,
    counts,
  );
  const close = () => {
    if (!lock.current) setPage(null);
  };
  const go = (fn) => {
    if (!lock.current) {
      close();
      requestAnimationFrame(fn);
    }
  };
  async function apply() {
    if (!visible || lock.current || (!settings && !done && blocked)) return;
    lock.current = true;
    setBusy(true);
    try {
      if (settings) {
        await saveRules(db, edit);
        changed?.();
      } else if (done) await reopen(db, job);
      else await finish(db, job, warn);
      setPage(null);
    } catch {
      Alert.alert("Couldn’t save", "Check the job and try again.");
      setPage(null);
    } finally {
      await refresh();
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <View
      style={{
        gap: 8,
        borderTopWidth: 1,
        borderColor: "#284440",
        paddingTop: 10,
      }}
    >
      <View style={s.row}>
        {!settingsOnly ? (
          <Text style={[s.kicker, { color: done ? mint : muted }]}>
            {done ? "✓ COMPLETED" : "COMPLETION"}
          </Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={disabled || busy}
            style={{ minHeight: 48, justifyContent: "center" }}
            onPress={() => {
              setEdit(rules);
              setPage("settings");
            }}
          >
            <Text style={{ color: mint, fontWeight: "600" }}>
              Completion settings
            </Text>
          </Pressable>
        )}
      </View>
      {!settingsOnly && (
        <Action
          disabled={disabled || busy}
          label={done ? "Reopen job" : "Complete job"}
          onPress={() => setPage("check")}
        />
      )}
      {visible && (
        <Modal
          visible={true}
          transparent
          animationType="fade"
          onRequestClose={close}
        >
          <SafeAreaView
            style={{
              flex: 1,
              justifyContent: "flex-end",
              backgroundColor: "#000a",
            }}
          >
            <View style={s.panel}>
              <ScrollView contentContainerStyle={{ gap: 18 }}>
                <Text style={s.kicker}>
                  {settings ? "PRACTICE  /  ALL JOBS" : job + "  /  PRACTICE"}
                </Text>
                <Text accessibilityRole="header" style={s.title}>
                  {settings
                    ? "Completion settings"
                    : done
                      ? "Reopen this job?"
                      : "Ready to finish?"}
                </Text>
                {settings ? (
                  <>
                    <Text style={s.body}>
                      Applies to all practice jobs on this phone. Completed jobs
                      stay complete.
                    </Text>
                    {["photos", "notes"].map((k) => (
                      <View key={k} style={{ gap: 10 }}>
                        <Text style={s.label}>
                          {k === "photos" ? "Job photos" : "Diary notes"}
                        </Text>
                        <View style={s.row}>
                          {modes.map((mode) => (
                            <Action
                              key={mode}
                              label={mode}
                              choice
                              primary={edit[k] === mode}
                              disabled={busy}
                              onPress={() => setEdit({ ...edit, [k]: mode })}
                            />
                          ))}
                        </View>
                      </View>
                    ))}
                    <Text style={s.body}>
                      Optional lets you finish without a reminder. Remind asks
                      before you skip. Required needs at least one saved item.
                    </Text>
                  </>
                ) : done ? (
                  <Text style={s.body}>
                    All photos, folders and diary entries will stay on this job.
                    Current rules apply when you finish again.
                  </Text>
                ) : (
                  <>
                    {["photos", "notes"].map((k) => (
                      <View key={k} style={s.card}>
                        <View style={s.row}>
                          <Text style={s.label}>
                            {k === "photos" ? "Photos" : "Notes"} · {counts[k]}{" "}
                            saved
                          </Text>
                          <Text
                            style={{
                              paddingHorizontal: 8,
                              flexShrink: 1,
                              fontWeight: "700",
                              color: counts[k]
                                ? mint
                                : rules[k] === "Optional"
                                  ? muted
                                  : rules[k] === "Required"
                                    ? "#ff9187"
                                    : gold,
                            }}
                          >
                            {counts[k]
                              ? "✓ Saved"
                              : rules[k] === "Remind"
                                ? "Recommended"
                                : rules[k]}
                          </Text>
                        </View>
                        {k === "photos" && pending > 0 && (
                          <Text style={s.body}>
                            {pending} still in Review. Only photos saved to the
                            gallery count.
                          </Text>
                        )}
                        {k === "notes" && draft && (
                          <Text style={s.body}>
                            Your draft hasn’t been saved.
                          </Text>
                        )}
                        {(!counts[k] ||
                          (k === "photos" ? pending > 0 : draft)) && (
                          <Action
                            disabled={busy}
                            label={
                              k === "photos"
                                ? pending
                                  ? "Review photos"
                                  : "Add photo"
                                : draft
                                  ? "Resume note"
                                  : "Add note"
                            }
                            onPress={() => go(k === "photos" ? photo : note)}
                          />
                        )}
                      </View>
                    ))}
                    {blocked ? (
                      <Text style={[s.body, { color: gold }]}>
                        Save at least one of each required item to finish.
                      </Text>
                    ) : warn ? (
                      <Text style={[s.body, { color: gold }]}>
                        No{" "}
                        {["photos", "notes"]
                          .filter((k) => !counts[k] && rules[k] === "Remind")
                          .join(" or ")}{" "}
                        saved. Finish anyway?
                      </Text>
                    ) : null}
                  </>
                )}
                {(settings || done || !blocked) && (
                  <Action
                    primary
                    disabled={busy}
                    label={
                      settings
                        ? "Save settings"
                        : done
                          ? "Confirm reopen"
                          : warn
                            ? "Finish anyway"
                            : "Confirm completion"
                    }
                    onPress={apply}
                  />
                )}
                <Action label="Cancel" disabled={busy} onPress={close} />
              </ScrollView>
            </View>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  panel: {
    backgroundColor: "#112321",
    padding: 22,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    maxHeight: "100%",
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  action: {
    minHeight: 48,
    flexGrow: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#32635c",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ink,
  },
  card: { padding: 14, gap: 12, backgroundColor: ink, borderRadius: 16 },
  kicker: { fontWeight: "700", fontSize: 12, letterSpacing: 1, color: mint },
  title: { fontWeight: "700", fontSize: 24, color: "#eef8f6" },
  body: { color: muted, fontSize: 16, lineHeight: 23 },
  label: { color: "#eef8f6", fontSize: 16, fontWeight: "700" },
});
