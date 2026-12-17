import React, { useEffect, useState, useRef } from "react";
import {
  Alert,
  View,
  Text,
  Image,
  Pressable,
  TextInput,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Modal,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path, Rect, Ellipse, Text as Label } from "react-native-svg";
import { db } from "./db";
import { readMarks, writeMarks } from "./store";
import { clamp, frame, point, shift, arrow } from "./drawing";

const mint = "#59e8d3",
  colours = ["#ff515c", "#ffd03e", "#59e8d3", "#38aaff", "#fff", "#111"];
export function Chip({ label, onPress, active, disabled, flex, red }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        flex && { flex: 1 },
        active && { backgroundColor: mint },
        (pressed || disabled) && { opacity: disabled ? 0.42 : 0.68 },
      ]}
    >
      <Text
        style={{
          color: active ? "#05211b" : red ? "#ff8e98" : "#eef8f6",
          fontSize: 15,
          fontWeight: "700",
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
function Shape({ mark, ratio, selected }) {
  const h = 1000 / ratio,
    pts = mark.points.map(([x, y]) => [x * 1000, y * h]);
  const [x, y] = pts[0],
    [u, v] = pts[pts.length - 1];
  const w = mark.size * Math.min(1, 1 / ratio),
    paint = {
      stroke: mark.color,
      strokeWidth: w,
      fill: "none",
      strokeLinecap: "round",
      strokeLinejoin: "round",
    };
  let node;
  if (mark.tool === "Text") {
    const size = Math.min(
      34 + w * 2,
      940 / (Math.max(1, mark.text.length) * 0.72),
    );
    node = (
      <Label
        x={Math.min(x, 990 - size * mark.text.length * 0.72)}
        y={clamp(y, size, h - size * 0.25)}
        fill={mark.color}
        fontSize={size}
        fontWeight="bold"
        stroke={mark.color === "#111" ? "white" : "black"}
        strokeWidth={1.1}
      >
        {mark.text}
      </Label>
    );
  } else if (mark.tool === "Box")
    node = (
      <Rect
        {...paint}
        x={Math.min(x, u)}
        y={Math.min(y, v)}
        width={Math.abs(x - u)}
        height={Math.abs(y - v)}
      />
    );
  else if (mark.tool === "Circle")
    node = (
      <Ellipse
        {...paint}
        cx={(x + u) / 2}
        cy={(y + v) / 2}
        rx={Math.abs(u - x) / 2}
        ry={Math.abs(v - y) / 2}
      />
    );
  else
    node = (
      <Path
        {...paint}
        d={
          mark.tool === "Arrow"
            ? arrow(x, y, u, v, w)
            : "M" + pts.map((p) => p.join(" ")).join("L")
        }
      />
    );
  return (
    <>
      {node}
      {selected && (
        <Ellipse
          cx={x}
          cy={y}
          rx={12}
          ry={12}
          fill={mint}
          stroke="#10211f"
          strokeWidth={4}
        />
      )}
    </>
  );
}
const zero = { zoom: 1, dx: 0, dy: 0 };
export function Picture({ photo, original = false, edit, refresh = 0 }) {
  const [box, setBox] = useState(null),
    [ratio, setRatio] = useState(null),
    [saved, setSaved] = useState([]),
    [bad, setBad] = useState(false);
  const [view, setView] = useState(zero),
    [ghost, setGhost] = useState(null);
  const drag = useRef(null);
  useEffect(() => {
    let live = true;
    Image.getSize(photo.uri)
      .then(({ width, height }) => {
        if (live && width && height) setRatio(width / height);
      })
      .catch(() => {
        if (live) setBad(true);
      });
    return () => {
      live = false;
    };
  }, [photo.uri]);
  useEffect(() => {
    if (edit || original) return;
    let live = true;
    readMarks(db, photo.job, photo.uri)
      .then((rows) => {
        if (live) setSaved(rows);
      })
      .catch(() => {
        if (live) setBad(true);
      });
    return () => {
      live = false;
    };
  }, [photo.uri, refresh, original, !!edit]);
  const area = box && ratio && frame(box, ratio, view.zoom, view.dx, view.dy);
  const marks = original ? [] : edit ? edit.marks : saved;
  const finger = (t) => point(area, t.locationX, t.locationY);
  function pinch(touches) {
    const [a, b] = touches;
    const x = (a.locationX + b.locationX) / 2,
      y = (a.locationY + b.locationY) / 2,
      d = Math.max(
        1,
        Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY),
      );
    const g = drag.current;
    if (!g?.pinch) {
      drag.current = {
        pinch: true,
        d,
        anchor: point(area, x, y),
        zoom: view.zoom,
      };
      setGhost(null);
      return;
    }
    const zoom = clamp((g.zoom * d) / g.d, 1, 5),
      base = frame(box, ratio, zoom);
    setView({
      zoom,
      dx: x - base.left - base.width * g.anchor[0],
      dy: y - base.top - base.height * g.anchor[1],
    });
  }
  function begin(e) {
    const t = e.nativeEvent;
    if (t.touches.length > 1) return pinch(t.touches);
    const p = finger(t);
    if (edit.tool === "Pan") {
      drag.current = {
        pan: true,
        x: t.locationX,
        y: t.locationY,
        dx: area.left + (area.width - box.width) / 2,
        dy: area.top + (area.height - box.height) / 2,
      };
      return;
    }
    if (p.some((v) => v === 0 || v === 1)) return;
    const moving = edit.tool === "Move";
    if (moving && edit.selected < 0) return;
    const mark = moving
      ? marks[edit.selected]
      : { tool: edit.tool, color: edit.color, size: edit.size, points: [p, p] };
    drag.current = { p, mark, moving, next: mark };
    if (!moving && edit.tool !== "Text") setGhost(mark);
  }
  function update(e) {
    const t = e.nativeEvent,
      g = drag.current;
    if (t.touches.length >= 2) return pinch(t.touches);
    if (!g || g.pinch) return;
    if (g.pan) {
      setView({
        ...view,
        dx: g.dx + t.locationX - g.x,
        dy: g.dy + t.locationY - g.y,
      });
      return;
    }
    const p = finger(t);
    if (g.moving)
      g.next = {
        ...g.mark,
        points: shift(g.mark.points, p[0] - g.p[0], p[1] - g.p[1]),
      };
    else if (g.mark.tool === "Text") return;
    else
      g.next = {
        ...g.mark,
        points: g.mark.tool === "Pen" ? [...g.next.points, p] : [g.p, p],
      };
    setGhost(g.next);
  }
  function end() {
    const g = drag.current;
    drag.current = null;
    setGhost(null);
    if (!g?.next) return;
    if (g.moving) return edit.replace(g.next);
    if (g.mark.tool === "Text") return edit.label(g.mark);
    if (g.next !== g.mark) edit.add(g.next);
  }
  const handlers =
    edit && area
      ? {
          onStartShouldSetResponder: () => true,
          onResponderGrant: begin,
          onResponderMove: update,
          onResponderRelease: end,
          onResponderTerminationRequest: () => false,
          onResponderTerminate: () => {
            drag.current = null;
            setGhost(null);
          },
        }
      : {};
  return (
    <View
      style={{ flex: 1, backgroundColor: "#010706", overflow: "hidden" }}
      onLayout={(e) => setBox(e.nativeEvent.layout)}
      {...handlers}
    >
      {area && (
        <View pointerEvents="none" style={[{ position: "absolute" }, area]}>
          <Image
            source={{ uri: photo.uri }}
            style={StyleSheet.absoluteFill}
            resizeMode="contain"
            resizeMethod="resize"
            onError={() => setBad(true)}
          />
          <Svg width="100%" height="100%" viewBox={"0 0 1000 " + 1000 / ratio}>
            {marks.map((m, i) => (
              <Shape
                key={i}
                mark={
                  ghost && edit?.tool === "Move" && i === edit.selected
                    ? ghost
                    : m
                }
                ratio={ratio}
                selected={i === edit?.selected}
              />
            ))}
            {ghost && edit?.tool !== "Move" && (
              <Shape mark={ghost} ratio={ratio} />
            )}
          </Svg>
        </View>
      )}
      {bad && (
        <Text style={s.hint}>Couldn’t load this photo or its markup.</Text>
      )}
      {edit && view.zoom > 1 && (
        <Text pointerEvents="none" style={s.zoom}>
          {view.zoom.toFixed(1)}×
        </Text>
      )}
    </View>
  );
}

export function Editor({ photo, onClose }) {
  const [history, setHistory] = useState([]),
    [at, seek] = useState(0),
    [saving, setSaving] = useState(false);
  const [tool, setTool] = useState("Arrow"),
    [color, setColor] = useState(colours[0]),
    [size, setSize] = useState(9);
  const [selected, select] = useState(-1),
    [typing, setTyping] = useState(null),
    [value, setValue] = useState("");
  const marks = history[at] || [];
  useEffect(() => {
    let live = true;
    readMarks(db, photo.job, photo.uri)
      .then((m) => {
        if (live) setHistory([m]);
      })
      .catch(() => {
        if (live)
          Alert.alert(
            "Couldn’t load annotations",
            "Close and reopen this photo.",
          );
      });
    return () => {
      live = false;
    };
  }, [photo.uri]);
  function commit(next) {
    setHistory([...history.slice(0, at + 1), next].slice(-60));
    seek(Math.min(at + 1, 59));
  }
  function add(mark) {
    commit([...marks, mark]);
  }
  function replace(mark) {
    commit(marks.map((m, i) => (i === selected ? mark : m)));
  }
  function choose(name) {
    setTool(name);
    const i = name === "Move" ? marks.length - 1 : -1;
    select(i);
    if (i >= 0) {
      setColor(marks[i].color);
      setSize(marks[i].size);
    }
  }
  function cycle() {
    const i = (selected + 1) % marks.length;
    select(i);
    setColor(marks[i].color);
    setSize(marks[i].size);
  }
  function label(mark) {
    setTyping(mark);
    setValue(mark.text || "");
  }
  function back() {
    if (saving) return;
    if (typing) return setTyping(null);
    if (at || history.length === 60)
      Alert.alert(
        "Discard unsaved changes?",
        "Your last saved markup will stay on the photo.",
        [
          { text: "Keep editing" },
          { text: "Discard", onPress: () => onClose(false) },
        ],
      );
    else onClose(false);
  }
  async function save() {
    if (saving || !history.length) return;
    setSaving(true);
    try {
      await writeMarks(db, photo.job, photo.uri, marks);
      onClose(true);
    } catch {
      setSaving(false);
      Alert.alert(
        "Couldn’t save markup",
        "Your edits are still open. Try again.",
      );
    }
  }
  return (
    <Modal visible onRequestClose={back} animationType="none">
      <SafeAreaView style={s.screen}>
        <View style={s.row}>
          <Chip label="Cancel" onPress={back} />
          <Chip
            flex
            label="Undo"
            disabled={!at || saving}
            onPress={() => {
              seek(at - 1);
              choose("Pen");
            }}
          />
          <Chip
            flex
            label="Redo"
            disabled={at >= history.length - 1 || saving}
            onPress={() => {
              seek(at + 1);
              choose("Pen");
            }}
          />
          <Chip
            label="Save"
            active
            disabled={!history.length || saving}
            onPress={save}
          />
        </View>
        <View style={{ flex: 1 }} pointerEvents={saving ? "none" : "auto"}>
          {!!history.length && (
            <Picture
              photo={photo}
              edit={{ marks, tool, color, size, selected, add, replace, label }}
            />
          )}
        </View>
        <Text style={s.hint}>
          {tool === "Move"
            ? "Drag to move the selected mark"
            : tool === "Text"
              ? "Tap to place text"
              : "Pinch to zoom  ·  " + tool}
        </Text>
        {selected >= 0 && marks[selected] && (
          <View style={s.row}>
            <Chip
              flex
              label={"Mark " + (selected + 1) + " / " + marks.length + "  ›"}
              onPress={cycle}
            />
            {marks[selected].tool === "Text" && (
              <Chip label="Edit text" onPress={() => label(marks[selected])} />
            )}
            <Chip
              label="Remove"
              red
              onPress={() => {
                commit(marks.filter((_, i) => i !== selected));
                choose("Pen");
              }}
            />
          </View>
        )}
        <ScrollView
          horizontal
          style={{ flexGrow: 0 }}
          contentContainerStyle={s.row}
          showsHorizontalScrollIndicator={false}
        >
          {["Arrow", "Pen", "Circle", "Box", "Line", "Text", "Move", "Pan"].map(
            (name) => (
              <Chip
                key={name}
                label={name}
                active={name === tool}
                disabled={name === "Move" && !marks.length}
                onPress={() => choose(name)}
              />
            ),
          )}
        </ScrollView>
        <View style={s.row}>
          {colours.map((c, i) => (
            <Pressable
              key={c}
              accessibilityRole="button"
              accessibilityLabel={
                ["Red", "Yellow", "Mint", "Blue", "White", "Black"][i]
              }
              onPress={() => {
                setColor(c);
                if (selected >= 0) replace({ ...marks[selected], color: c });
              }}
              style={s.colour}
            >
              <View
                style={{
                  width: 25,
                  height: 25,
                  borderRadius: 14,
                  backgroundColor: c,
                  borderWidth: color === c ? 4 : 1,
                  borderColor: color === c ? "#a8bbb9" : "#405955",
                }}
              />
            </Pressable>
          ))}
          <Chip
            label={size === 5 ? "Thin" : size === 9 ? "Medium" : "Thick"}
            onPress={() => {
              const next = size === 5 ? 9 : size === 9 ? 16 : 5;
              setSize(next);
              if (selected >= 0) replace({ ...marks[selected], size: next });
            }}
          />
        </View>
        {typing && (
          <Modal transparent visible onRequestClose={() => setTyping(null)}>
            <KeyboardAvoidingView behavior="height" style={s.shade}>
              <View style={s.panel}>
                <TextInput
                  autoFocus
                  maxLength={60}
                  value={value}
                  onChangeText={setValue}
                  placeholder="Photo label"
                  placeholderTextColor="#aac2bd"
                  style={s.input}
                />
                <View style={s.row}>
                  <Chip flex label="Cancel" onPress={() => setTyping(null)} />
                  <Chip
                    flex
                    label="Apply"
                    active
                    disabled={!value.trim()}
                    onPress={() => {
                      const m = { ...typing, text: value.trim() };
                      if (selected >= 0) replace(m);
                      else add(m);
                      setTyping(null);
                    }}
                  />
                </View>
              </View>
            </KeyboardAvoidingView>
          </Modal>
        )}
      </SafeAreaView>
    </Modal>
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#071311" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
  },
  btn: {
    paddingHorizontal: 11,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1c3532",
    borderRadius: 14,
  },
  hint: { color: "#b5ccc9", fontSize: 14, textAlign: "center", marginTop: 9 },
  colour: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  shade: {
    flex: 1,
    backgroundColor: "#000a",
    justifyContent: "center",
    padding: 18,
  },
  panel: { backgroundColor: "#112321", borderRadius: 18, padding: 12 },
  input: {
    color: "white",
    fontSize: 18,
    padding: 12,
    backgroundColor: "#071311",
    borderRadius: 12,
  },
  zoom: {
    position: "absolute",
    top: 10,
    right: 10,
    padding: 6,
    color: mint,
    backgroundColor: "#071311cc",
    borderRadius: 6,
  },
});
