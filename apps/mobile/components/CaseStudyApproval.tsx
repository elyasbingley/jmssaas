import { jobVideoId, jobVideoUrl } from "@jmssaas/shared";
import { useTheme } from "../lib/theme-context";
import { useCallback, useState } from "react";
import { Alert, Linking, Switch, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { supabase } from "../lib/supabase";

export function CaseStudyApproval({ jobId, online }: { jobId: string; online: boolean }) {
  const { tokens, font, fontFamily } = useTheme();
  const caption = { color: tokens.textMuted, fontSize: font.label, fontFamily: fontFamily.mobileFontFamily };
  const [video, setVideo] = useState("");
  const [stored, setStored] = useState<string | null>(null);
  const videoId = jobVideoId(video);
  const invalid = !!video.trim() && !videoId;
  const [approval, setApproval] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useFocusEffect(useCallback(() => {
    let current = true;
    setApproval(undefined);
    setFailed(false);
    if (online) {
      void supabase.from("case_study_approvals").select("id,youtube_id").eq("job_card_id", jobId)
        .maybeSingle().then(({ data, error }) => {
          if (!current) return;
          if (error) setFailed(true);
          else {
            setStored(data?.youtube_id ?? null);
            setVideo(jobVideoUrl(data?.youtube_id));
            setApproval(data?.id ?? null);
          }
        });
    }
    return () => { current = false; };
  }, [jobId, online, refresh]));

  async function saveVideo() {
    if (!approval || !online || busy || invalid) return;
    setBusy(true);
    try {
      const change = supabase.from("case_study_approvals").update({ youtube_id: videoId }).eq("id", approval);
      const { error } = await (stored ? change.eq("youtube_id", stored) : change.is("youtube_id", null)).select("id").single();
      if (error) throw error;
      setStored(videoId);
      setVideo(jobVideoUrl(videoId));
    } catch {
      Alert.alert("Could not save video", "Check your connection and reopen this job to check for changes.");
    } finally { setBusy(false); }
  }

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
    {online && approval && !failed ? <>
      <Text style={caption}>YouTube Short (optional) · This job only</Text>
      <TextInput value={video} onChangeText={setVideo} editable={!busy}
        accessibilityLabel="YouTube Short URL" autoCapitalize="none" autoCorrect={false} keyboardType="url"
        placeholder="Paste YouTube link" placeholderTextColor={tokens.textMuted}
        style={{ ...caption, color: tokens.textPrimary, borderWidth: 1, borderColor: tokens.border, borderRadius: 10, padding: 12 }} />
      {invalid ? <Text style={caption}>Enter a YouTube video link or clear the field.</Text> : <>
        {videoId && <Text accessibilityRole="link" style={{ ...caption, color: tokens.accent, paddingVertical: 8 }}
          onPress={() => void Linking.openURL(jobVideoUrl(videoId)).catch(() => Alert.alert("Cannot open YouTube"))}>Check video on YouTube ↗</Text>}
        {videoId !== stored ? <Text accessibilityRole="button" disabled={busy} onPress={saveVideo}
          style={{ ...caption, color: tokens.accent, fontWeight: "700", paddingVertical: 12 }}>
          {videoId ? "Save video to job" : "Remove saved video"}
        </Text> : stored ? <Text style={caption}>Video saved for review</Text> : null}
      </>}
    </> : null}
    {!online ? <Text style={caption}>Connect to check approval.</Text> : failed ?
      <Text style={{ ...caption, color: tokens.accent }} accessibilityRole="button" onPress={() => setRefresh(n => n + 1)}>Could not load approval. Tap to retry.</Text> :
      <Text style={caption}>{busy || approval === undefined ? "Checking approval…" : "Select photos and review the draft on desktop. Nothing is published here."}</Text>}
  </View>;
}
