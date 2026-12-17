import { Dashboard } from "./Dashboard";
import React from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { CompletionPanel } from "./CompletionPanel";
import { contact } from "./store";
import { tabs, practiceAgenda } from "./routes";
const mint = "#59e8d3",
  ink = "#071311",
  grey = "#aac2bd",
  pale = "#eef8f6";
const icons = {
  Home: "M3 10L12 3L21 10V21H15V14H9V21H3Z",
  Jobs: "M3 7H21V20H3ZM8 7V4H16V7M3 12H21M12 11V14",
  Add: "M5 12H19M12 5V19",
  Calendar: "M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7M8 15H10M14 15H16",
  More: "M5 12H5.3M12 12H12.3M19 12H19.3",
};
export function Navigation({ active, go, disabled }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 350 || fontScale > 1.25;
  return (
    <View style={s.bar}>
      {tabs.map((name) => {
        const plus = name === "Add",
          selected = name === active;
        const color = plus ? ink : selected ? mint : grey;
        return (
          <Pressable
            key={name}
            accessibilityRole={plus ? "button" : "tab"}
            accessibilityLabel={plus ? "Quick actions" : name}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => go(name)}
            style={({ pressed }) => [
              s.tab,
              selected && s.selected,
              pressed && s.press,
            ]}
          >
            <View style={plus ? s.add : null}>
              <Svg
                width={plus ? 28 : 23}
                height={plus ? 28 : 23}
                viewBox="0 0 24 24"
              >
                <Path
                  d={icons[name]}
                  stroke={color}
                  fill="none"
                  strokeWidth={name === "More" ? 3.4 : 2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            {!plus && !compact && (
              <Text
                style={{
                  fontSize: 11,
                  color,
                  fontWeight: "700",
                  paddingHorizontal: 2,
                }}
              >
                {name}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
export function Overview({
  tab,
  jobs,
  openContact,
  open,
  notes,
  photos,
  queue,
  drafts,
  changed,
}) {
  const [day, setDay] = React.useState(0);
  if (tab === "Home")
    return (
      <Dashboard
        {...{ jobs, open, notes, photos, queue, drafts, openContact }}
      />
    );
  const days = practiceAgenda(new Date(), jobs);
  const rows = days[day].jobs;
  return (
    <ScrollView key={tab} style={{ flex: 1 }} contentContainerStyle={s.stack}>
      <Text style={s.tag}>
        {tab === "More" ? "JMS BETA" : "SAMPLE SCHEDULE"}
      </Text>
      <Text accessibilityRole="header" style={s.title}>
        {tab === "More" ? "Settings" : "Calendar"}
      </Text>
      {tab === "More" ? (
        <View style={s.card}>
          <Text style={s.heading}>Job management</Text>
          <Text style={s.body}>
            Choose which photos and notes you need before completing a practice
            job.
          </Text>
          <CompletionPanel settingsOnly changed={changed} />
          <Text style={s.body}>
            Practice data stays on this phone. Company settings and live jobs
            are unchanged.
          </Text>
        </View>
      ) : (
        <>
          <View style={s.card}>
            <View style={s.line}>
              {days.map((d, i) => (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityState={{ selected: i === day }}
                  style={[s.day, i === day && s.selected]}
                  onPress={() => setDay(i)}
                >
                  <Text style={[s.body, i === day && { color: mint }]}>
                    {i === 0 ? "Today" : d.weekday}
                  </Text>
                  <Text style={s.heading}>{d.date}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={s.body}>Example visits for navigation practice.</Text>
          </View>
          {rows.map((j, i) => {
            return (
              <Pressable
                key={j.id}
                accessibilityRole="button"
                onPress={() => open(j.id)}
                style={({ pressed }) => [s.card, pressed && s.press]}
              >
                <Text style={s.tag}>
                  {["8:00 AM", "11:00 AM", "2:00 PM"][i] + "   /   "}
                  {j.id} • {j.suburb}
                </Text>
                <Text style={s.heading}>{contact(j).title}</Text>
                <Text style={s.body}>
                  {j.client} · {j.stage}
                </Text>
              </Pressable>
            );
          })}
          {!rows.length && (
            <Text style={s.body}>No practice visits scheduled.</Text>
          )}
        </>
      )}
    </ScrollView>
  );
}
export function Quick({ jobs, job, waiting, draft, close, choose }) {
  const [picking, pick] = React.useState(false);
  return (
    <View style={s.scrim}>
      <Pressable
        style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
        accessibilityLabel="Dismiss"
        accessibilityRole="button"
        onPress={close}
      />
      <View style={s.card}>
        <ScrollView contentContainerStyle={{ gap: 12 }}>
          <Text style={s.tag}>QUICK ACTIONS / {job.id}</Text>
          <Text style={s.heading}>
            {job.client} · {job.suburb}
          </Text>
          {(picking
            ? [
                ...jobs.map((j) => [j.id + " · " + j.client, j.id]),
                ["Cancel", "close"],
              ]
            : [
                [waiting ? "Review photos" : "Add photo", "photo"],
                [draft ? "Resume note" : "Add note", "note"],
                ["Choose another job", "Home"],
                ["Cancel", "close"],
              ]
          ).map(([label, key]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              style={({ pressed }) => [s.option, pressed && s.press]}
              onPress={() => (key === "Home" ? pick(true) : choose(key))}
            >
              <Text
                style={{
                  fontWeight: "700",
                  color: key === "close" ? grey : mint,
                  fontSize: 16,
                }}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 12,
    marginBottom: 8,
    marginTop: 5,
    padding: 5,
    backgroundColor: "#112724",
    borderRadius: 36,
    borderWidth: 1,
    borderColor: "#2b514b",
    elevation: 8,
  },
  tab: {
    flex: 1,
    minHeight: 54,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  selected: { backgroundColor: "#204540" },
  press: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  add: {
    backgroundColor: mint,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  stack: { gap: 14, paddingHorizontal: 18, paddingBottom: 22, paddingTop: 10 },
  card: {
    backgroundColor: "#112321",
    borderRadius: 22,
    padding: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: "#24403c",
  },
  focus: { backgroundColor: "#143833", borderColor: "#347569" },
  tag: { fontSize: 12, color: mint, fontWeight: "700", letterSpacing: 1.3 },
  title: { fontSize: 32, fontWeight: "800", color: pale },
  heading: { fontSize: 19, fontWeight: "700", color: pale },
  body: { fontSize: 15, lineHeight: 22, color: grey },
  line: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  day: {
    flexGrow: 1,
    gap: 5,
    backgroundColor: ink,
    borderRadius: 15,
    alignItems: "center",
    padding: 10,
  },
  option: {
    minHeight: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ink,
  },
  scrim: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#000a",
    justifyContent: "flex-end",
    padding: 14,
    zIndex: 20,
  },
});
