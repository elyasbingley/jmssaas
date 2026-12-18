import { BackButton } from "../../../../components/theme/TouchControls";
import { TextInput as SearchInput } from "react-native";
import { useState } from "react";
import { ImageBackground, Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  computeItemizedLinePricing,
  computeLineItemUnitPriceCents,
  formatCentsAsAud,
  type PriceBookCategory,
  type PriceBookItem,
} from "@jmssaas/shared";
import { useIsOnline } from "../../../../lib/connectivity";
import { useRefetchOnFocus, useSupabaseFetch } from "../../../../lib/use-supabase-fetch";
import { supabase } from "../../../../lib/supabase";
import { getErrorMessage } from "../../../../lib/errors";
import { useThemedStyles, type StyleTheme } from "../../../../lib/use-themed-styles";
import { ThemedRequiresConnectionNotice } from "../../../../components/theme/ThemedRequiresConnectionNotice";
import { ThemedModal } from "../../../../components/theme/ThemedModal";
import { ThemedFormField } from "../../../../components/theme/ThemedFormField";
import { ThemedButton } from "../../../../components/theme/ThemedButton";

// Same branch the desktop port of this screen (PriceBookCategory.tsx) uses -
// an itemized item's price isn't in labour_rate_cents/material_cost_cents/
// markup_percent at all (those stay 0), so computeLineItemUnitPriceCents
// alone always came back $0 for one here.
function previewItemPriceCents(item: PriceBookItem): number {
  if (item.pricing_model !== "itemized") return computeLineItemUnitPriceCents(item);
  return computeItemizedLinePricing({
    quantity: item.quantity ?? 1,
    labour_hours: item.labour_hours,
    labour_cost_rate_cents: item.labour_cost_rate_cents ?? undefined,
    labour_charge_out_rate_cents: item.labour_charge_out_rate_cents ?? undefined,
    material_cost_cents: item.material_cost_cents,
    material_margin_percent: item.material_margin_percent ?? undefined,
    waste_percent: item.waste_percent ?? undefined,
    contingency_percent: item.contingency_percent ?? undefined,
    tip_fees_cents: item.tip_fees_cents ?? undefined,
    equipment_hire_cents: item.equipment_hire_cents ?? undefined,
    travel_cost_cents: item.travel_cost_cents ?? undefined,
    is_subcontracted: item.is_subcontracted ?? false,
    subcontractor_cost_cents: item.subcontractor_cost_cents ?? 0,
    subcontractor_margin_percent: item.subcontractor_margin_percent ?? undefined,
  }).unitPriceCents;
}

export default function PriceBookCategoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isOnline = useIsOnline();
  const styles = useThemedStyles(createStyles);
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();

  const { data: category } = useSupabaseFetch<PriceBookCategory>(async () => {
    const { data, error } = await supabase.from("price_book_categories").select("*").eq("id", id).single();
    if (error) throw error;
    return data as PriceBookCategory;
  }, [id, isOnline]);

  const { data: items, refetch } = useSupabaseFetch<PriceBookItem[]>(async () => {
    const { data, error } = await supabase
      .from("price_book_items")
      .select("*")
      .eq("category_id", id)
      .order("sort_order")
      .order("description");
    if (error) throw error;
    return (data ?? []) as PriceBookItem[];
  }, [id, isOnline]);
  useRefetchOnFocus(refetch);

  const matches = (items ?? []).filter(row => row.description.toLowerCase().includes(term));
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editName, setEditName] = useState(category?.name ?? "");
  const [editError, setEditError] = useState<string | null>(null);

  const openEditModal = () => {
    if (!category) return;
    setEditName(category.name);
    setEditError(null);
    setEditModalVisible(true);
  };

  const handleRename = async () => {
    if (!editName.trim()) {
      setEditError("Name is required");
      return;
    }
    try {
      const { error } = await supabase.from("price_book_categories").update({ name: editName.trim() }).eq("id", id);
      if (error) throw error;
      setEditModalVisible(false);
    } catch (e) {
      setEditError(getErrorMessage(e, "Failed to rename category"));
    }
  };

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} />
          <Text style={styles.title} numberOfLines={1}>
            {category?.name ?? ""}
          </Text>
          <Pressable
            style={styles.addButton}
            onPress={() => router.push({ pathname: "/sales/price-book/items/new", params: { categoryId: id } })}
            hitSlop={8}
          >
            <Text style={styles.addButtonText}>+</Text>
          </Pressable>
        </View>
        <Pressable onPress={openEditModal} style={styles.renameRow}>
          <Text style={styles.linkSmall}>Rename category</Text>
        </Pressable>

        {!isOnline ? (
          <ThemedRequiresConnectionNotice label="Price book" />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.container} contentContainerStyle={{ padding: 12, paddingBottom: 40 }}>
            <SearchInput accessibilityLabel="Search items" placeholder="Search items" placeholderTextColor={styles.hint.color}
                style={styles.searchBox} value={search} onChangeText={setSearch} autoCorrect={false} clearButtonMode="while-editing"/>
              <Text style={styles.hint}>{matches.length} items{term ? " matching “" + search.trim() + "”" : ""}</Text>
              <View style={styles.grid}>
              {matches.map((item) => (
                <Pressable key={item.id} style={styles.tile} onPress={() => router.push(`/sales/price-book/items/${item.id}`)}>
                  {item.image_url ? (
                    <ImageBackground source={{ uri: item.image_url }} style={styles.tileImageBg}>
                      <View style={styles.tileImageOverlay}>
                        <Text style={styles.tileImageLabel} numberOfLines={2}>
                          {item.description}
                        </Text>
                        <Text style={styles.tileImagePrice}>{formatCentsAsAud(previewItemPriceCents(item))}</Text>
                      </View>
                    </ImageBackground>
                  ) : (
                    <View style={styles.tilePlain}>
                      <Text style={styles.tileLabel} numberOfLines={2}>
                        {item.description}
                      </Text>
                      <Text style={styles.tilePrice}>{formatCentsAsAud(previewItemPriceCents(item))}</Text>
                    </View>
                  )}
                </Pressable>
              ))}
            </View>
            {(items ?? []).length === 0 ? <Text style={styles.empty}>No items yet in this category.</Text> : null}
          </ScrollView>
        )}
      </SafeAreaView>

      <ThemedModal visible={editModalVisible} onClose={() => setEditModalVisible(false)}>
        <Text style={styles.modalTitle}>Rename Category</Text>
        <ThemedFormField label="Name" value={editName} onChangeText={setEditName} />
        {editError ? <Text style={styles.error}>{editError}</Text> : null}
        <View style={styles.modalActions}>
          <Pressable onPress={() => setEditModalVisible(false)}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <ThemedButton label="Save" onPress={handleRename} />
        </View>
      </ThemedModal>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    searchBox: { marginBottom: 12, marginHorizontal: 0, borderRadius: 16, minHeight: 48, fontSize: 16, paddingHorizontal: 15, backgroundColor: tokens.surface, color: tokens.textPrimary, borderColor: tokens.border, borderWidth: 1 },
    hint: { color: tokens.textMuted, fontSize: 14, marginBottom: 10, marginHorizontal: 0 },
    screen: { flex: 1, backgroundColor: tokens.background },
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
    linkSmall: { color: tokens.accent, fontWeight: "600" as const, fontSize: font.label, ...mono },
    renameRow: { paddingHorizontal: 16, paddingBottom: 8 },
    title: { fontSize: font.title + 2, fontWeight: "800" as const, color: tokens.textPrimary, letterSpacing: 0, flex: 1, textAlign: "center" as const, ...mono },
    addButton: {
      width: 44, height: 44,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tokens.accent,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      backgroundColor: tokens.accentGlow,
    },
    addButtonText: { color: tokens.accent, fontSize: 22, fontWeight: "700" as const, marginTop: -2, ...mono },
    grid: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 12 },
    tile: {
      width: "46%" as const,
      // See price-book/index.tsx's own comment - a wrapped 2-line description
      // plus the price line needs more vertical room than 1.3 left inside
      // this overflow-clipped tile, so text that didn't fit was silently cut
      // off rather than just looking cramped.
      aspectRatio: 1.05,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tokens.border,
      overflow: "hidden" as const,
      boxShadow: `0 0 10px ${tokens.accentGlow}`,
    },
    tilePlain: {
      flex: 1,
      backgroundColor: tokens.surface,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      gap: 8,
      padding: 10,
    },
    tileImageBg: { flex: 1, justifyContent: "flex-end" as const },
    tileImageOverlay: { backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 8, paddingVertical: 6, gap: 2 },
    tileImageLabel: { fontSize: font.body, fontWeight: "700" as const, color: tokens.textPrimary, textAlign: "center" as const, ...mono },
    tileImagePrice: { fontSize: font.label, color: tokens.textPrimary, fontWeight: "600" as const, textAlign: "center" as const, ...mono },
    tileLabel: { fontSize: font.body, fontWeight: "700" as const, color: tokens.textPrimary, textAlign: "center" as const, ...mono },
    tilePrice: { fontSize: font.label, color: tokens.accent, fontWeight: "600" as const, ...mono },
    empty: { textAlign: "center" as const, color: tokens.textMuted, padding: 24, ...mono },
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
    error: { color: tokens.danger, ...mono },
  };
}
