import {Directory} from "../components/FieldUI";
import {groups} from "./field";
import { listDefaults } from "./preferences";
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  ScrollView,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  Keyboard,
} from "react-native";
import { sorts, listRows, categories } from "./jobListModel";
import { completed } from "./completion";
import { db } from "./db";
const mint = "#59e8d3",
  pale = "#eef8f6",
  grey = "#aac2bd",
  ink = "#071311";
function Chip({ title, active, press, hint }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || title}
      accessibilityState={{ selected: !!active }}
      onPress={press}
      style={({ pressed }) => [s.chip, active && s.active, pressed && s.down]}
    >
      <Text
        style={{
          color: active ? ink : mint,
          fontSize: 14,
          fontWeight: "700",
          flexShrink: 1,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function JobList({
  prefs,role,create,
  jobs,
  open,
  filters,
  setFilters,
  offset,
  queue,
  drafts,
}) {
  const initial = listDefaults(prefs);
  const scroll = useRef(null),
    restored = useRef(false);
  const [picker, pick] = useState(null),
    [done, setDone] = useState(null),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let alive = true;
    completed(db)
      .then((items) => {
        if (alive) setDone(items);
      })
      .catch(() => {
        if (alive) fail(true);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);
  function toggle(key) {
    Keyboard.dismiss();
    restored.current = false;
    pick(picker === key ? null : key);
  }
  function update(change) {
    pick(null);
    offset.current = 0;
    scroll.current?.scrollTo({ y: 0, animated: false });
    setFilters({ ...filters, ...change });
  }
  const options = {
    category: [initial.category, ...new Set(Object.values(categories)), "General"],
    stage: [initial.stage, ...new Set(jobs.map((j) => j.stage)), "Completed"],
    sort: sorts,
  };
  const grouped=groups(jobs,done||[],role);
  if(!filters.scope)return <ScrollView contentContainerStyle={{paddingHorizontal:16,paddingBottom:24}}>
    <View style={s.split}><Text style={s.title}>Jobs</Text><Chip title="＋" hint="New job" active press={create}/></View>
    {failed?<Chip title="Retry" press={()=>{fail(false);retry(n=>n+1)}}/>:done?
    <Directory today={grouped.today.length} mine={grouped.mine.length} total={jobs.length}
      stages={Object.keys(grouped).slice(3).map(name=>({name,id:name,count:grouped[name].length}))}
      select={scope=>{offset.current=0;setFilters({...initial,scope,sort:scope==="all"?"Job number":"Scheduled"})}}/>:<Text style={s.body}>Loading stages…</Text>}
  </ScrollView>;
  const rows = listRows(grouped[filters.scope]||[], done || [], filters);
  const filtered = Object.keys(initial).some((k) => filters[k] !== initial[k]);
  return (
    <View style={{ flex: 1, paddingHorizontal: 16, gap: 10 }}>
      <View style={s.split}>
        <Chip title="‹ Jobs" press={()=>{pick(null);setFilters(initial)}}/>
        <Text style={s.body}>
          {done ? rows.length + " of " + jobs.length : ""}
        </Text>
        {filtered && <Chip title="Reset" press={() => update({...initial,sort:filters.scope==="all"?"Job number":initial.sort})} />}
        <Chip
          title={"Sort · " + filters.sort + "  ⌄"}
          active={picker === "sort"}
          press={() => toggle("sort")}
        />
      </View>
      <Text style={s.name}>{{today:"Today",mine:"My Schedule",all:"All Jobs"}[filters.scope]||filters.scope}</Text>
      <View style={s.search}>
        <TextInput
          accessibilityLabel="Search jobs"
          value={filters.query}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Job, client, address or phone"
          placeholderTextColor={grey}
          style={s.input}
          onChangeText={(query) => update({ query })}
          returnKeyType="search"
        />
        {!!filters.query && (
          <Chip
            title="×"
            hint="Clear search"
            press={() => update({ query: "" })}
          />
        )}
      </View>
      <View style={s.row}>
        {["category", "stage"].map((key) => (
          <Chip
            key={key}
            title={filters[key] + "  ⌄"}
            active={picker === key || filters[key] !== initial[key]}
            press={() => toggle(key)}
          />
        ))}
      </View>

      {picker ? (
        <ScrollView
          key="options"
          contentContainerStyle={{ gap: 8, paddingBottom: 18 }}
        >
          {options[picker].map((value) => (
            <Chip
              key={value}
              active={filters[picker] === value}
              title={value}
              press={() => update({ [picker]: value })}
            />
          ))}
        </ScrollView>
      ) : failed ? (
        <Chip
          title="Retry loading jobs"
          press={() => {
            fail(false);
            retry((a) => a + 1);
          }}
        />
      ) : !done ? (
        <Text style={s.body}>Opening jobs…</Text>
      ) : (
        <ScrollView
          key="results"
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ gap: 12, paddingBottom: 18 }}
          onContentSizeChange={() => {
            if (!restored.current) {
              restored.current = true;
              scroll.current?.scrollTo({ y: offset.current, animated: false });
            }
          }}
          onScroll={(e) => {
            if (restored.current)
              offset.current = Math.max(0, e.nativeEvent.contentOffset.y);
          }}
          scrollEventThrottle={16}
        >
          {!rows.length && (
            <View style={s.card}>
              <Text style={s.name}>No matching jobs</Text>
              <Text style={s.body}>Try another name or clear the filters.</Text>
              <Chip title="Show all jobs" press={() => update(initial)} />
            </View>
          )}
          {rows.map(({ job, title, category, stage, visit }) => {
            const waiting = queue.filter((p) => p.job === job.id).length;
            const extra = [
              drafts[job.id]?.trim() ? "Draft note" : "",
              waiting ? waiting + " in review" : "",
            ]
              .filter(Boolean)
              .join(" · ");
            const color =
              stage === "Completed"
                ? mint
                : stage === "Quote request"
                  ? "#ffd08a"
                  : stage === "Inspection"
                    ? "#b6c9ff"
                    : pale;
            return (
              <Pressable
                key={job.id}
                accessibilityRole="button"
                onPress={() => {
                  Keyboard.dismiss();
                  open(job.id);
                }}
                style={({ pressed }) => [s.card, pressed && s.down]}
              >
                <View style={s.split}>
                  <Text style={s.code}>{job.id}</Text>
                  <Text style={s.body}>{visit}</Text>
                </View>
                <Text style={s.name}>{title} ›</Text>
                <Text style={s.client}>
                  {job.client} · {job.suburb}
                </Text>
                <View style={s.row}>
                  <Text style={s.tag}>{category}</Text>
                  <Text
                    style={[s.tag, { color, backgroundColor: color + "16" }]}
                  >
                    {stage}
                  </Text>
                </View>
                {!!extra && <Text style={s.code}>{extra}</Text>}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}
const row = {
  flexDirection: "row",
  alignItems: "center",
  gap: 8,
  flexWrap: "wrap",
};
const s = StyleSheet.create({
  row,
  split: { ...row, justifyContent: "space-between", minHeight: 48 },
  title: { fontSize: 30, fontWeight: "800", color: pale },
  search: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#102522",
    borderRadius: 16,
    paddingHorizontal: 12,
    borderColor: "#30504b",
    borderWidth: 1,
  },
  input: { flex: 1, minHeight: 52, color: pale, fontSize: 16 },
  chip: {
    backgroundColor: "#193633",
    paddingHorizontal: 13,
    minHeight: 48,
    justifyContent: "center",
    borderRadius: 16,
    flexShrink: 1,
  },
  active: { backgroundColor: mint },
  body: { color: grey, fontSize: 14 },
  card: {
    backgroundColor: "#112321",
    borderRadius: 21,
    borderWidth: 1,
    borderColor: "#24403c",
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 4,
    gap: 7,
  },
  code: { fontSize: 14, fontWeight: "700", color: mint },
  name: { fontSize: 20, fontWeight: "700", color: pale },
  client: { color: "#d0e3df", fontSize: 16 },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontWeight: "600",
    color: grey,
    fontSize: 13,
    backgroundColor: ink,
    borderRadius: 12,
  },
  down: { opacity: 0.7 },
});
