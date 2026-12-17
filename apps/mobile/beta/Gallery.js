import React, { useEffect, useState, useRef } from "react";
import {
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chip, Editor, Picture } from "./Markup";
import { db } from "./db";
import { folders, folderName, move, swap } from "./store";
import { page } from "./drawing";

function Viewer({ album, start, close, reduce }) {
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(start),
    [editing, setEditing] = useState(false),
    [original, setOriginal] = useState(false);
  const [refresh, bump] = useState(0),
    [moving, setMoving] = useState(false);
  const list = useRef(null);
  const current = album[index];
  function go(i) {
    if (i < 0 || i >= album.length) return;
    setIndex(i);
    list.current?.scrollToIndex({ index: i, animated: !reduce });
  }
  function settle(e) {
    const x = e.nativeEvent.contentOffset.x;
    setIndex(page(x, width, album.length));
    setMoving(false);
  }
  return (
    <Modal
      visible
      onRequestClose={() => close(index)}
      animationType={reduce ? "none" : "fade"}
    >
      <SafeAreaView style={s.screen}>
        <View style={s.row}>
          <Text style={s.count}>
            {current.job} / {index + 1} of {album.length}
          </Text>
          <Chip label="Done" onPress={() => close(index)} />
        </View>
        <FlatList
          key={width}
          horizontal
          ref={list}
          pagingEnabled
          style={{ flex: 1 }}
          data={album}
          initialNumToRender={1}
          windowSize={3}
          maxToRenderPerBatch={2}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({
            length: width,
            offset: i * width,
            index: i,
          })}
          keyExtractor={(p) => String(p.id)}
          onScrollBeginDrag={() => setMoving(true)}
          onMomentumScrollEnd={settle}
          onScroll={(e) => {
            const x = e.nativeEvent.contentOffset.x / width;
            if (Math.abs(x - Math.round(x)) < 0.002) settle(e);
          }}
          scrollEventThrottle={32}
          onScrollEndDrag={(e) => {
            const x = e.nativeEvent.contentOffset.x / width;
            if (Math.abs(x - Math.round(x)) < 0.002) settle(e);
          }}
          showsHorizontalScrollIndicator={false}
          renderItem={({ item }) => (
            <View style={{ width, flex: 1 }}>
              <Picture photo={item} original={original} refresh={refresh} />
            </View>
          )}
        />
        <View style={s.row}>
          <Chip
            label="‹"
            disabled={index === 0}
            onPress={() => go(index - 1)}
          />
          <Chip
            flex
            label="Original"
            active={original}
            onPress={() => setOriginal(true)}
          />
          <Chip
            flex
            label="Markup"
            active={!original}
            onPress={() => setOriginal(false)}
          />
          <Chip
            label="›"
            disabled={index === album.length - 1}
            onPress={() => go(index + 1)}
          />
        </View>
        <View style={s.row}>
          <Chip
            flex
            label="Edit markup"
            active
            disabled={moving}
            onPress={() => setEditing(true)}
          />
        </View>
        {editing && (
          <Editor
            photo={current}
            onClose={(saved) => {
              setEditing(false);
              if (saved) {
                setOriginal(false);
                bump((n) => n + 1);
              }
            }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}
export function Gallery({ album, job, refresh, reduce }) {
  const [groups, setGroups] = useState([]),
    [folder, filter] = useState("all"),
    [open, setOpen] = useState(null);
  const [chosen, setChosen] = useState([]),
    [mode, setMode] = useState(null),
    [name, setName] = useState(""),
    [renaming, rename] = useState(null);
  const [busy, setBusy] = useState(false);
  const strip = useRef(null),
    lock = useRef(false);
  useEffect(() => {
    let live = true;
    folders(db, job)
      .then((rows) => {
        if (live) setGroups(rows);
      })
      .catch(() => Alert.alert("Couldn’t load folders"));
    return () => {
      live = false;
    };
  }, [job]);
  const shown =
    folder === "all" ? album : album.filter((p) => p.folder === folder);
  function toggle(uri) {
    setChosen((old) =>
      old.includes(uri) ? old.filter((x) => x !== uri) : [...old, uri],
    );
  }
  async function apply(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
      setGroups(await folders(db, job));
    } catch {
      Alert.alert(
        "Couldn’t update folders",
        "Use a unique name for each folder and try again.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function transfer(id) {
    apply(async () => {
      await move(db, job, chosen, id);
      await refresh();
      setChosen([]);
      setMode(null);
      filter(id);
    });
  }
  function finishView(i) {
    setOpen(null);
    strip.current?.scrollToIndex({
      index: i,
      viewPosition: 0.5,
      animated: !reduce,
    });
    refresh().catch(() =>
      Alert.alert("Reload the job to see your markup badge."),
    );
  }
  return (
    <>
      <View style={s.head}>
        <Text style={s.meta}>PHOTOS / {shown.length}</Text>
        <Chip
          label={chosen.length ? "Cancel" : "Folders"}
          onPress={() => {
            if (chosen.length) setChosen([]);
            else {
              rename(null);
              setName("");
              setMode("manage");
            }
          }}
        />
      </View>
      {groups.length > 0 && !chosen.length && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 7 }}
        >
          {[
            { id: "all", name: "All photos" },
            { id: null, name: "Unfiled" },
            ...groups,
          ].map((g) => (
            <Chip
              key={String(g.id)}
              active={folder === g.id}
              label={g.name}
              onPress={() => filter(g.id)}
            />
          ))}
        </ScrollView>
      )}
      {shown.length ? (
        <FlatList
          key={String(folder)}
          ref={strip}
          horizontal
          data={shown}
          keyExtractor={(p) => String(p.id)}
          initialNumToRender={4}
          windowSize={3}
          showsHorizontalScrollIndicator={false}
          getItemLayout={(_, i) => ({ length: 118, offset: 118 * i, index: i })}
          renderItem={({ item: p, index }) => (
            <Pressable
              style={s.thumb}
              accessibilityRole="button"
              accessibilityLabel={"View photo " + (index + 1)}
              onLongPress={() => toggle(p.uri)}
              onPress={() => (chosen.length ? toggle(p.uri) : setOpen(index))}
            >
              <Image
                source={{ uri: p.uri }}
                style={StyleSheet.absoluteFill}
                resizeMethod="resize"
              />
              {!!p.marked && <Text style={s.badge}>Markup</Text>}
              {chosen.includes(p.uri) && (
                <View style={s.check}>
                  <Text style={s.tick}>✓</Text>
                </View>
              )}
            </Pressable>
          )}
        />
      ) : (
        <Text style={s.hint}>
          {album.length
            ? "No photos here yet. Hold a photo in All photos to move it."
            : "Take a photo or choose one from your phone."}
        </Text>
      )}
      {chosen.length > 0 ? (
        <Chip
          active
          label={"Move selected (" + chosen.length + ")"}
          onPress={() => {
            setName("");
            rename(null);
            setMode("move");
          }}
        />
      ) : (
        shown.length > 0 && (
          <Text style={s.hint}>Tap to view · Hold to select</Text>
        )
      )}
      {open != null && (
        <Viewer album={shown} start={open} close={finishView} reduce={reduce} />
      )}
      {mode && (
        <Modal
          visible
          transparent
          onRequestClose={() => {
            if (!busy) setMode(null);
          }}
          animationType={reduce ? "none" : "slide"}
        >
          <SafeAreaView style={s.shade}>
            <View style={s.panel}>
              <View style={s.head}>
                <Text style={s.count}>
                  {mode === "move" ? "Move photos" : "Job folders"}
                </Text>
                <Chip
                  label="Done"
                  disabled={busy}
                  onPress={() => setMode(null)}
                />
              </View>
              <View style={s.head}>
                <TextInput
                  value={name}
                  style={s.input}
                  maxLength={48}
                  placeholder={renaming ? "Rename folder" : "New folder name"}
                  placeholderTextColor="#aac2bd"
                  onChangeText={setName}
                />
                <Chip
                  label={renaming ? "Rename" : "Create"}
                  active
                  disabled={busy || !name.trim()}
                  onPress={() =>
                    apply(async () => {
                      await folderName(db, job, renaming, name);
                      setName("");
                      rename(null);
                    })
                  }
                />
              </View>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 8 }}
              >
                {mode === "move" && (
                  <Chip
                    label="Unfiled"
                    disabled={busy}
                    onPress={() => transfer(null)}
                  />
                )}
                {groups.map((g, i) => (
                  <View key={g.id} style={s.head}>
                    <Chip
                      flex
                      label={g.name}
                      disabled={busy}
                      active={g.id === renaming}
                      onPress={() => {
                        if (mode === "move") transfer(g.id);
                        else {
                          rename(g.id);
                          setName(g.name);
                        }
                      }}
                    />
                    {mode === "manage" && (
                      <>
                        <Chip
                          label="↑"
                          disabled={busy || !i}
                          onPress={() =>
                            apply(() => swap(db, job, g.id, groups[i - 1].id))
                          }
                        />
                        <Chip
                          label="↓"
                          disabled={busy || i === groups.length - 1}
                          onPress={() =>
                            apply(() => swap(db, job, g.id, groups[i + 1].id))
                          }
                        />
                      </>
                    )}
                  </View>
                ))}
              </ScrollView>
              <Text style={s.hint}>
                {mode === "move"
                  ? "Tap a destination to move the selection."
                  : "Tap a folder to rename it. Use the arrows to reorder."}
              </Text>
            </View>
          </SafeAreaView>
        </Modal>
      )}
    </>
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#071311" },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  count: { flex: 1, color: "#eafff9", fontSize: 17, fontWeight: "700" },
  meta: {
    color: "#aac2bd",
    fontFamily: "monospace",
    fontSize: 12,
    fontWeight: "bold",
    letterSpacing: 1.4,
  },
  thumb: {
    width: 108,
    height: 102,
    marginRight: 10,
    backgroundColor: "#1c3532",
    borderRadius: 14,
    overflow: "hidden",
  },
  badge: {
    position: "absolute",
    bottom: 6,
    left: 6,
    padding: 4,
    borderRadius: 6,
    color: "white",
    backgroundColor: "#001c19cc",
    fontSize: 12,
    fontWeight: "700",
  },
  check: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#06252366",
    borderWidth: 3,
    borderRadius: 14,
    borderColor: "#59e8d3",
    alignItems: "flex-end",
  },
  tick: {
    backgroundColor: "#59e8d3",
    color: "#071311",
    fontSize: 20,
    paddingHorizontal: 6,
    borderBottomLeftRadius: 12,
  },
  shade: { flex: 1, backgroundColor: "#0009", justifyContent: "flex-end" },
  panel: {
    padding: 18,
    gap: 16,
    borderRadius: 22,
    maxHeight: "85%",
    backgroundColor: "#112321",
  },
  input: {
    flex: 1,
    color: "white",
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#071311",
  },
  hint: { color: "#aac2bd", fontSize: 14 },
});
