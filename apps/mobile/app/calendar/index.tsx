import { BackButton } from "../../components/theme/TouchControls";
import {AgendaFilter} from "../../components/Daybook";
import {dayKeyOfDate} from "@jmssaas/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  categoryForEvent,
  DEFAULT_CALENDAR_CATEGORY_COLORS,
  type CalendarCategoryColors,
  type CalendarEvent,
} from "@jmssaas/shared";
import { useAuth } from "../../lib/auth-context";
import { useIsOnline } from "../../lib/connectivity";
import { useRefetchOnFocus, useSupabaseFetch } from "../../lib/use-supabase-fetch";
import { supabase } from "../../lib/supabase";
import {
  addDays,
  addMonths,
  isSameDay,
  monthGridDays,
  startOfMonth,
  startOfWeek,
} from "../../lib/datetime";
import { getErrorMessage } from "../../lib/errors";
import { pushCalendarEventUpsert } from "../../lib/google-calendar-sync";
import { CalendarTimeGrid, type EventTimes } from "../../components/CalendarTimeGrid";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";
import { ThemedRequiresConnectionNotice } from "../../components/theme/ThemedRequiresConnectionNotice";

type ViewMode = "day" | "week" | "month" | "year";
const VIEW_MODES: ViewMode[] = ["day", "week", "month", "year"];
const VIEW_MODE_LABELS: Record<ViewMode, string> = { day: "Day", week: "Week", month: "Month", year: "Year" };
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const UNDO_MS = 8000;

type CalendarEventRow = CalendarEvent & {
  job_cards: { assigned_technician_id: string | null } | null;
  tasks: { assigned_to: string | null } | null;
};

export default function CalendarScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const isOnline = useIsOnline();
  const styles = useThemedStyles(createStyles);

  const { data: events, loading, refetch } = useSupabaseFetch<CalendarEventRow[]>(async () => {
    const { data, error } = await supabase.from("calendar_events").select("*, job_cards(assigned_technician_id), tasks(assigned_to)").order("start_at", { ascending: true });
    if (error) throw error;
    const rows = (data ?? []) as CalendarEventRow[];

    // Every 'google_personal' row's base title is always the literal
    // 'Busy' placeholder (see the migration's own comment on why) -
    // overlay the real title for whichever of these belong to the signed-
    // in user. calendar_event_personal_details' owner-only RLS means this
    // query only ever returns the caller's own rows regardless of who
    // else's personal events are mixed into `rows` above, so no extra
    // filtering is needed here.
    const { data: ownDetails } = await supabase.from("calendar_event_personal_details").select("calendar_event_id, title");
    if (ownDetails && ownDetails.length > 0) {
      const titleByEventId = new Map(ownDetails.map((d) => [d.calendar_event_id, d.title]));
      for (const row of rows) {
        const ownTitle = titleByEventId.get(row.id);
        if (ownTitle) row.title = ownTitle;
      }
    }

    return rows;
  }, [isOnline]);
  useRefetchOnFocus(refetch);

  // Same admin-configurable per-category colors desktop's calendar reads
  // from tenants.calendar_category_colors (see Settings' "Calendar colors"
  // section) - mobile previously showed every event identically regardless
  // of category, the one piece of the desktop calendar overhaul that never
  // made it here.
  const { data: categoryColors } = useSupabaseFetch<CalendarCategoryColors>(async () => {
    if (!profile) return DEFAULT_CALENDAR_CATEGORY_COLORS;
    const { data, error } = await supabase.from("tenants").select("calendar_category_colors").eq("id", profile.tenant_id).single();
    if (error) throw error;
    return (data.calendar_category_colors as CalendarCategoryColors) ?? DEFAULT_CALENDAR_CATEGORY_COLORS;
  }, [profile?.tenant_id]);
  const colorFor = (event: CalendarEvent) => (categoryColors ?? DEFAULT_CALENDAR_CATEGORY_COLORS)[categoryForEvent(event)];

  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [anchor, setAnchor] = useState(new Date());

  const [query,setQuery]=useState("");
  // Dragged bookings show at their new time straight away; each entry is
  // dropped once a fetch that includes the save has come back.
  const [movedTimes, setMovedTimes] = useState<Record<string, EventTimes>>({});
  const [undo, setUndo] = useState<{ id: string; title: string; from: EventTimes; to: EventTimes } | null>(null);
  const savingIds = useRef(new Set<string>());
  useEffect(() => {
    setMovedTimes((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => savingIds.current.has(id))));
  }, [events]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  const visible = useMemo(
    () =>
      (events ?? [])
        .filter((e) => [e.title, e.location].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
        .map((e) => (movedTimes[e.id] ? { ...e, ...movedTimes[e.id] } : e)),
    [events, query, movedTimes]
  );
  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventRow[]>();
    for (const event of visible) {
      const key = new Date(event.start_at).toDateString();
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(event);
    }
    return map;
  }, [visible]);

  const eventsOn = (day: Date) => eventsByDay.get(day.toDateString()) ?? [];

  const goToday = () => setAnchor(new Date());
  const shiftAnchor = (direction: 1 | -1) => {
    if (viewMode === "day") setAnchor((d) => addDays(d, direction));
    else if (viewMode === "week") setAnchor((d) => addDays(d, 7 * direction));
    else if (viewMode === "month") setAnchor((d) => addMonths(d, direction));
    else setAnchor((d) => new Date(d.getFullYear() + direction, d.getMonth(), 1));
  };

  const openDay = (day: Date) => {
    setAnchor(day);
    setViewMode("day");
  };

  const openMonth = (monthDate: Date) => {
    setAnchor(monthDate);
    setViewMode("month");
  };

  // Same rule as the calendar_events update policy: nobody else's row would
  // actually save, so don't let it be picked up.
  const canMove = (event: CalendarEventRow) =>
    event.source !== "google_personal" &&
    (profile?.role === "admin" ||
      (!!profile && (event.job_cards?.assigned_technician_id === profile.id || event.tasks?.assigned_to === profile.id)));

  // A dragged occurrence of a repeating booking moves on its own, same as
  // editing its time on this app's event screen does.
  const moveEvent = async (event: Pick<CalendarEventRow, "id" | "title">, from: EventTimes, to: EventTimes, isUndo = false) => {
    if (savingIds.current.has(event.id)) return;
    savingIds.current.add(event.id);
    setUndo(null);
    setMovedTimes((prev) => ({ ...prev, [event.id]: to }));
    try {
      const { data, error } = await supabase.from("calendar_events").update(to).eq("id", event.id).select("id");
      if (error) throw error;
      // RLS refuses an update by matching no rows, not with an error.
      if (!data || data.length === 0) throw new Error("It may have been deleted, or isn't yours to change.");
      void pushCalendarEventUpsert(event.id);
      if (!isUndo) setUndo({ id: event.id, title: event.title, from, to });
    } catch (e) {
      setMovedTimes(({ [event.id]: _failed, ...rest }) => rest);
      Alert.alert("Booking not moved", getErrorMessage(e, "Check your connection and try again."));
    } finally {
      savingIds.current.delete(event.id);
      if (savingIds.current.size === 0) void refetch();
    }
  };

  const renderTimeGrid = (days: Date[]) => (
    <CalendarTimeGrid
      days={days}
      events={visible}
      colorFor={colorFor}
      canMove={(event) => canMove(event) && !savingIds.current.has(event.id)}
      onOpenEvent={(event) => router.push(`/calendar/${event.id}`)}
      onOpenDay={openDay}
      onMoveEvent={(event, to) => void moveEvent(event, { start_at: event.start_at, end_at: event.end_at }, to)}
    />
  );
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i));

  const renderMonthView = () => {
    const gridDays = monthGridDays(startOfMonth(anchor));
    const today = new Date();
    return (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.monthViewContent}>
        <Text style={styles.monthHeading}>{`${MONTH_LABELS[anchor.getMonth()]} ${anchor.getFullYear()}`}</Text>
        <View style={styles.weekdayHeaderRow}>
          {WEEKDAY_LABELS.map((label) => (
            <Text key={label} style={styles.weekdayHeaderText}>{label}</Text>
          ))}
        </View>
        <View style={styles.monthGrid}>
          {gridDays.map((day) => {
            const inMonth = day.getMonth() === anchor.getMonth();
            const dayEvents = eventsOn(day);
            return (
              <Pressable
                key={day.toDateString()}
                style={styles.monthCell}
                onPress={() => openDay(day)}
              >
                <Text
                  style={[
                    styles.monthCellText,
                    !inMonth && styles.monthCellTextMuted,
                    isSameDay(day, today) && styles.todayBadge,
                  ]}
                >
                  {day.getDate()}
                </Text>
                {dayEvents.length > 0 ? (
                  <View style={[styles.monthCellDot, { backgroundColor: colorFor(dayEvents[0]) }]} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    );
  };

  const renderYearView = () => {
    const year = anchor.getFullYear();
    return (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.yearViewContent}>
        <View style={styles.yearGrid}>
          {MONTH_LABELS.map((label, i) => {
            const monthDate = new Date(year, i, 1);
            const count = visible.filter(
              (e) => new Date(e.start_at).getFullYear() === year && new Date(e.start_at).getMonth() === i
            ).length;
            return (
              <Pressable key={label} style={styles.yearTile} onPress={() => openMonth(monthDate)}>
                <Text style={styles.yearTileLabel}>{label}</Text>
                <Text style={styles.yearTileCount}>{count} event{count === 1 ? "" : "s"}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    );
  };

  const heading =
    viewMode === "day"
      ? anchor.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
      : viewMode === "week"
        ? `Week of ${startOfWeek(anchor).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}`
        : viewMode === "month"
          ? `${MONTH_LABELS[anchor.getMonth()]} ${anchor.getFullYear()}`
          : String(anchor.getFullYear());

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <BackButton onPress={() => router.canGoBack()?router.back():router.navigate("/")} />
          <Text style={styles.title}>Calendar</Text>
          {profile?.role === "admin" ? (
            <Pressable style={styles.addButton} onPress={() => router.push({pathname:"/calendar/new",params:{date:dayKeyOfDate(anchor)}})} hitSlop={8}>
              <Text style={styles.addButtonText}>+</Text>
            </Pressable>
          ) : (
            <View style={styles.addButtonSpacer} />
          )}
        </View>

        {!isOnline ? (
          <ThemedRequiresConnectionNotice label="Calendar" />
        ) : (
          <>
            <View style={{paddingHorizontal:12,paddingTop:8}}><AgendaFilter value={query} change={setQuery}/></View>
            <View style={styles.viewModeRow}>
              {VIEW_MODES.map((mode) => (
                <Pressable
                  key={mode}
                  accessibilityRole="button"
                  accessibilityState={{selected:viewMode === mode}}
                  style={[styles.viewModeChip, viewMode === mode && styles.viewModeChipActive]}
                  onPress={() => setViewMode(mode)}
                >
                  <Text style={[styles.viewModeChipText, viewMode === mode && styles.viewModeChipTextActive]}>
                    {VIEW_MODE_LABELS[mode]}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.navRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={"Previous " + viewMode} onPress={() => shiftAnchor(-1)} style={styles.navButton}>
                <Text style={styles.navButtonText}>‹</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityHint="Go to today" onPress={goToday} style={styles.navHeading}>
                <Text style={styles.navHeadingText}>{heading}</Text><Text style={styles.link}>Today</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={"Next " + viewMode} onPress={() => shiftAnchor(1)} style={styles.navButton}>
                <Text style={styles.navButtonText}>›</Text>
              </Pressable>
            </View>

            {/* Only the first load blanks the screen - a refetch after a drag
                or on returning here must not lose the scroll position. */}
            {events || !loading ? (
              <>
                {viewMode === "day" ? renderTimeGrid([anchor]) : null}
                {viewMode === "week" ? renderTimeGrid(weekDays) : null}
                {viewMode === "month" ? renderMonthView() : null}
                {viewMode === "year" ? renderYearView() : null}
              </>
            ) : (
              <Text style={styles.empty}>Loading...</Text>
            )}

            {undo ? (
              <View style={styles.undoBar} accessibilityLiveRegion="polite">
                <Text style={styles.undoText} numberOfLines={2}>
                  {undo.title} moved to{" "}
                  {new Date(undo.to.start_at).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </Text>
                <Pressable accessibilityRole="button" hitSlop={8} style={styles.undoButton} onPress={() => void moveEvent(undo, undo.to, undo.from, true)}>
                  <Text style={styles.link}>Undo</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        )}
      </SafeAreaView>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 4,
      gap: 6,
    },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 7, fontWeight: "700" as const, color: tokens.textPrimary, letterSpacing: 1, flex: 1, ...mono },
    addButton: {
      width: 44,
      height: 44,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tokens.accent,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      backgroundColor: tokens.accentGlow,
    },
    addButtonSpacer: { width: 44, height: 44 },
    addButtonText: { color: tokens.accent, fontSize: 22, fontWeight: "700" as const, marginTop: -2, ...mono },
    viewModeRow: { flexDirection: "row" as const, gap: 8, padding: 12, paddingBottom: 4 },
    viewModeChip: { flex: 1, minHeight:44, justifyContent:"center" as const, paddingVertical: 12, borderRadius: 22, borderWidth: 1, borderColor: tokens.border, backgroundColor: tokens.surface, alignItems: "center" as const },
    viewModeChipActive: { backgroundColor: tokens.accentGlow, borderColor: tokens.accent },
    viewModeChipText: { color: tokens.textMuted, fontWeight: "600" as const, fontSize: font.label, ...mono },
    viewModeChipTextActive: { color: tokens.accent },
    navRow: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: tokens.border,
    },
    navButton: { width:44, minHeight:44, alignItems:"center" as const, justifyContent:"center" as const, borderRadius:16, backgroundColor:tokens.accentGlow },
    navButtonText: { fontSize: 22, color: tokens.accent, fontWeight: "700" as const, ...mono },
    navHeading: { flex: 1, alignItems: "center" as const },
    navHeadingText: { textAlign:"center" as const, fontSize: font.body, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    monthViewContent: { padding: 12, margin:10, borderRadius:20,backgroundColor:tokens.surface },
    monthHeading: { fontSize: font.title - 1, fontWeight: "700" as const, color: tokens.textPrimary, marginBottom: 10, textAlign: "center" as const, ...mono },
    weekdayHeaderRow: { flexDirection: "row" as const },
    weekdayHeaderText: { flex: 1, textAlign: "center" as const, color: tokens.textMuted, fontSize: font.label - 1, fontWeight: "600" as const, ...mono },
    monthGrid: { flexDirection: "row" as const, flexWrap: "wrap" as const },
    monthCell: { width: `${100 / 7}%` as const, aspectRatio: 1, alignItems: "center" as const, justifyContent: "center" as const, gap: 4 },
    monthCellText: { fontSize: font.body - 1, color: tokens.textPrimary, ...mono },
    monthCellTextMuted: { color: tokens.border },
    todayBadge: { color: tokens.accent, fontWeight: "800" as const },
    monthCellDot: { width: 5, height: 5, borderRadius: 14, backgroundColor: tokens.accent },
    yearViewContent: { padding: 16 },
    yearGrid: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 12 },
    yearTile: { width: "30%" as const, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border, borderRadius: 16, padding: 12, gap: 4 },
    yearTileLabel: { fontWeight: "700" as const, fontSize: font.body - 1, color: tokens.textPrimary, ...mono },
    yearTileCount: { color: tokens.textMuted, fontSize: font.label, ...mono },
    undoBar: {
      position: "absolute" as const,
      left: 12,
      right: 12,
      bottom: 16,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 12,
      paddingLeft: 16,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: tokens.accent,
      backgroundColor: tokens.surface,
    },
    undoText: { flex: 1, color: tokens.textPrimary, fontSize: font.label, paddingVertical: 10, ...mono },
    undoButton: { minHeight: 48, paddingHorizontal: 16, justifyContent: "center" as const },
    empty: { textAlign: "center" as const, color: tokens.textMuted, padding: 16, ...mono },
  };
}
