import { useTheme } from "../lib/theme-context";
import { useCallback, useState } from "react";
import { Alert, Switch, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { supabase } from "../lib/supabase";

export function CaseStudyApproval({ jobId, online }: { jobId: string; online: boolean }) {
  const { tokens, font, fontFamily } = useTheme();
  const caption = { color: tokens.textMuted, fontSize: font.label, fontFamily: fontFamily.mobileFontFamily };
  const [approval, setApproval] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useFocusEffect(useCallback(() => {
    let current = true;
    setApproval(undefined);
    setFailed(false);
    if (online) {
      void supabase.from("case_study_approvals").select("id").eq("job_card_id", jobId)
        .maybeSingle().then(({ data, error }) => {
          if (!current) return;
          if (error) setFailed(true);
          else setApproval(data?.id ?? null);
        });
    }
    return () => { current = false; };
  }, [jobId, online, refresh]));

  async function save() {
    setBusy(true);
    try {
      const table = supabase.from("case_study_approvals");
      const query = approval ? table.delete().eq("id", approval) : table.insert({ job_card_id: jobId });
      const { error } = await query.select("id").single();
      if (error) throw error;
    } catch {
      Alert.alert("Approval could not be saved", "Check your connection and the current job stage.");
    } finally {
      setBusy(false);
      setRefresh(n => n + 1);
    }
  }

  return <View style={{ padding: 16, gap: 8, marginVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: tokens.border, backgroundColor: tokens.surface }}>
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Text style={{ ...caption, flex: 1, color: tokens.textPrimary, fontSize: font.body, fontWeight: "600" }}>Approved for case study</Text>
      <Switch accessibilityLabel="Approved for case study" value={!!approval}
        disabled={!online || busy || approval === undefined}
        onValueChange={() => approval ? Alert.alert("Remove approval?", "This deletes the private draft. Existing website copies remain.", [
          { text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: save }
        ]) : void save()} />
    </View>
    {!online ? <Text style={caption}>Connect to check approval.</Text> : failed ?
      <Text style={{ ...caption, color: tokens.accent }} accessibilityRole="button" onPress={() => setRefresh(n => n + 1)}>Could not load approval. Tap to retry.</Text> :
      <Text style={caption}>{busy || approval === undefined ? "Checking approval…" : "Select photos and review the draft on desktop. Nothing is published here."}</Text>}
  </View>;
}
