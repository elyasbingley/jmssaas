import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, ScrollView, Text, View } from "react-native";
import { layoutCalendarDay, moveCalendarEvent, type CalendarEvent } from "@jmssaas/shared";
import { formatEventTimeRange, isSameDay } from "../lib/datetime";
import { useThemedStyles, type StyleTheme } from "../lib/use-themed-styles";

export type EventTimes = { start_at: string; end_at: string };

const HOUR_HEIGHT = 72; // 18px per quarter hour - enough to aim at with a thumb
const GUTTER = 46; // hour labels
const MIN_BLOCK_HEIGHT = 18;
const LONG_PRESS_MS = 300;
const EDGE_ZONE = 56; // px from the grid's top/bottom edge that auto-scrolls
const QUARTERS = Array.from({ length: 24 * 4 }, (_, i) => i);

function hourLabel(hour: number): string {
  if (hour === 0) return "";
  if (hour === 12) return "12 pm";
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}

const shortTime = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });

interface Drag<T> {
  event: T;
  dayIndex: number;
  startX: number;
  startY: number;
  startScroll: number;
  x: number;
  y: number;
  to: EventTimes | null;
}

// The hour grid behind the calendar's Day (one column) and Week (seven)
// views. Tap a booking to open it; press and hold to pick it up, then drag
// it to any quarter hour. A plain swipe still scrolls.
//
// Built on Pressable's long press plus a PanResponder that takes the touch
// over only while something is held - no gesture library, so this can ship
// without a new native build.
export function CalendarTimeGrid<T extends CalendarEvent>({
  days,
  events,
  colorFor,
  canMove,
  onOpenEvent,
  onOpenDay,
  onMoveEvent,
}: {
  days: Date[];
  events: T[];
  colorFor: (event: T) => string;
  canMove: (event: T) => boolean;
  onOpenEvent: (event: T) => void;
  onOpenDay: (day: Date) => void;
  onMoveEvent: (event: T, to: EventTimes) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const single = days.length === 1;

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const scrollRef = useRef<ScrollView>(null);
  const viewportRef = useRef<View>(null);
  const viewport = useRef({ top: 0, height: 0 });
  const scrollY = useRef(0);
  const gridWidth = useRef(0);
  const landed = useRef(false);

  const [held, setHeld] = useState<{ event: T; times: EventTimes } | null>(null);
  const drag = useRef<Drag<T> | null>(null);
  const panOwnsTouch = useRef(false);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const update = () => {
    const d = drag.current;
    if (!d || gridWidth.current === 0) return;
    const dayWidth = gridWidth.current / days.length;
    const target = Math.max(0, Math.min(days.length - 1, d.dayIndex + Math.round((d.x - d.startX) / dayWidth)));
    const minutes = ((d.y - d.startY + scrollY.current - d.startScroll) / HOUR_HEIGHT) * 60;
    const to = moveCalendarEvent(d.event, target - d.dayIndex, minutes);
    if (to?.start_at === d.to?.start_at) return;
    d.to = to;
    setHeld({ event: d.event, times: to ?? d.event });
  };

  const edgeScroll = () => {
    const d = drag.current;
    if (!d) return;
    const { top, height } = viewport.current;
    const past = Math.min(0, d.y - top - EDGE_ZONE) + Math.max(0, d.y - (top + height) + EDGE_ZONE);
    if (past !== 0 && height > 0) {
      const next = Math.max(0, Math.min(24 * HOUR_HEIGHT - height, scrollY.current + Math.max(-10, Math.min(10, past / 5))));
      if (next !== scrollY.current) {
        scrollY.current = next;
        scrollRef.current?.scrollTo({ y: next, animated: false });
        update();
      }
    }
    frame.current = requestAnimationFrame(edgeScroll);
  };

  const pickUp = (event: T, dayIndex: number, x: number, y: number) => {
    if (!canMove(event)) return;
    panOwnsTouch.current = false;
    viewportRef.current?.measureInWindow((_x, top, _w, height) => {
      viewport.current = { top, height };
    });
    drag.current = { event, dayIndex, startX: x, startY: y, startScroll: scrollY.current, x, y, to: null };
    setHeld({ event, times: event });
  };

  const putDown = (save: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    setHeld(null);
    if (save && d.to) onMoveEvent(d.event, d.to);
  };

  // The responder is created once, so it reaches this render's functions
  // through a ref.
  const latest = useRef({ update, putDown, edgeScroll });
  latest.current = { update, putDown, edgeScroll };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: () => {
          if (!drag.current) return false;
          panOwnsTouch.current = true;
          return true;
        },
        onPanResponderGrant: () => {
          cancelAnimationFrame(frame.current);
          latest.current.edgeScroll();
        },
        onPanResponderMove: (e) => {
          if (!drag.current) return;
          drag.current.x = e.nativeEvent.pageX;
          drag.current.y = e.nativeEvent.pageY;
          latest.current.update();
        },
        onPanResponderRelease: () => latest.current.putDown(true),
        onPanResponderTerminate: () => latest.current.putDown(false),
        onPanResponderTerminationRequest: () => false,
      }),
    []
  );

  const allDay = days.map((day) => events.filter((e) => e.all_day && isSameDay(new Date(e.start_at), day)));

  return (
    <View style={styles.fill} {...pan.panHandlers}>
      <View style={styles.dayRow}>
        <View style={styles.gutter} />
        {days.map((day) => {
          const today = isSameDay(day, now);
          return (
            <Pressable
              key={day.toDateString()}
              style={styles.dayHeader}
              disabled={single}
              onPress={() => onOpenDay(day)}
              accessibilityRole={single ? "header" : "button"}
              accessibilityLabel={day.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}
            >
              <Text style={[styles.weekday, today && styles.todayText]}>
                {day.toLocaleDateString("en-AU", { weekday: single ? "long" : "short" })}
              </Text>
              <View style={[styles.dateBadge, today && styles.todayBadge]}>
                <Text style={[styles.dateText, today && styles.todayBadgeText]}>{day.getDate()}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {allDay.some((list) => list.length > 0) ? (
        <View style={styles.dayRow}>
          <View style={styles.gutter} />
          {allDay.map((list, i) => (
            <View key={days[i]?.toDateString()} style={styles.allDayColumn}>
              {list.map((event) => (
                <Pressable
                  key={event.id}
                  accessibilityRole="button"
                  style={[styles.allDayChip, { backgroundColor: colorFor(event) }]}
                  onPress={() => onOpenEvent(event)}
                >
                  <Text numberOfLines={1} style={styles.blockTitle}>
                    {event.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      ) : null}

      <View ref={viewportRef} style={styles.fill} collapsable={false}>
        <ScrollView
          ref={scrollRef}
          scrollEnabled={!held}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          onScroll={(e) => {
            // While dragging, edgeScroll is the one moving it.
            if (!drag.current) scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          onContentSizeChange={() => {
            // Land about two hours before now if today is showing, else 7 am.
            if (landed.current) return;
            landed.current = true;
            const hour = days.some((day) => isSameDay(day, now)) ? Math.max(0, now.getHours() - 2) : 7;
            scrollY.current = hour * HOUR_HEIGHT;
            scrollRef.current?.scrollTo({ y: scrollY.current, animated: false });
          }}
        >
          <View style={styles.grid}>
            <View style={styles.gutter}>
              {QUARTERS.filter((q) => q % 4 === 0).map((q) => (
                <Text key={q} style={[styles.hourLabel, { top: (q / 4) * HOUR_HEIGHT - 7 }]}>
                  {hourLabel(q / 4)}
                </Text>
              ))}
            </View>
            <View style={styles.columns} onLayout={(e) => (gridWidth.current = e.nativeEvent.layout.width)}>
              <View style={styles.lines} pointerEvents="none">
                {QUARTERS.map((q) => (
                  <View
                    key={q}
                    style={[styles.line, q % 4 === 0 ? styles.hourLine : q % 2 === 0 ? styles.halfLine : styles.quarterLine, { top: (q / 4) * HOUR_HEIGHT }]}
                  />
                ))}
              </View>
              {days.map((day, dayIndex) => (
                <View key={day.toDateString()} style={styles.column}>
                  {layoutCalendarDay(day, events).map(({ event, startMin, endMin, column, totalColumns }) => {
                    const height = Math.max(((endMin - startMin) / 60) * HOUR_HEIGHT, MIN_BLOCK_HEIGHT);
                    const lines = Math.max(1, Math.floor((height - 4) / 13));
                    return (
                      <Pressable
                        key={event.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${event.title}, ${formatEventTimeRange(event.start_at, event.end_at, false)}`}
                        accessibilityHint={canMove(event) ? "Opens the booking. Press and hold to move it." : "Opens the booking."}
                        delayLongPress={LONG_PRESS_MS}
                        onPress={() => onOpenEvent(event)}
                        onLongPress={(e) => pickUp(event, dayIndex, e.nativeEvent.pageX, e.nativeEvent.pageY)}
                        onPressOut={() => {
                          // Held, then let go without moving. Once it has
                          // moved the PanResponder decides instead.
                          if (!panOwnsTouch.current) putDown(false);
                        }}
                        style={[
                          styles.block,
                          {
                            top: (startMin / 60) * HOUR_HEIGHT,
                            height,
                            left: `${(column / totalColumns) * 100}%`,
                            width: `${100 / totalColumns}%`,
                            backgroundColor: colorFor(event),
                          },
                          held?.event.id === event.id && styles.blockHeld,
                        ]}
                      >
                        <Text numberOfLines={single ? 1 : lines} style={styles.blockTitle}>
                          {event.title}
                        </Text>
                        {single && lines >= 2 ? (
                          <Text numberOfLines={1} style={styles.blockMeta}>
                            {formatEventTimeRange(event.start_at, event.end_at, false)}
                          </Text>
                        ) : null}
                        {single && lines >= 3 && event.location ? (
                          <Text numberOfLines={1} style={styles.blockMeta}>
                            {event.location}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}

                  {isSameDay(day, now) ? (
                    <View pointerEvents="none" style={[styles.nowLine, { top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_HEIGHT }]} />
                  ) : null}

                  {held
                    ? layoutCalendarDay(day, [{ ...held.event, ...held.times }]).map(({ event, startMin, endMin }) => (
                        <View
                          key="held"
                          testID="held-booking"
                          pointerEvents="none"
                          style={[
                            styles.ghost,
                            {
                              top: (startMin / 60) * HOUR_HEIGHT,
                              height: Math.max(((endMin - startMin) / 60) * HOUR_HEIGHT, MIN_BLOCK_HEIGHT),
                              backgroundColor: colorFor(event),
                            },
                          ]}
                        >
                          <Text numberOfLines={single ? 1 : 3} style={styles.blockTitle}>
                            {event.title}
                          </Text>
                        </View>
                      ))
                    : null}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>

        {/* Kept clear of the finger, which covers the booking itself. */}
        {held ? (
          <View pointerEvents="none" style={styles.timePill}>
            <Text style={styles.timePillText} testID="held-time">
              {single ? "" : `${new Date(held.times.start_at).toLocaleDateString("en-AU", { weekday: "short", day: "numeric" })}, `}
              {shortTime(held.times.start_at)} – {shortTime(held.times.end_at)}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    fill: { flex: 1 },
    dayRow: { flexDirection: "row" as const, borderBottomWidth: 1, borderBottomColor: tokens.border },
    gutter: { width: GUTTER },
    dayHeader: { flex: 1, minHeight: 48, alignItems: "center" as const, justifyContent: "center" as const, paddingVertical: 4, gap: 2 },
    weekday: { fontSize: 11, color: tokens.textMuted, fontWeight: "600" as const, ...mono },
    todayText: { color: tokens.accent },
    dateBadge: { minWidth: 26, height: 26, borderRadius: 13, alignItems: "center" as const, justifyContent: "center" as const },
    todayBadge: { backgroundColor: tokens.accent },
    dateText: { fontSize: font.label, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    todayBadgeText: { color: tokens.background },
    allDayColumn: { flex: 1, minWidth: 0, padding: 2, gap: 2 },
    allDayChip: { minHeight: 24, borderRadius: 6, paddingHorizontal: 4, justifyContent: "center" as const },
    grid: { flexDirection: "row" as const, height: 24 * HOUR_HEIGHT },
    hourLabel: { position: "absolute" as const, right: 6, fontSize: 10, color: tokens.textMuted, ...mono },
    columns: { flex: 1, flexDirection: "row" as const },
    lines: { position: "absolute" as const, top: 0, bottom: 0, left: 0, right: 0 },
    line: { position: "absolute" as const, left: 0, right: 0, height: 1, backgroundColor: tokens.border },
    hourLine: { opacity: 1 },
    halfLine: { opacity: 0.45 },
    quarterLine: { opacity: 0.18 },
    column: { flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: tokens.border },
    block: {
      position: "absolute" as const,
      overflow: "hidden" as const,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: tokens.background,
      paddingHorizontal: 3,
      paddingVertical: 1,
    },
    blockHeld: { opacity: 0.35 },
    blockTitle: { fontSize: 11, lineHeight: 13, fontWeight: "700" as const, color: "#fff", ...mono },
    blockMeta: { fontSize: 11, lineHeight: 13, color: "rgba(255,255,255,0.85)", ...mono },
    ghost: {
      position: "absolute" as const,
      left: 0,
      right: 0,
      zIndex: 10,
      elevation: 8,
      overflow: "hidden" as const,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: tokens.accent,
      paddingHorizontal: 3,
    },
    nowLine: { position: "absolute" as const, left: 0, right: 0, height: 2, backgroundColor: tokens.danger },
    timePill: {
      position: "absolute" as const,
      top: 10,
      alignSelf: "center" as const,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: tokens.accent,
      backgroundColor: tokens.surface,
    },
    timePillText: { fontSize: font.body, fontWeight: "700" as const, color: tokens.accent, ...mono },
  };
}
