import {AgendaFilter} from "../components/Daybook";
import { visitDefaults, choices } from "./preferences";
import React, { useState, useRef } from "react";
import {
  View,TextInput,
  Text,
  ScrollView,
  Modal,
  Pressable,
  StyleSheet,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { contact } from "./store";
import { db } from "./db";
import {
  key,
  local,
  shift,
  month,
  range,
  label,
  clock,
  timeline,
  conflicts,
  writeVisit,writeEvent,events,byDate,
} from "./schedule";
const mint = "#59e8d3",
  ink = "#071311",
  pale = "#eef8f6",
  grey = "#aac2bd",
  gold = "#ffd08a";
const modes = choices.mode;
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function Tap({ title, press, active, disabled, hint, wide }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || title}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      onPress={press}
      style={({ pressed }) => [
        s.btn,
        active && { backgroundColor: mint },
        wide && { flexGrow: 1 },
        pressed && s.down,
        disabled && { opacity: 0.4 },
      ]}
    >
      <Text
        style={{
          fontWeight: "700",
          color: active ? ink : mint,
          textAlign: "center",
          fontSize: 14,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
function Dates({ day, mode, rows, pick }) {
  const dates = range(day, mode);
  return (
    <View>
      {Array.from({ length: dates.length / 7 }, (_, week) => (
        <View key={week} style={{ flexDirection: "row" }}>
          {dates.slice(week * 7, week * 7 + 7).map((date, i) => {
            const selected = date === day,
              marked = rows.some((r) => r.day === date);
            return (
              <Pressable
                accessibilityRole="button"
                key={date}
                accessibilityLabel={label(date) + (marked ? ", booked" : "")}
                accessibilityState={{ selected }}
                onPress={() => pick(date)}
                style={({ pressed }) => [
                  s.date,
                  selected && { backgroundColor: mint },
                  pressed && s.down,
                ]}
              >
                {week === 0 && (
                  <Text style={{ fontSize: 11, color: selected ? ink : grey }}>
                    {days[i]}
                  </Text>
                )}
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "700",
                    color: selected
                      ? ink
                      : date === key()
                        ? mint
                        : mode === "Month" &&
                            day.slice(0, 7) !== date.slice(0, 7)
                          ? "#82958e"
                          : pale,
                  }}
                >
                  {Number(date.slice(-2))}
                </Text>
                <View
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: marked
                      ? selected
                        ? ink
                        : mint
                      : "transparent",
                  }}
                />
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
function Period({ day, mode, pick }) {
  const move = (n) =>
    pick(
      mode === "Month" || mode === "Year"
        ? month(day, n * (mode === "Year" ? 12 : 1))
        : shift(day, n * (mode === "Week" ? 7 : 1)),
    );
  return (
    <View style={s.split}>
      <Tap title="‹" hint={"Previous " + mode} press={() => move(-1)} />
      <Text style={s.title}>
        {mode === "Year"
          ? day.slice(0, 4)
          : mode === "Day"
            ? label(day)
            : local(day).toLocaleDateString("en-AU", {
                month: "long",
                year: "numeric",
              })}
      </Text>
      <Tap title="›" hint={"Next " + mode} press={() => move(1)} />
    </View>
  );
}
function Step({ title, value, minus, plus }) {
  return (
    <View style={s.split}>
      <Text style={s.body}>{title}</Text>
      <View style={s.row}>
        <Tap
          title="−"
          hint={"Decrease " + title}
          disabled={!minus}
          press={minus}
        />
        <Text style={s.name}>{value}</Text>
        <Tap
          title="+"
          hint={"Increase " + title}
          disabled={!plus}
          press={plus}
        />
      </View>
    </View>
  );
}
export function Editor({ jobs, entries=[], initial, rows, close, commit }) {
  const [v, set] = useState(initial),
    [busy, working] = useState(false),
    [dates, showDates] = useState(false),
    lock = useRef(false);
  const update = (patch) => set((old) => ({ ...old, ...patch }));
  const clashes = conflicts(rows, v),
    valid = (!v.event||v.title.trim().length>0)&&v.start + v.duration <= 1440;
  async function save(remove) {
    if (lock.current) return;
    lock.current = true;
    working(true);
    try {
      const id = await (v.event?writeEvent:writeVisit)(db, v, remove);
      commit({ ...v, id: v.id ?? id }, remove);
    } catch {
      Alert.alert("Couldn’t save the visit", "Check the visit and try again.");
      lock.current = false;
      working(false);
    }
  }
  function confirm(remove) {
    if (remove)
      Alert.alert(
        v.event?"Remove this event?":"Remove this visit?",
        "The job, notes, photos and other visits will stay.",
        [
          { text: "Cancel" },
          { text: "Remove", style: "destructive", onPress: () => save(true) },
        ],
      );
    else if (clashes.length)
      Alert.alert(
        "Visits overlap",
        clashes
          .map((r) => (r.event?r.title:r.job.id + " · " + r.job.client) + " · " + clock(r.start))
          .join("\n"),
        [
          { text: "Cancel" },
          { text: "Book anyway", onPress: () => save(false) },
        ],
      );
    else save(false);
  }
  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        if (!busy) close();
      }}
    >
      <SafeAreaView style={s.page}>
        <View style={s.split}>
          <Text style={s.title}>{(v.id?"Edit ":"New ")+(v.event?"event":"visit")}</Text>
          <Tap title="Cancel" disabled={busy} press={close} />
        </View>
        <ScrollView contentContainerStyle={s.stack}>
          {v.event?<View style={s.card}>
            {[["title","Event title"],["location","Location"],["description","Description or link"],["guests","Guests · stored locally"]].map(([k,name])=>
             <TextInput key={k} style={{color:pale,padding:14,borderRadius:14,backgroundColor:ink,fontSize:16}} accessibilityLabel={name} placeholder={name} placeholderTextColor={grey} value={v[k]||""} onChangeText={text=>update({[k]:text})}/>)}
            <Tap title="All day" active={v.allDay} press={()=>update(v.allDay?{allDay:false,start:540,duration:60}:{allDay:true,start:0,duration:1440})}/>
            {entries.filter(e=>e.kind==="Task"&&(!e.done||v.task===e.id)).map(e=><Tap key={e.id} title={"Task · "+e.body} active={v.task===e.id} press={()=>update({task:v.task===e.id?null:e.id})}/>)}
          </View>:<>
          <Text style={s.tag}>PRACTICE JOB</Text>
          {jobs
            .filter((j) => !v.id || j.id === v.job)
            .map((j) => (
              <Tap
                key={j.id}
                active={j.id === v.job}
                title={j.id + "  ·  " + j.client + "  ·  " + j.suburb}
                press={() => update({ job: j.id })}
              />
            ))}</>}
          <View style={s.card}>
            <View style={s.split}>
              <Text style={s.name}>{label(v.day)}</Text>
              <Tap
                title={dates ? "Done" : "Change date"}
                press={() => showDates(!dates)}
              />
            </View>
            {dates && (
              <>
                <Period
                  mode="Month"
                  day={v.day}
                  pick={(day) => update({ day })}
                />
                <Dates
                  mode="Month"
                  rows={rows}
                  day={v.day}
                  pick={(day) => {
                    update({ day });
                    showDates(false);
                  }}
                />
              </>
            )}
            {!v.allDay&&<><Step
              title="Start"
              value={clock(v.start)}
              minus={v.start > 0 ? () => update({ start: v.start - 15 }) : null}
              plus={
                v.start < 1425 ? () => update({ start: v.start + 15 }) : null
              }
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ ...s.row, flexWrap: "nowrap" }}
            >
              {[6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((h) => (
                <Tap
                  key={h}
                  active={v.start === h * 60}
                  title={clock(h * 60)}
                  press={() => update({ start: h * 60 })}
                />
              ))}
            </ScrollView>
            <Step
              title="Duration"
              value={v.duration + " min"}
              minus={
                v.duration > 15
                  ? () => update({ duration: v.duration - 15 })
                  : null
              }
              plus={
                v.duration < 1440
                  ? () => update({ duration: v.duration + 15 })
                  : null
              }
            />
            <View style={s.row}>
              {[30, 60, 90, 120, 240, 480].map((n) => (
                <Tap
                  key={n}
                  title={n < 60 ? "30m" : n / 60 + "h"}
                  active={v.duration === n}
                  press={() => update({ duration: n })}
                />
              ))}
            </View></>}
          </View>
          {v.id != null && (
            <Tap
              title={v.event?"Remove event":"Remove visit"}
              press={() => confirm(true)}
              disabled={busy}
            />
          )}
          <Text style={s.body}>
            Local phone time · Practice only. No client notifications.
          </Text>
        </ScrollView>
        <View style={s.footer}>
          <Text
            style={[s.name, (!valid || !!clashes.length) && { color: gold }]}
          >
            {!valid
              ? v.event&&!v.title.trim()?"Enter an event title":"Choose an end time by midnight"
              : clock(v.start) +
                " – " +
                clock(v.start + v.duration) +
                (clashes.length ? " · Overlap" : "")}
          </Text>
          <Tap
            title={v.id ? "Save changes" : v.event?"Save event":"Book visit"}
            active
            disabled={busy || !valid}
            press={() => confirm(false)}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
export function Calendar({ prefs, entries=[], jobs, open, day, mode, change, commit }) {
  const [editing, edit] = useState(null);
  const [extra,setExtra]=useState([]);
  React.useEffect(()=>{events(db).then(setExtra).catch(()=>Alert.alert("Couldn’t read events"))},[]);
  const [query,search]=useState("");
  const allRows=[...timeline(jobs,key()),...extra].sort(byDate);
  const rows=allRows.filter(r=>(r.event?[r.title,r.location,entries.find(e=>e.id===r.task)?.body]:[r.job.id,r.job.client,r.job.suburb,r.job.worker,contact(r.job).title]).join(" ").toLowerCase().includes(query.trim().toLowerCase())),
    dates = mode === "Week" ? range(day, "Week") : [day];
  const pick = (date) => change(date, mode);
  const newVisit = () => edit(visitDefaults(day, jobs[0].id, prefs));
  return (
    <View style={s.page}>
      <View style={s.split}>
        <Text style={s.title}>Calendar</Text>
        <Tap
          title="Today"
          press={() => change(key(), mode === "Year" ? "Day" : mode)}
        />

      </View>
      <AgendaFilter value={query} change={search}/>
      <View style={s.row}>
        {modes.map((m) => (
          <Tap
            key={m}
            wide
            active={mode === m}
            title={m}
            press={() => change(day, m)}
          />
        ))}
      </View>
      <ScrollView key={mode + day} contentContainerStyle={s.stack} keyboardShouldPersistTaps="handled">
        <View style={s.row}><Tap wide title="+ Visit" active press={newVisit}/><Tap wide title="+ Event" press={()=>edit({event:true,day,start:540,duration:60,title:""})}/></View>
        <Period day={day} mode={mode} pick={pick} />
        {mode === "Year" ? (
          <View style={s.row}>
            {Array.from({ length: 12 }, (_, i) => {
              const date =
                day.slice(0, 4) + "-" + String(i + 1).padStart(2, "0") + "-01";
              const count = rows.filter(
                (r) => r.day.slice(0, 7) === date.slice(0, 7),
              ).length;
              return (
                <Pressable
                  key={date}
                  accessibilityRole="button"
                  style={s.tile}
                  onPress={() => change(date, "Month")}
                >
                  <Text style={s.name}>
                    {local(date).toLocaleDateString("en-AU", {
                      month: "short",
                    })}
                  </Text>
                  <Text style={s.body}>
                    {count} {count === 1 ? "event" : "events"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <>
            {mode !== "Day" && (
              <Dates day={day} mode={mode} rows={rows} pick={date=>change(date,"Day")} />
            )}
            {dates
              .filter(
                (date) => mode==="Week" || date===day,
              )
              .map((date) => {
                const items = rows.filter((r) => r.day === date);
                return (
                  <View key={date} style={{ gap: 9 }}>
                    <Pressable onPress={()=>change(date,"Day")} style={{paddingVertical:10,flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}>
                    <Text style={[s.tag, date !== day && { color: grey }]}>
                      {days[(local(date).getDay() + 6) % 7]} · {label(date)}
                      {date===key()?"   ·   TODAY":""}
                    </Text><Text style={s.tag}>{items.length}  ›</Text></Pressable>
                    {!items.length && (
                      query.trim()?<Text style={s.body}>No matches</Text>:<Tap title="Free · Book this day" press={()=>edit(visitDefaults(date,jobs[0].id,prefs))} />
                    )}
                    {items.map((r) => r.event?<Pressable key={r.id} style={[s.card,{borderLeftWidth:4,borderLeftColor:"#b6c9ff"}]} onPress={()=>edit(r)}>
                       <Text style={s.tag}>{r.allDay?"All day":clock(r.start)+" – "+clock(r.start+r.duration)}</Text>
                       <Text style={s.name}>{r.title} ›</Text>
                       {!!r.description&&<Text numberOfLines={2} style={s.body}>{r.description}</Text>}
                       {!!r.location&&<Text style={s.body}>{r.location}</Text>}
                       {!!r.task&&<Text style={s.body}>Task · {entries.find(x=>x.id===r.task)?.body}</Text>}
                     </Pressable>:(
                      <View style={[s.card,{borderLeftWidth:4,borderLeftColor:r.job.worker==="Owner"?gold:mint}]} key={r.id}>
                        <View style={s.split}>
                          <Text style={s.tag}>
                            {clock(r.start)} – {clock(r.start + r.duration)}
                          </Text>
                          <Tap
                            title="Edit"
                            hint={"Edit " + r.job.id + " visit"}
                            press={() => edit({ ...r, job: r.job.id })}
                          />
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => open(r.job.id)}
                          style={({ pressed }) => [s.link, pressed && s.down]}
                        >
                          <Text style={s.name}>{contact(r.job).title} ›</Text>
                          <Text style={s.body}>
                            {r.job.worker} · {r.job.id} · {r.job.client} · {r.job.suburb}
                          </Text>
                        </Pressable>
                        {!!conflicts(allRows, r).length && (
                          <Text style={{ color: gold }}>
                            Overlaps another visit
                          </Text>
                        )}
                      </View>
                    ))}
                  </View>
                );
              })}
          </>
        )}
      </ScrollView>
      {editing && (
        <Editor
          entries={entries} initial={editing}
          jobs={jobs}
          rows={allRows}
          close={() => edit(null)}
          commit={(v, remove) => {
            search("");
            if(v.event)setExtra(old=>[...old.filter(x=>x.id!==v.id),...(remove?[]:[v])]);else commit(v, remove);
            change(v.day, mode === "Year" ? "Day" : mode);
            edit(null);
          }}
        />
      )}
    </View>
  );
}
const row = {
  flexDirection: "row",
  alignItems: "center",
  gap: 7,
  flexWrap: "wrap",
};
const s = StyleSheet.create({
  row,
  split: { ...row, justifyContent: "space-between" },
  page: { flex: 1, backgroundColor: ink, paddingHorizontal: 15, gap: 10 },
  stack: { gap: 13, paddingVertical: 10 },
  title: { fontSize: 28, fontWeight: "800", color: pale, flexShrink: 1 },
  name: { fontSize: 17, fontWeight: "700", color: pale },
  body: { fontSize: 15, color: grey, lineHeight: 21 },
  tag: { fontSize: 14, color: mint, fontWeight: "700" },
  btn: {
    minWidth: 46,
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
    backgroundColor: "#1c3935",
  },
  card: {
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#274b46",
    backgroundColor: "#112321",
    gap: 10,
  },
  link: { gap: 5, minHeight: 54 },
  down: { opacity: 0.7 },
  date: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: 15,
    paddingVertical: 4,
  },
  tile: {
    flexBasis: "30%",
    flexGrow: 1,
    padding: 14,
    gap: 9,
    borderRadius: 16,
    backgroundColor: "#112321",
  },
  footer: { gap: 9, paddingVertical: 10 },
});
