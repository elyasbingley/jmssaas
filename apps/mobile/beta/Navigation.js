import React from "react";
import {View,Text,Pressable,ScrollView,StyleSheet} from "react-native";
const mint="#59e8d3",ink="#071311",grey="#aac2bd",pale="#eef8f6";
export function Quick({actions,close,choose}) {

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
          <Text style={s.tag}>QUICK ACTIONS</Text>
          {[...actions,"Cancel"].map(key=> (
            <Pressable
              key={key}
              accessibilityRole="button"
              style={({ pressed }) => [s.option, pressed && s.press]}
              onPress={() => (key==="Cancel"?close():choose(key))}
            >
              <Text
                style={{
                  fontWeight: "700",
                  color: key === "Cancel" ? grey : mint,
                  fontSize: 16,
                }}
              >
                {["Job","Task","Note","Client","Quote","Invoice"].includes(key)?"New "+key:key}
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
