import { PickerField } from "./theme/TouchControls";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { LINE_ITEM_UNITS } from "@jmssaas/shared";
import { ThemedPickerModal } from "./theme/ThemedPickerModal";
import { useThemedStyles, type StyleTheme } from "../lib/use-themed-styles";

// Shared by LineItemEditor.tsx and the price-book item screens - curated
// dropdown (as a modal picker, RN has no inline <select>) plus a free-text
// field for anything not on the list.
const CURATED_UNITS = LINE_ITEM_UNITS.filter((u) => u !== "other");

export function UnitPicker({ value, onChangeValue }: { value: string | null | undefined; onChangeValue: (unit: string | null) => void }) {
  const styles = useThemedStyles(createStyles);
  const [open, setOpen] = useState(false);
  const [customText, setCustomText] = useState(() => (value && !(CURATED_UNITS as readonly string[]).includes(value) ? value : ""));

  return (
    <View>
      <PickerField style={styles.input} onPress={() => {setCustomText(value && !(CURATED_UNITS as readonly string[]).includes(value) ? value : ""); setOpen(true);}}>
        <Text style={value ? styles.pickerValueText : styles.pickerPlaceholderText}>{value || "No unit"}</Text>
      </PickerField>
      <ThemedPickerModal<string | null> visible={open} title="Select a unit"
        items={[null, ...CURATED_UNITS]} getKey={u => u ?? "none"} selectedKey={value ?? "none"}
        getLabel={u => u ?? "No unit"} onSelect={onChangeValue} onClose={() => setOpen(false)}
        footer={<View style={{gap: 8, paddingTop: 12}}>
          <Text style={styles.fieldLabel}>Other (type your own)</Text>
          <TextInput style={styles.input} placeholder="e.g. roll, sheet" placeholderTextColor={styles.placeholder.color}
            value={customText} onChangeText={setCustomText}/>
          <Pressable accessibilityRole="button" style={styles.modalCancel}
            onPress={() => {onChangeValue(customText.trim() || null); setOpen(false);}}>
            <Text style={styles.modalCancelText}>Use custom unit</Text>
          </Pressable>
        </View>}/>
    </View>
  );
}

function createStyles({ tokens, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    input: {
      minHeight: 52,
      borderWidth: 1,
      borderColor: tokens.border,
      borderRadius: 13,
      padding: 10,
      fontSize: 16,
      color: tokens.textPrimary,
      backgroundColor: tokens.background,
      ...mono,
    },
    placeholder: { color: tokens.textMuted },
    pickerValueText: { fontSize: 15, color: tokens.textPrimary, ...mono },
    pickerPlaceholderText: { fontSize: 15, color: tokens.textMuted, ...mono },
    fieldLabel: { fontSize: 12, fontWeight: "600" as const, color: tokens.textMuted, ...mono },
    modalTitle: { fontSize: 18, fontWeight: "700" as const, color: tokens.accent, letterSpacing: 1.5, textTransform: "uppercase" as const, ...mono },
    modalCancel: { padding: 14, minHeight: 48, marginTop: 8, alignSelf: "flex-end" as const },
    modalCancelText: { color: tokens.accent, fontWeight: "600" as const, ...mono },
  };
}
