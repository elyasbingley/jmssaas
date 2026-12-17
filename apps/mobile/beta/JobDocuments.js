import {CostBreakdown} from "../components/CostBreakdown";
import {costing} from "./commerce";
import {
  LineItemEditor,
  LineItemSummary,
  normalizeLineItem,
  emptyLineItem,
} from "./practiceEditor";
import React, { useState, useRef, useEffect } from "react";
import {
  Text,
  View,
  Pressable,
  Modal,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  TextInput,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { db } from "./db";
import { loadHome } from "./homeLayout";
import { contact } from "./store";
import { key, shift, label } from "./schedule";
import {
  asLine,
  draft,
  number,
  money,
  totals,
  validate,
  documents,
  saveDocument,
  convert,
} from "./billing";
const mint = "#59e8d3",
  ink = "#071311",
  grey = "#aac2bd",
  pale = "#eef8f6",
  red = "#ffab98";
function Button({ title, onPress, primary, disabled, danger, hint }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint || title}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        primary && { backgroundColor: mint },
        (pressed || disabled) && { opacity: 0.55 },
      ]}
    >
      <Text
        style={{
          fontWeight: "700",
          fontSize: 15,
          textAlign: "center",
          color: primary ? ink : danger ? red : mint,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
function Field({ title, value, change, numeric, multi, placeholder, max }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: numeric ? "42%" : "auto", gap: 6 }}>
      <Text style={s.small}>{title}</Text>
      <TextInput
        accessibilityLabel={title}
        style={[s.input, multi && { minHeight: 76, textAlignVertical: "top" }]}
        value={value}
        keyboardType={numeric ? "decimal-pad" : "default"}
        placeholder={placeholder}
        placeholderTextColor={grey}
        maxLength={max || 500}
        multiline={multi}
        onChangeText={change}
      />
    </View>
  );
}
export function JobDocuments({ job, reduce, disabled, initialKind, practiceRate=0,setRate }) {
  const [rate,changeRate]=useState("");

  const [docs, setDocs] = useState(null),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  const [kind, show] = useState(null),
    [view, select] = useState(null),
    [edit, set] = useState(null),
    [error, warn] = useState(""),
    [busy, working] = useState(false);
  const lock = useRef(false),
    dirty = useRef(false);
  useEffect(() => {
    let active = true;
    async function load() {
      if ((await loadHome(db)).layout.role !== "Owner") return;
      const rows = await documents(db, job.id);
      if (active) {
        setDocs(rows);
        if(initialKind==="Quote"||initialKind==="Invoice"){
          const k=initialKind.toLowerCase();
          show(k);begin(draft(job.id,k));
        }
      }
    }
    load().catch(() => {
      if (active) fail(true);
    });
    return () => {
      active = false;
    };
  }, [job.id, attempt]);
  if (failed)
    return (
      <Button
        title="Reload job documents"
        onPress={() => {
          fail(false);
          retry((n) => n + 1);
        }}
      />
    );
  if (!docs) return null;
  const list = docs.filter((d) => d.kind === kind),
    quote = kind === "quote";
  const info = contact(job),
    doc = edit || view;
  let amount;
  if (doc) {
    try {
      amount = totals(doc.lines);
    } catch {}
  }
  function open(d) {
    show(d.kind);
    select(d);
    set(null);
    warn("");
    dirty.current = false;
  }
  function begin(d) {
    set(
      d
        ? {
            ...d,
            lines: d.id
              ? d.lines.map((item, i) => normalizeLineItem(asLine(item, i), i))
              : [emptyLineItem(0)],
          }
        : null,
    );
    warn("");
    dirty.current = false;
  }
  function change(patch) {
    dirty.current = true;
    warn("");
    set({ ...edit, ...patch });
  }
  function back() {
    if (lock.current) return;
    if (edit) {
      if (dirty.current)
        Alert.alert(
          "Discard changes?",
          "Only changes since your last save will be lost.",
          [
            { text: "Keep editing", style: "cancel" },
            {
              text: "Discard",
              style: "destructive",
              onPress: () => begin(null),
            },
          ],
        );
      else begin(null);
    } else if (view) {
      select(null);
      warn("");
    } else show(null);
  }
  async function write(converting) {
    if (lock.current) return;
    if (!converting) {
      try {
        validate(edit);
      } catch (e) {
        warn(e.message);
        return;
      }
    }
    lock.current = true;
    working(true);
    warn("");
    let saved = false;
    try {
      const id = converting
        ? await convert(db, job.id, view)
        : await saveDocument(db, job.id, edit);
      saved = true;
      const rows = await documents(db, job.id);
      const next = rows.find((r) => r.id === id);
      if (!next) throw Error();
      setDocs(rows);
      open(next);
    } catch {
      if (saved) {
        show(null);
        select(null);
        set(null);
        fail(true);
        Alert.alert(
          "Saved on this phone",
          "Reload job documents to see your changes.",
        );
      } else warn("Couldn’t save. Check the job and try again.");
    } finally {
      lock.current = false;
      working(false);
    }
  }
  function link(id) {
    const target = docs.find((d) => d.id === id);
    if (target) open(target);
  }
  const costs=kind==="costs"?costing(docs,practiceRate):null;
  const dateTitle = quote ? "Expiry date" : "Due date";
  return (
    <View style={s.row}>
      {["quote", "invoice"].map((k) => (
        <Button
          key={k}
          title={
            (k === "quote" ? "Quotes" : "Invoices") +
            "  ·  " +
            docs.filter((d) => d.kind === k).length
          }
          disabled={disabled}
          onPress={() => show(k)}
        />
      ))}
      <Button title="Job costing" disabled={disabled} onPress={()=>{changeRate((practiceRate/100).toFixed(2));show("costs")}}/>
      {!!kind && (
        <Modal
          visible
          animationType={reduce ? "none" : "slide"}
          onRequestClose={back}
        >
          <SafeAreaView style={s.page}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
              <View style={s.header}>
                <View style={s.split}>
                  <Button
                    title={edit ? "Cancel" : view ? "‹  List" : "‹  Job"}
                    onPress={back}
                    disabled={busy}
                  />
                  <Text style={s.tag}>PRACTICE / {job.id}</Text>
                </View>
                <Text accessibilityRole="header" style={s.title}>
                  {doc
                    ? doc.id
                      ? number(kind, doc.id)
                      : "New " + kind
                    : costs ? "Job costing" : quote
                      ? "Quotes"
                      : "Invoices"}
                </Text>
                <Text style={s.body}>
                  {job.client} · {info.title}
                </Text>
              </View>
              <ScrollView
                key={edit ? "edit" : view ? "read" + view.id : kind}
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                contentContainerStyle={s.stack}
              >
                {costs ? <>
                  <CostBreakdown {...costs} format={money}/>
                  <Text style={s.body}>Includes saved drafts. Converted quotes count through their invoice only.</Text>
                  <View style={s.card}>
                    <Field title="Hourly labour cost ($)" numeric value={rate} change={changeRate}/>
                    <Text style={s.small}>Applies to all practice jobs. Enter 0 to use the line rate. Itemised crew retain their own costs.</Text>
                    <Button title="Apply rate" onPress={async()=>{
                      if(!/^\d{1,6}(\.\d{0,2})?$/.test(rate.trim()))return Alert.alert("Enter an hourly cost in dollars");
                      if(await setRate(Math.round(Number(rate)*100)))changeRate(Number(rate).toFixed(2));
                    }}/>
                  </View>
                  <Text style={s.tag}>JOB DOCUMENTS</Text>
                  {!docs.length&&<Text style={s.body}>Save a quote or invoice to see its costs here.</Text>}
                  {docs.map(d=><Button key={d.id} title={number(d.kind,d.id)+"   ·   "+(costs.counted.includes(d.id)?money(totals(d.lines).total):"Excluded")+"  ›"} onPress={()=>open(d)}/>)}
                </> : !doc ? (
                  <>
                    {!list.length && (
                      <Text style={s.body}>
                        No {kind}s on this practice job yet.
                      </Text>
                    )}
                    {list.map((d) => (
                      <Pressable
                        key={d.id}
                        accessibilityRole="button"
                        onPress={() => open(d)}
                        style={({ pressed }) => [
                          s.card,
                          pressed && { opacity: 0.65 },
                        ]}
                      >
                        <View style={s.split}>
                          <Text style={s.name}>{number(kind, d.id)} ›</Text>
                          <Text style={s.highlight}>
                            {money(totals(d.lines).total)}
                          </Text>
                        </View>
                        <Text style={s.body} numberOfLines={2}>
                          {d.lines[0].description}
                        </Text>
                        <Text style={s.small}>
                          {d.invoice
                            ? "Converted"
                            : d.source
                              ? "Draft from " + number("quote", d.source)
                              : "Draft"}{" "}
                          · {label(d.created)}
                        </Text>
                      </Pressable>
                    ))}
                  </>
                ) : edit ? (
                  <>
                    <Text style={s.small}>
                      Manage prices in More → Price Book. Prices are ex GST.
                    </Text>
                    <LineItemEditor
                      items={edit.lines}
                      onChange={(lines) => change({ lines })}
                      tenantId="practice"
                    />
                    <View style={s.card}>
                      <Field
                        title={dateTitle + " (optional)"}
                        placeholder="YYYY-MM-DD"
                        value={edit.date}
                        change={(date) => change({ date })}
                        max={10}
                      />
                      <View style={s.row}>
                        {[7, 14, 30].map((n) => (
                          <Button
                            key={n}
                            title={n + " days"}
                            onPress={() => change({ date: shift(key(), n) })}
                          />
                        ))}
                        <Button
                          title="Clear"
                          onPress={() => change({ date: "" })}
                        />
                      </View>
                      <Field
                        title="Notes (optional)"
                        multi
                        max={3000}
                        value={edit.notes}
                        change={(notes) => change({ notes })}
                      />
                    </View>
                  </>
                ) : (
                  <>
                    <View style={s.card}>
                      <Text style={s.tag}>
                        {view.invoice ? "CONVERTED" : "DRAFT"} /{" "}
                        {label(view.created)}
                      </Text>
                      <Text style={s.body}>{info.address}</Text>
                      {!!view.date && (
                        <Text style={s.body}>
                          {dateTitle} · {label(view.date)}
                        </Text>
                      )}
                      {!!view.source && (
                        <Button
                          title={"From " + number("quote", view.source) + "  ›"}
                          onPress={() => link(view.source)}
                        />
                      )}
                      {!!view.invoice && (
                        <Button
                          title={
                            "Open " + number("invoice", view.invoice) + "  ›"
                          }
                          onPress={() => link(view.invoice)}
                        />
                      )}
                    </View>
                    <LineItemSummary items={view.lines.map(asLine)} />
                    {!!view.notes && <Text style={s.body}>{view.notes}</Text>}
                  </>
                )}
                <Text style={s.small}>
                  Practice only · Saved on this phone. Nothing is sent to the
                  client.
                </Text>
              </ScrollView>
              <View style={s.footer}>
                {!!error && (
                  <Text accessibilityRole="alert" style={{ color: red }}>
                    {error}
                  </Text>
                )}
                <View style={s.row}>
                  {costs ? <Button title="Done" onPress={back}/> : !doc ? (
                    <Button
                      title={"+ New " + kind}
                      primary
                      onPress={() => begin(draft(job.id, kind))}
                    />
                  ) : edit ? (
                    <>
                      <Text style={s.name}>
                        {amount ? money(amount.total) : "—"}
                      </Text>
                      <Button
                        primary
                        title="Save draft"
                        disabled={busy}
                        onPress={() => write(false)}
                      />
                    </>
                  ) : view.invoice ? (
                    <Button title="Back to quotes" onPress={back} />
                  ) : (
                    <>
                      <Button
                        title="Edit draft"
                        disabled={busy}
                        onPress={() => begin(view)}
                      />
                      {quote && (
                        <Button
                          primary
                          title="Create invoice"
                          disabled={busy}
                          onPress={() =>
                            Alert.alert(
                              "Create invoice draft?",
                              "Copy the saved items and notes. The original quote will be locked and linked to this invoice.",
                              [
                                { text: "Cancel" },
                                { text: "Create", onPress: () => write(true) },
                              ],
                            )
                          }
                        />
                      )}
                    </>
                  )}
                </View>
              </View>
            </KeyboardAvoidingView>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}
const row = {
  flexDirection: "row",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 10,
};
const s = StyleSheet.create({
  row,
  split: { ...row, justifyContent: "space-between" },
  page: { flex: 1, backgroundColor: ink },
  header: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
    gap: 8,
    borderBottomWidth: 1,
    borderColor: "#25433e",
  },
  title: { fontWeight: "800", fontSize: 26, color: pale },
  tag: { fontSize: 13, letterSpacing: 1, fontWeight: "700", color: mint },
  body: { fontSize: 16, lineHeight: 23, color: "#c9dfdb", flexShrink: 1 },
  small: { color: grey, fontSize: 14, lineHeight: 21 },
  name: { fontWeight: "700", fontSize: 17, color: pale, flexShrink: 1 },
  highlight: { fontSize: 20, fontWeight: "800", color: mint },
  btn: {
    minHeight: 48,
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "#1c3935",
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  stack: { padding: 16, gap: 14 },
  card: {
    padding: 16,
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#25443f",
    backgroundColor: "#112321",
  },
  input: {
    color: pale,
    fontSize: 17,
    backgroundColor: ink,
    minHeight: 50,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#30534e",
  },
  footer: { gap: 8, padding: 14, borderTopWidth: 1, borderColor: "#26443f" },
});
