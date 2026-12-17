import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { decode as decodeBase64 } from "base64-arraybuffer";
import { usePowerSync, useQuery } from "@powersync/react";
import { v4 as uuidv4 } from "uuid";
import {
  createTaskNoteSchema,
  createTaskSchema,
  suggestIsUrgent,
  taskQuadrant,
  type Profile,
  type Task,
  type TaskNote,
  type TaskPriority,
  type TaskStatus,
} from "@jmssaas/shared";
import { useAuth } from "../../lib/auth-context";
import { addTaskPhoto } from "../../lib/powersync";
import { supabase } from "../../lib/supabase";
import { useSupabaseFetch } from "../../lib/use-supabase-fetch";
import { axisParam, DEFAULT_TASK_URGENCY_THRESHOLD_DAYS, isOverdue } from "../../lib/task-matrix";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";
import { ThemedModal } from "../../components/theme/ThemedModal";
import { ThemedFormField } from "../../components/theme/ThemedFormField";
import { ThemedDateField } from "../../components/theme/ThemedDateField";
import { ThemedPickerModal } from "../../components/theme/ThemedPickerModal";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { ThemedPhotoAttachments } from "../../components/theme/ThemedPhotoAttachments";
import { QuadrantBadge } from "../../components/theme/QuadrantBadge";
import { QuadrantToggleRow } from "../../components/theme/QuadrantToggleRow";

function parseDate(s: string): Date | null {
  if (!s) return null;
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toDateInput(d: Date | null): string {
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];
const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};
const PRIORITIES: TaskPriority[] = ["low", "medium", "high", "urgent"];
const PRIORITY_LABELS: Record<TaskPriority, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

interface TaskFileWithLocalUri {
  id: string;
  local_uri: string | null;
  file_name: string | null;
  mime_type: string | null;
  upload_state: number | null;
}

export default function TaskDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const powersync = usePowerSync();
  const { profile } = useAuth();
  const styles = useThemedStyles(createStyles);

  const { data: taskRows, isLoading: taskLoading } = useQuery<Task>("SELECT * FROM tasks WHERE id = ?", [id]);
  const task = taskRows[0];

  const { data: notes } = useQuery<TaskNote>(
    "SELECT * FROM task_notes WHERE task_id = ? ORDER BY created_at DESC",
    [id]
  );

  const { data: files } = useQuery<TaskFileWithLocalUri>(
    `SELECT tf.id, tf.file_name, tf.mime_type, a.local_uri, a.state AS upload_state
       FROM task_files tf
       LEFT JOIN attachments a ON a.id = tf.id
      WHERE tf.task_id = ?
      ORDER BY tf.created_at DESC`,
    [id]
  );

  const { data: subtasks } = useQuery<Task>("SELECT * FROM tasks WHERE parent_task_id = ? ORDER BY position_order", [id]);
  const { data: profiles } = useQuery<Profile>("SELECT * FROM profiles ORDER BY full_name");
  const assignedProfile = profiles.find((p) => p.id === task?.assigned_to) ?? null;

  const [noteText, setNoteText] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleStatusChange = async (status: TaskStatus) => {
    await powersync.execute("UPDATE tasks SET status = ? WHERE id = ?", [status, id]);
  };

  const [assigneePickerVisible, setAssigneePickerVisible] = useState(false);
  const handleAssigneeChange = async (p: Profile | null) => {
    await powersync.execute("UPDATE tasks SET assigned_to = ? WHERE id = ?", [p?.id ?? null, id]);
  };

  const handlePriorityChange = async (priority: TaskPriority) => {
    await powersync.execute("UPDATE tasks SET priority = ? WHERE id = ?", [priority, id]);
  };

  // --- Eisenhower Matrix classification ---
  // tenants.task_urgency_threshold_days isn't PowerSync-synced (tenants
  // isn't a local table - see task-matrix.ts), so this is a plain online
  // fetch that falls back to the migration's own default whenever it
  // hasn't resolved yet (offline, or still loading).
  const { data: urgencyThresholdDays } = useSupabaseFetch<number>(async () => {
    if (!profile) return DEFAULT_TASK_URGENCY_THRESHOLD_DAYS;
    const { data, error } = await supabase
      .from("tenants")
      .select("task_urgency_threshold_days")
      .eq("id", profile.tenant_id)
      .single();
    if (error) throw error;
    return data.task_urgency_threshold_days ?? DEFAULT_TASK_URGENCY_THRESHOLD_DAYS;
  }, [profile?.tenant_id]);

  const handleClassify = async (next: { is_urgent: boolean | null; is_important: boolean | null }) => {
    if (!task) return;
    await powersync.execute("UPDATE tasks SET is_urgent = ?, is_important = ? WHERE id = ?", [
      axisParam(next.is_urgent),
      axisParam(next.is_important),
      id,
    ]);
    // Behaviour rule: moving a task into Delegate while unassigned prompts
    // for an assignee - doesn't block if dismissed (the picker just closes
    // and nothing else happens).
    if (taskQuadrant(next) === "delegate" && !task.assigned_to) {
      setAssigneePickerVisible(true);
    }
  };

  // Covers both "no explicit is_urgent yet, but there's a due date" and
  // "deadline creep" (an explicit is_urgent that the due date no longer
  // agrees with) in one computation: suggestIsUrgent() only returns
  // non-null when there's a due date, and comparing it against the task's
  // *current* is_urgent (null or boolean) catches both cases - never
  // applied automatically either way, only ever shown as a dismissable
  // suggestion per the brief.
  const threshold = urgencyThresholdDays ?? DEFAULT_TASK_URGENCY_THRESHOLD_DAYS;
  const suggestion = task ? suggestIsUrgent(task.due_date, threshold) : null;
  const suggestionDiffers = task && suggestion !== null && suggestion !== task.is_urgent;
  const [dismissedSuggestionKey, setDismissedSuggestionKey] = useState<string | null>(null);
  const suggestionKey = task ? `${task.id}:${suggestion}` : null;
  const showSuggestion = Boolean(suggestionDiffers) && suggestionKey !== dismissedSuggestionKey;

  const handleApplySuggestion = () => {
    if (!task || suggestion === null) return;
    handleClassify({ is_urgent: suggestion, is_important: task.is_important });
  };

  // --- Edit task title/description/dates ---
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDueDate, setEditDueDate] = useState<Date | null>(null);
  const [editStartDate, setEditStartDate] = useState<Date | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const openEditModal = () => {
    if (!task) return;
    setEditTitle(task.title);
    setEditDescription(task.description ?? "");
    setEditDueDate(parseDate(task.due_date ?? ""));
    setEditStartDate(parseDate(task.start_date ?? ""));
    setEditError(null);
    setEditModalVisible(true);
  };

  const handleSaveEdit = async () => {
    const result = createTaskSchema.safeParse({
      title: editTitle,
      description: editDescription,
      job_card_id: task?.job_card_id ?? undefined,
      assigned_to: task?.assigned_to ?? undefined,
      due_date: toDateInput(editDueDate) || undefined,
      start_date: toDateInput(editStartDate) || undefined,
    });
    if (!result.success) {
      setEditError(result.error.issues[0]?.message ?? "Invalid task");
      return;
    }

    await powersync.execute(
      "UPDATE tasks SET title = ?, description = ?, due_date = ?, start_date = ?, updated_at = ? WHERE id = ?",
      [result.data.title, result.data.description || null, result.data.due_date || null, result.data.start_date || null, new Date().toISOString(), id]
    );
    setEditModalVisible(false);
  };

  const handleDelete = () => {
    Alert.alert("Delete task", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          await powersync.execute("DELETE FROM tasks WHERE id = ?", [id]);
          router.back();
        },
      },
    ]);
  };

  const handleAddNote = async () => {
    const result = createTaskNoteSchema.safeParse({ task_id: id, body: noteText });
    if (!result.success) {
      setNoteError(result.error.issues[0]?.message ?? "Note can't be empty");
      return;
    }
    if (!profile) return;

    await powersync.execute(
      "INSERT INTO task_notes (id, tenant_id, task_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [uuidv4(), profile.tenant_id, id, profile.id, result.data.body, new Date().toISOString()]
    );
    setNoteText("");
    setNoteError(null);
  };

  const [subtaskTitle, setSubtaskTitle] = useState("");
  const handleAddSubtask = async () => {
    if (!subtaskTitle.trim() || !profile || !task) return;
    const now = new Date().toISOString();
    await powersync.execute(
      `INSERT INTO tasks (id, tenant_id, title, status, parent_task_id, project_id, section_id, position_order, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?)`,
      [uuidv4(), profile.tenant_id, subtaskTitle.trim(), id, task.project_id, task.section_id, subtasks.length, profile.id, now, now]
    );
    setSubtaskTitle("");
  };
  const handleToggleSubtask = async (subtaskId: string, done: boolean) => {
    await powersync.execute("UPDATE tasks SET status = ? WHERE id = ?", [done ? "done" : "todo", subtaskId]);
  };

  const handleUploadPhoto = async (photo: { base64: string; mimeType: string; fileExtension: string }) => {
    if (!profile) return;
    setUploading(true);
    try {
      await addTaskPhoto({
        tenantId: profile.tenant_id,
        taskId: id,
        uploadedBy: profile.id,
        imageArrayBuffer: decodeBase64(photo.base64),
        mediaType: photo.mimeType,
        fileExtension: photo.fileExtension,
      });
    } finally {
      setUploading(false);
    }
  };

  // isLoading only covers the FIRST query result - once PowerSync's local
  // query has resolved at all (even to an empty result set), isLoading is
  // false and task stays undefined forever if this id genuinely isn't in
  // the local sync set. See jobs/[id].tsx's matching fix for why a bare
  // "Loading..." with no back button here traps the person on this screen
  // with no way back short of force-closing the app.
  if (!task) {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <StatusBar style="light" />
        <View style={styles.section}>
          <View style={styles.titleRow}>
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <Text style={styles.link}>‹ Back</Text>
            </Pressable>
          </View>
          <Text style={styles.empty}>{taskLoading ? "Loading..." : "This task couldn't be found - it may have been deleted."}</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={styles.section}>
          <View style={styles.titleRow}>
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <Text style={styles.link}>‹ Back</Text>
            </Pressable>
            <Text style={styles.number}>{task.number ?? "Pending sync"}</Text>
            <Pressable onPress={openEditModal}>
              <Text style={styles.link}>Edit</Text>
            </Pressable>
          </View>
          <Text style={styles.title}>
            {task.is_milestone ? "🔶 " : ""}
            {task.title}
          </Text>
          {task.description ? <Text style={styles.description}>{task.description}</Text> : null}
          {task.start_date ? <Text style={styles.meta}>Starts {task.start_date}</Text> : null}
          {task.due_date ? <Text style={styles.meta}>Due {task.due_date}</Text> : null}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Status</Text>
          <View style={styles.statusRow}>
            {STATUSES.map((status) => (
              <Pressable
                key={status}
                style={[styles.statusChip, task.status === status && styles.statusChipActive]}
                onPress={() => handleStatusChange(status)}
              >
                <Text style={[styles.statusChipText, task.status === status && styles.statusChipTextActive]}>
                  {STATUS_LABELS[status]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Priority</Text>
          <View style={styles.statusRow}>
            {PRIORITIES.map((p) => (
              <Pressable key={p} style={[styles.statusChip, task.priority === p && styles.statusChipActive]} onPress={() => handlePriorityChange(p)}>
                <Text style={[styles.statusChipText, task.priority === p && styles.statusChipTextActive]}>{PRIORITY_LABELS[p]}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Pressable style={styles.assigneeRow} onPress={() => setAssigneePickerVisible(true)}>
            <Text style={styles.sectionTitle}>Assignee</Text>
            <Text style={styles.link}>{assignedProfile?.full_name ?? "Unassigned"}</Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Matrix</Text>
          <QuadrantBadge quadrant={taskQuadrant(task)} overdue={isOverdue(task)} />
          {showSuggestion ? (
            <View style={styles.suggestionBox}>
              <Text style={styles.suggestionText}>
                Based on the due date, this task looks {suggestion ? "urgent" : "not urgent"}.
              </Text>
              <View style={styles.suggestionActions}>
                <Pressable onPress={() => setDismissedSuggestionKey(suggestionKey)}>
                  <Text style={styles.link}>Dismiss</Text>
                </Pressable>
                <ThemedButton label="Apply" onPress={handleApplySuggestion} />
              </View>
            </View>
          ) : null}
          <View style={styles.matrixToggleSpacing}>
            <QuadrantToggleRow isUrgent={task.is_urgent} isImportant={task.is_important} onChange={handleClassify} />
          </View>
        </View>

        {task.job_card_id ? (
          <View style={styles.section}>
            <Pressable onPress={() => router.push(`/jobs/${task.job_card_id}`)}>
              <Text style={styles.link}>View linked job</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.titleRow}>
            <Text style={styles.sectionTitle}>Subtasks</Text>
            {subtasks.length > 0 ? (
              <Text style={styles.meta}>
                {subtasks.filter((s) => s.status === "done").length}/{subtasks.length}
              </Text>
            ) : null}
          </View>
          {subtasks.map((sub) => (
            <Pressable key={sub.id} style={styles.subtaskRow} onPress={() => router.push(`/tasks/${sub.id}`)}>
              <Pressable
                style={[styles.checkbox, sub.status === "done" && styles.checkboxChecked]}
                onPress={(e) => {
                  e.stopPropagation();
                  handleToggleSubtask(sub.id, sub.status !== "done");
                }}
              >
                {sub.status === "done" ? <Text style={styles.checkboxMark}>✓</Text> : null}
              </Pressable>
              <Text style={[styles.subtaskTitle, sub.status === "done" && styles.subtaskTitleDone]}>{sub.title}</Text>
            </Pressable>
          ))}
          <View style={styles.addSubtaskRow}>
            <TextInput
              style={styles.subtaskInput}
              placeholder="+ Add subtask"
              placeholderTextColor={styles.subtaskInputPlaceholder.color}
              value={subtaskTitle}
              onChangeText={setSubtaskTitle}
              onSubmitEditing={handleAddSubtask}
            />
            <ThemedButton label="Add" onPress={handleAddSubtask} />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Photos</Text>
          <ThemedPhotoAttachments photos={files} uploading={uploading} onUpload={handleUploadPhoto} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Notes</Text>
          <ThemedFormField label="Add a note" placeholder="Note" value={noteText} onChangeText={setNoteText} multiline style={styles.multiline} />
          {noteError ? <Text style={styles.error}>{noteError}</Text> : null}
          <View style={styles.addNoteButton}>
            <ThemedButton label="Add note" onPress={handleAddNote} />
          </View>

          {notes.map((note) => (
            <View key={note.id} style={styles.noteRow}>
              <Text style={styles.noteBody}>{note.body}</Text>
              <Text style={styles.noteMeta}>{new Date(note.created_at).toLocaleString()}</Text>
            </View>
          ))}
        </View>

        {profile?.role === "admin" ? (
          <View style={styles.section}>
            <Pressable style={styles.deleteButton} onPress={handleDelete}>
              <Text style={styles.deleteButtonText}>Delete Task</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
      </SafeAreaView>

      <ThemedModal visible={editModalVisible} onClose={() => setEditModalVisible(false)}>
        <Text style={styles.modalTitle}>Edit Task</Text>
        <ThemedFormField label="Title" placeholder="Task title" value={editTitle} onChangeText={setEditTitle} />
        <ThemedFormField
          label="Description (optional)"
          placeholder="Description"
          value={editDescription}
          onChangeText={setEditDescription}
          multiline
          style={styles.multiline}
        />
        <View style={styles.fieldSpacing}>
          <ThemedDateField label="Start date (optional)" value={editStartDate} onChange={setEditStartDate} mode="date" />
        </View>
        <View style={styles.fieldSpacing}>
          <ThemedDateField label="Due date (optional)" value={editDueDate} onChange={setEditDueDate} mode="date" />
        </View>
        {editError ? <Text style={styles.error}>{editError}</Text> : null}
        <View style={styles.modalActions}>
          <Pressable onPress={() => setEditModalVisible(false)}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <ThemedButton label="Save" onPress={handleSaveEdit} />
        </View>
      </ThemedModal>

      <ThemedPickerModal
        visible={assigneePickerVisible}
        title="Select assignee"
        items={[null, ...profiles]}
        getKey={(p) => p?.id ?? "none"}
        getLabel={(p) => p?.full_name ?? "Unassigned"}
        onSelect={handleAssigneeChange}
        onClose={() => setAssigneePickerVisible(false)}
      />
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    screen: { flex: 1, backgroundColor: tokens.background },
    container: { flex: 1, backgroundColor: tokens.background },
    section: { marginHorizontal: 12, marginVertical: 5, borderRadius: 20, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  padding: 16,  borderBottomColor: tokens.border },
    titleRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const },
    number: { fontSize: font.label, fontWeight: "700" as const, color: tokens.accent, marginBottom: 2, letterSpacing: 1, ...mono },
    title: { fontSize: font.title + 7, fontWeight: "800" as const, color: tokens.textPrimary, ...mono },
    description: { marginTop: 6, color: tokens.textPrimary, ...mono },
    meta: { marginTop: 8, color: tokens.textMuted, fontSize: font.label, ...mono },
    fieldSpacing: { marginTop: 16 },
    modalTitle: {
      fontSize: font.title,
      fontWeight: "700" as const,
      color: tokens.accent,
      marginBottom: 4,
      letterSpacing: 1.5,
      textTransform: "uppercase" as const,
      ...mono,
    },
    modalActions: { flexDirection: "row" as const, justifyContent: "flex-end" as const, alignItems: "center" as const, gap: 20, marginTop: 8 },
    sectionTitle: {
      fontWeight: "700" as const,
      color: tokens.accent,
      marginBottom: 10,
      letterSpacing: 1.5,
      textTransform: "uppercase" as const,
      fontSize: font.label,
      ...mono,
    },
    statusRow: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
    statusChip: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: tokens.border, backgroundColor: tokens.surface },
    statusChipActive: { backgroundColor: tokens.accentGlow, borderColor: tokens.accent },
    statusChipText: { color: tokens.textMuted, fontWeight: "600" as const, fontSize: font.body - 1, ...mono },
    statusChipTextActive: { color: tokens.accent },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    multiline: { minHeight: 70, textAlignVertical: "top" as const },
    error: { color: tokens.danger, marginTop: 6, ...mono },
    noteRow: { marginHorizontal: 0, marginVertical: 5, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  marginTop: 14, paddingTop: 10,  borderTopColor: tokens.border },
    noteBody: { fontSize: font.body + 1, color: tokens.textPrimary, ...mono },
    noteMeta: { fontSize: font.label, color: tokens.textMuted, marginTop: 4, ...mono },
    empty: { textAlign: "center" as const, color: tokens.textMuted, padding: 24, ...mono },
    addNoteButton: { alignSelf: "flex-start" as const, marginTop: 10 },
    deleteButton: { borderRadius: 15, padding: 14, alignItems: "center" as const, borderWidth: 1, borderColor: tokens.danger },
    deleteButtonText: { color: tokens.danger, fontWeight: "700" as const, letterSpacing: 1, textTransform: "uppercase" as const, ...mono },
    assigneeRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const },
    matrixToggleSpacing: { marginTop: 10 },
    suggestionBox: {
      marginTop: 10,
      padding: 10,
      borderWidth: 1,
      borderColor: tokens.warning,
      borderRadius: 15,
      backgroundColor: tokens.background,
      gap: 8,
    },
    suggestionText: { color: tokens.textPrimary, fontSize: font.label, ...mono },
    suggestionActions: { flexDirection: "row" as const, justifyContent: "flex-end" as const, alignItems: "center" as const, gap: 16 },
    subtaskRow: { marginHorizontal: 0, marginVertical: 5, paddingHorizontal: 14, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  flexDirection: "row" as const, alignItems: "center" as const, gap: 10, paddingVertical: 8 },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: tokens.border,
      alignItems: "center" as const,
      justifyContent: "center" as const,
    },
    checkboxChecked: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    checkboxMark: { color: tokens.background, fontWeight: "700" as const, fontSize: 13 },
    subtaskTitle: { fontSize: font.body, color: tokens.textPrimary, flex: 1, ...mono },
    subtaskTitleDone: { color: tokens.textMuted, textDecorationLine: "line-through" as const },
    addSubtaskRow: { flexDirection: "row" as const, gap: 8, marginTop: 10, alignItems: "center" as const },
    subtaskInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: tokens.border,
      borderRadius: 15,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontSize: font.body,
      color: tokens.textPrimary,
      backgroundColor: tokens.background,
      ...mono,
    },
    subtaskInputPlaceholder: { color: tokens.textMuted },
  };
}
