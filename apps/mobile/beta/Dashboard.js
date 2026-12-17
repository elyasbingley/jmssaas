import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  Modal,
  StyleSheet,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { db } from "./db";
import { contact } from "./store";
import {
  labels,
  defaults,
  loadHome,
  saveHome,
  adjust,
  visits,
} from "./homeLayout";
const mint = "#59e8d3",
  ink = "#071311",
  pale = "#eef8f6",
  grey = "#aac2bd",
  gold = "#ffd08a";
function Button({ title, press, active, disabled, hint, wide }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || title}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={press}
      style={({ pressed }) => [
        s.btn,
        wide && { flexGrow: 1 },
        active && { backgroundColor: mint },
        disabled && { opacity: 0.4 },
        pressed && s.down,
      ]}
    >
      <Text
        style={{
          fontSize: 15,
          fontWeight: "700",
          textAlign: "center",
          color: active ? ink : mint,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
function Editor({ role, initial, close, save, busy }) {
  const [list, setList] = useState(initial);
  const hidden = defaults[role].filter((k) => !list.includes(k));
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) close();
      }}
    >
      <SafeAreaView style={s.shade}>
        <View style={s.panel}>
          <Text style={s.tag}>{role.toUpperCase()} VIEW</Text>
          <Text style={s.title}>Customise Home</Text>
          <ScrollView contentContainerStyle={{ gap: 10 }}>
            {[...list, ...hidden].map((key, i) => {
              const shown = list.includes(key);
              const move = (step) => setList((old) => adjust(old, key, step));
              return (
                <View key={key} style={s.control}>
                  <Text style={[s.label, { flexGrow: 1 }]}>{labels[key]}</Text>
                  <View style={s.row}>
                    {shown && (
                      <>
                        <Button
                          title="↑"
                          hint={"Move " + labels[key] + " up"}
                          disabled={busy || !i}
                          press={() => move(-1)}
                        />
                        <Button
                          title="↓"
                          hint={"Move " + labels[key] + " down"}
                          disabled={busy || i === list.length - 1}
                          press={() => move(1)}
                        />
                      </>
                    )}
                    <Button
                      title={shown ? "Hide" : "Show"}
                      hint={(shown ? "Hide " : "Show ") + labels[key]}
                      disabled={busy || (shown && list.length === 1)}
                      press={() => move(0)}
                    />
                  </View>
                </View>
              );
            })}
            <Button
              title="Reset to default"
              disabled={busy}
              press={() => setList(defaults[role])}
            />
          </ScrollView>
          <View style={s.row}>
            <Button title="Cancel" wide disabled={busy} press={close} />
            <Button
              wide
              active
              title="Save layout"
              disabled={busy}
              press={() => save(list)}
            />
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
export function Dashboard({
  jobs,desk,
  open,
  notes,
  photos,
  queue,
  drafts,
  openContact,
}) {
  const [home, setHome] = useState(null),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0),
    [editing, edit] = useState(false),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let alive = true;
    loadHome(db)
      .then((data) => {
        if (alive) setHome(data);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);
  if (failed)
    return (
      <View style={s.stack}>
        <Text style={s.body}>Couldn’t load your dashboard.</Text>
        <Button
          title="Try again"
          press={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        />
      </View>
    );
  if (!home) return <Text style={s.body}>Opening your day…</Text>;
  const { layout, done } = home,
    role = layout.role;
  async function persist(change) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const updated = await saveHome(db, { ...layout, ...change });
      setHome({ ...home, layout: updated });desk.setRole(updated.role);
      edit(false);
    } catch {
      Alert.alert(
        "Couldn’t save your layout",
        "Your previous layout is still available.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const date = new Date(),
    { rows, next, finished } = visits(date, role==="Owner"?jobs:jobs.filter(j=>j.worker===role), done);
  const count = (items, j) => items.filter((item) => item.job === j.id).length;
  const pending = jobs.filter((j) => count(queue, j) || drafts[j.id]?.trim());
  function line(j, heading, detail, rowKey) {
    return (
      <Pressable
        key={rowKey ?? j.id + heading}
        accessibilityRole="button"
        onPress={() => open(j.id)}
        style={({ pressed }) => [s.item, pressed && s.down]}
      >
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.label}>{heading}</Text>
          <Text style={s.body}>{detail}</Text>
        </View>
        <Text style={s.arrow}>›</Text>
      </Pressable>
    );
  }
  function widget(key) {
    if (key === "next") {
      if (!next)
        return (
          <View style={s.card}>
            <Text style={s.label}>No upcoming visits</Text>
            <Text style={s.body}>Open Calendar to book a visit.</Text>
          </View>
        );
      const { job, time, when } = next,
        info = contact(job);
      return (
        <View style={[s.card, s.hero]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => open(job.id)}
            style={({ pressed }) => [s.heroBody, pressed && s.down]}
          >
            <Text style={s.tag}>
              NEXT VISIT / {when.toUpperCase()} · {time}
            </Text>
            <Text style={s.headline}>{info.title}</Text>
            <Text style={s.label}>
              {job.client} · {job.suburb}
            </Text>
            <Text style={s.body}>{info.address}</Text>
            <Text style={[s.label, { color: mint }]}>Open {job.id} →</Text>
          </Pressable>
          <View style={s.row}>
            <Button disabled={!info.phone} wide title="Call" press={() => openContact(info, true)} />
            <Button
              wide
              title="Navigate"
              active
              press={() => openContact(info, false)}
            />
          </View>
        </View>
      );
    }
    if (key === "business" && role === "Owner")
      return (
        <View style={s.card}>
          <View style={s.split}>
            <Text style={s.label}>Business overview</Text>
            <Text style={[s.tag, { color: gold }]}>SAMPLE</Text>
          </View>
          <Text style={s.body}>Revenue this month</Text>
          <Text style={s.amount}>$18,450</Text>
          <View style={s.row}>
            {[
              ["Open quotes", "4", "$6,320"],
              ["Unpaid invoices", "3", "$2,780"],
            ].map(([title, n, value]) => (
              <View key={title} style={s.metric}>
                <Text style={s.body}>
                  {title} · {n}
                </Text>
                <Text style={s.value}>{value}</Text>
              </View>
            ))}
          </View>
        </View>
      );
    if (key === "today")
      return (
        <View style={s.card}>
          <View style={s.split}>
            <Text style={s.label}>Today’s schedule</Text>
            <Text style={s.tag}>
              {finished}/{rows.length} DONE
            </Text>
          </View>
          <View style={s.row}>
            {rows.map((r) => (
              <View
                key={r.id ?? r.job.id}
                style={{
                  flex: 1,
                  height: 5,
                  borderRadius: 4,
                  backgroundColor: r.finished ? mint : "#30504b",
                }}
              />
            ))}
          </View>
          {!rows.length && <Text style={s.body}>No visits booked today.</Text>}
          {rows.map(({ job, time, finished, id }) =>
            line(
              job,
              time + "   ·   " + job.suburb + (finished ? "   ✓" : ""),
              contact(job).title + " · " + job.client,
              id,
            ),
          )}
        </View>
      );
    if (key === "pending")
      return (
        <View style={s.card}>
          <Text style={s.label}>Unfinished entries</Text>
          {!pending.length && (
            <Text style={s.body}>
              No draft notes or photos waiting for review.
            </Text>
          )}
          {pending.map((j) =>
            line(
              j,
              j.id + " · " + j.client,
              [
                drafts[j.id]?.trim() ? "Draft note" : "",
                count(queue, j) ? count(queue, j) + " in review" : "",
              ]
                .filter(Boolean)
                .join(" · "),
            ),
          )}
        </View>
      );
    if (key === "jobs")
      return (
        <View style={s.card}>
          <Text style={s.label}>Practice jobs</Text>
          {jobs.map((j) =>
            line(
              j,
              j.id + " · " + j.client + (done.includes(j.id) ? "   ✓" : ""),
              j.suburb +
                " · Photos " +
                count(photos, j) +
                " · Notes " +
                count(notes, j),
            ),
          )}
        </View>
      );
    return null;
  }
  return (
    <ScrollView contentContainerStyle={s.stack} style={{ flex: 1 }}>
      <View style={s.split}>
        <View style={{ gap: 4 }}>
          <Text style={s.tag}>
            {date
              .toLocaleDateString("en-AU", {
                weekday: "short",
                day: "numeric",
                month: "short",
              })
              .toUpperCase()}
          </Text>
          <Text style={s.title} accessibilityRole="header">
            Your day
          </Text>
        </View>
        <Button title="Customise" disabled={busy} press={() => edit(true)} />
      </View>
      <View style={s.row}>
        {Object.keys(defaults).map((r) => (
          <Button
            key={r}
            wide
            title={r}
            active={role === r}
            disabled={busy}
            press={() => {
              if (role !== r) persist({ role: r });
            }}
          />
        ))}
      </View>
      <View style={s.row}>
        <Button wide active title={desk.local["clock"+role]?"Clock off · "+new Date(desk.local["clock"+role]).toLocaleTimeString("en-AU",{hour:"numeric",minute:"2-digit"}):"Clock on"} press={()=>desk.local["clock"+role]?Alert.alert("Clock off?","This ends your shift and the current activity.",[{text:"Cancel"},{text:"Clock off",onPress:()=>desk.clock()}]):desk.clock()}/>
        <Button title="Timesheet" press={()=>desk.show("My Timesheet")}/>
      </View>
      {desk.local["activity"+role]?.job&&<Button title={"Stop job · "+desk.local["activity"+role].job} active press={()=>desk.clock("Job",desk.local["activity"+role].job)}/>}
      {!!desk.local["clock"+role]&&<View style={s.row}>
        {["Travel","Break","Admin"].map(name=>{
          const active=desk.local["activity"+role]?.name===name;
          return <Button key={name} title={active?"Stop "+name.toLowerCase():name} active={active} press={()=>desk.clock(name)}/>;
        })}
      </View>}
      {layout[role].map((key) => (
        <React.Fragment key={key}>{widget(key)}</React.Fragment>
      ))}
      <Text style={s.body}>
        Practice only. Visits and figures are examples. Layouts are saved on
        this phone.
      </Text>
      {editing && (
        <Editor
          role={role}
          initial={layout[role]}
          busy={busy}
          close={() => edit(false)}
          save={(list) => persist({ [role]: list })}
        />
      )}
    </ScrollView>
  );
}
const row = {
  flexDirection: "row",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 8,
};
const s = StyleSheet.create({
  row,
  split: { ...row, justifyContent: "space-between" },
  stack: { paddingHorizontal: 17, paddingTop: 6, paddingBottom: 26, gap: 14 },
  card: {
    padding: 18,
    gap: 12,
    backgroundColor: "#112321",
    borderWidth: 1,
    borderColor: "#24403c",
    borderRadius: 22,
  },
  hero: { backgroundColor: "#103732", borderColor: "#31746b" },
  heroBody: { gap: 9, paddingBottom: 3 },
  tag: { color: mint, fontSize: 12, fontWeight: "800", letterSpacing: 1.1 },
  label: { color: pale, fontSize: 17, fontWeight: "700", flexShrink: 1 },
  title: { color: pale, fontSize: 32, fontWeight: "800", letterSpacing: -1 },
  headline: {
    color: pale,
    fontSize: 25,
    fontWeight: "800",
    letterSpacing: -0.6,
  },
  body: { color: grey, fontSize: 15, lineHeight: 21 },
  amount: { color: mint, fontSize: 31, fontWeight: "800", marginTop: -9 },
  value: { color: pale, fontSize: 21, fontWeight: "700" },
  metric: {
    minWidth: 118,
    flexGrow: 1,
    flexBasis: 120,
    padding: 11,
    borderRadius: 14,
    backgroundColor: ink,
    gap: 5,
  },
  arrow: { fontSize: 25, color: mint },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderColor: "#24403c",
    paddingTop: 12,
    minHeight: 56,
  },
  btn: {
    minHeight: 48,
    minWidth: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 16,
    backgroundColor: "#1e423e",
  },
  down: { opacity: 0.72 },
  shade: { flex: 1, backgroundColor: "#000a", justifyContent: "flex-end" },
  panel: {
    backgroundColor: "#102522",
    padding: 18,
    gap: 14,
    maxHeight: "100%",
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
  },
  control: {
    ...row,
    justifyContent: "space-between",
    backgroundColor: ink,
    padding: 10,
    borderRadius: 14,
  },
});
