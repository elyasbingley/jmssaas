import {useThemedStyles,type StyleTheme} from "../lib/use-themed-styles";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { formatCentsAsAud, type PoLineItemInput } from "@jmssaas/shared";

// Mobile port of desktop's PoLineItemEditor.tsx - PO/quote request line
// items are a flatter shape than quotes/invoices' LineItemFormInput (no
// labour/material/markup/GST split), so this gets its own small editor
// rather than reusing LineItemEditor.

function parseNumber(text: string): number {
  return parseFloat(text) || 0;
}

// Same "plain value={number} input can never accept a typed decimal point"
// issue LineItemEditor.tsx's DecimalField works around - see that file.
function DecimalField({ value, onChange, disabled }: { value: number; onChange: (n: number) => void; disabled?: boolean }) {
  const styles=useThemedStyles(createStyles);
  const [text, setText] = useState(() => (value === 0 ? "" : String(value)));
  // Rows are keyed by position, so after a remove or move this field is handed
  // another row's value. Re-seed the text when it no longer matches (the
  // tolerance allows for cent rounding while typing).
  if (Math.abs((parseFloat(text) || 0) - value) > 0.005000001) setText(value === 0 ? "" : String(value));
  return (
    <TextInput
      editable={!disabled}
      keyboardType="decimal-pad"
      style={[styles.decimalInput, disabled && styles.decimalInputDisabled]}
      value={text}
      onChangeText={(next) => {
        if (!/^\d*\.?\d*$/.test(next)) return;
        setText(next);
        onChange(parseNumber(next));
      }}
    />
  );
}

export function PoLineItemEditor({
  items,
  onChange,
  readOnly = false,
}: {
  items: PoLineItemInput[];
  onChange: (items: PoLineItemInput[]) => void;
  readOnly?: boolean;
}) {
  const styles=useThemedStyles(createStyles);
  const totalCents = items.reduce((sum, item) => sum + Math.round(item.quantity * item.unit_cost_cents), 0);

  const updateItem = (index: number, patch: Partial<PoLineItemInput>) => {
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  const removeItem = (index: number) => onChange(items.filter((_, i) => i !== index));
  const addItem = () => onChange([...items, { description: "", quantity: 1, unit_cost_cents: 0 }]);

  return (
    <View>
      {items.map((item, index) => (
        <View key={items.length+"-"+index} style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIndex}>#{index + 1}</Text>
            {!readOnly ? (
              <Pressable onPress={() => removeItem(index)}>
                <Text style={styles.removeLink}>Remove</Text>
              </Pressable>
            ) : null}
          </View>
          <TextInput
            editable={!readOnly}
            placeholderTextColor={styles.fieldLabel.color} placeholder="Description of work"
            multiline
            style={[styles.descriptionInput, readOnly && styles.decimalInputDisabled]}
            value={item.description}
            onChangeText={(v) => updateItem(index, { description: v })}
          />
          <View style={styles.fieldRow}>
            <View style={styles.flex1}>
              <Text style={styles.fieldLabel}>Quantity</Text>
              <DecimalField value={item.quantity} disabled={readOnly} onChange={(n) => updateItem(index, { quantity: n })} />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.fieldLabel}>Unit cost ($)</Text>
              <DecimalField
                value={item.unit_cost_cents / 100}
                disabled={readOnly}
                onChange={(n) => updateItem(index, { unit_cost_cents: Math.round(n * 100) })}
              />
            </View>
            <View style={styles.flex1}>
              <Text style={styles.fieldLabel}>Line total</Text>
              <Text style={styles.lineTotal}>{formatCentsAsAud(Math.round(item.quantity * item.unit_cost_cents))}</Text>
            </View>
          </View>
        </View>
      ))}

      {!readOnly ? (
        <Pressable style={styles.addButton} onPress={addItem}>
          <Text style={styles.addButtonText}>+ Add line item</Text>
        </Pressable>
      ) : null}

      <View style={styles.totalRow}>
        <Text style={styles.totalLabel}>Total cost</Text>
        <Text style={styles.totalValue}>{formatCentsAsAud(totalCents)}</Text>
      </View>
    </View>
  );
}

function createStyles({tokens}:StyleTheme){return StyleSheet.create({
  flex1: { flex: 1 },
  card: { borderWidth: 1, borderColor: tokens.border, backgroundColor: tokens.surface, borderRadius: 18, padding: 12, marginBottom: 10 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  cardIndex: { fontSize: 13, fontWeight: "700", color: tokens.textMuted },
  removeLink: { color: tokens.danger, fontWeight: "700", fontSize: 12 },
  descriptionInput: { color: tokens.textPrimary, borderWidth: 1, borderColor: tokens.border, borderRadius: 13, padding: 10, fontSize: 15, minHeight: 50, textAlignVertical: "top", marginBottom: 10, backgroundColor: tokens.background },
  decimalInput: { minHeight: 46, color: tokens.textPrimary, borderWidth: 1, borderColor: tokens.border, borderRadius: 13, padding: 8, fontSize: 15, backgroundColor: tokens.background },
  decimalInputDisabled: { backgroundColor: tokens.surface },
  fieldRow: { flexDirection: "row", gap: 8 },
  fieldLabel: { fontSize: 13, fontWeight: "600", color: tokens.textMuted, marginBottom: 4 },
  lineTotal: { fontSize: 15, fontWeight: "700", color: tokens.textPrimary, paddingTop: 8 },
  addButton: { borderWidth: 1, borderColor: tokens.border, borderStyle: "dashed", borderRadius: 13, padding: 10, alignItems: "center", marginBottom: 10 },
  addButtonText: { color: tokens.accent, fontWeight: "700", fontSize: 15 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: tokens.border, paddingTop: 10 },
  totalLabel: { fontSize: 14, fontWeight: "700", color: tokens.textPrimary },
  totalValue: { fontSize: 14, fontWeight: "700", color: tokens.textPrimary },
});}
