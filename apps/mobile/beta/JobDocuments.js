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
  blank,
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
function Summary({ amount }) {
  return (
    <View style={s.card}>
      {[
        ["Subtotal", amount?.subtotal],
        ["GST", amount?.gst],
        ["Total AUD", amount?.total],
      ].map(([title, cents], i) => (
        <View key={title} style={s.split}>
          <Text style={i === 2 ? s.name : s.body}>{title}</Text>
          <Text style={i === 2 ? s.highlight : s.body}>
            {cents == null ? "—" : money(cents)}
          </Text>
        </View>
      ))}
    </View>
  );
}
export function JobDocuments({ job, reduce, disabled }) {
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
      if (active) setDocs(rows);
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
    set(d);
    warn("");
    dirty.current = false;
  }
  function change(patch) {
    dirty.current = true;
    warn("");
    set({ ...edit, ...patch });
  }
  function line(i, patch) {
    change({
      lines: edit.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)),
    });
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
                    : quote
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
                {!doc ? (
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
                    {edit.lines.map((item, i) => (
                      <View key={i} style={s.card}>
                        <View style={s.split}>
                          <Text style={s.tag}>ITEM {i + 1}</Text>
                          {edit.lines.length > 1 && (
                            <Button
                              title="Remove"
                              danger
                              hint={"Remove item " + (i + 1)}
                              onPress={() =>
                                change({
                                  lines: edit.lines.filter((_, n) => n !== i),
                                })
                              }
                            />
                          )}
                        </View>
                        <Field
                          title="Description"
                          placeholder="Work or materials"
                          value={item.description}
                          multi
                          change={(description) => line(i, { description })}
                        />
                        <View style={s.row}>
                          <Field
                            title="Quantity"
                            numeric
                            max={11}
                            value={item.qty}
                            change={(qty) => line(i, { qty })}
                          />
                          <Field
                            title="Unit price ex GST"
                            placeholder="0.00"
                            numeric
                            max={11}
                            value={item.price}
                            change={(price) => line(i, { price })}
                          />
                        </View>
                        <View style={s.split}>
                          <Button
                            title={item.gst ? "GST 10%  ✓" : "GST off"}
                            primary={item.gst}
                            onPress={() => line(i, { gst: !item.gst })}
                          />
                          <Text style={s.name}>
                            {amount ? money(amount.amounts[i]) : "—"}
                          </Text>
                        </View>
                      </View>
                    ))}
                    <Button
                      title="+ Add line item"
                      onPress={() =>
                        change({ lines: [...edit.lines, blank()] })
                      }
                    />
                    <Summary amount={amount} />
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
                    {view.lines.map((item, i) => (
                      <View key={i} style={s.card}>
                        <Text style={s.name}>{item.description}</Text>
                        <View style={s.split}>
                          <Text style={s.body}>
                            {item.qty} ×{" "}
                            {money(Math.round(Number(item.price) * 100))} ·{" "}
                            {item.gst ? "GST 10%" : "GST off"}
                          </Text>
                          <Text style={s.name}>{money(amount.amounts[i])}</Text>
                        </View>
                      </View>
                    ))}
                    <Summary amount={amount} />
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
                  {!doc ? (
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
