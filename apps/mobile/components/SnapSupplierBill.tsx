import { useState } from "react";
import { Alert, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { supabase } from "../lib/supabase";
import { useIsOnline } from "../lib/connectivity";
import { getErrorMessage } from "../lib/errors";
import { useThemedStyles, type StyleTheme } from "../lib/use-themed-styles";
import { ThemedButton } from "./theme/ThemedButton";

// "Snap a supplier bill" on a job: a photo of the docket or bill from the
// counter (or a PDF the supplier sent), sent to supplier-bill-read with this
// job. Claude reads it and it waits in Bills on the desktop for the office
// to check. Needs signal (it's read straight away).

async function functionErrorMessage(error: unknown, fallback: string): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await ctx.clone().json();
      if (body && typeof body.error === "string") return body.error;
    } catch {
      /* not JSON */
    }
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

export function SnapSupplierBill({ jobCardId }: { jobCardId: string }) {
  const isOnline = useIsOnline();
  const styles = useThemedStyles(createStyles);
  const [busy, setBusy] = useState(false);

  const send = async (base64: string, fileName: string, mimeType: string) => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("supplier-bill-read", {
        body: { file_base64: base64, file_name: fileName, mime_type: mimeType, job_card_id: jobCardId, source: "phone" },
      });
      if (error) throw new Error(await functionErrorMessage(error, "Couldn't send the bill"));
      const result = data as { read_error: string | null };
      Alert.alert(
        "Bill sent",
        result.read_error ? "The office has it, but it couldn't be read automatically, so they'll type it in." : "The office will check it in Bills. It's costed to this job."
      );
    } catch (e) {
      Alert.alert("Couldn't send the bill", getErrorMessage(e, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const snap = async () => {
    if (!isOnline) return Alert.alert("You're offline", "Sending a bill needs signal. Try again when you have some.");
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return Alert.alert("Camera access needed", "Allow camera access in Settings to snap bills.");
    const result = await ImagePicker.launchCameraAsync({ quality: 0.9 });
    if (result.canceled || !result.assets[0]) return;
    setBusy(true);
    try {
      // Big enough to read the small print, small enough to send quickly.
      let image = await ImageManipulator.manipulate(result.assets[0].uri).renderAsync();
      if (image.width > 2000) image = await ImageManipulator.manipulate(image).resize({ width: 2000 }).renderAsync();
      const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
      if (!out.base64) throw new Error("Couldn't read the photo");
      await send(out.base64, `bill-${Date.now()}.jpg`, "image/jpeg");
    } catch (e) {
      setBusy(false);
      Alert.alert("Couldn't send the bill", getErrorMessage(e, "Something went wrong. Try again."));
    }
  };

  const pickPdf = async () => {
    if (!isOnline) return Alert.alert("You're offline", "Sending a bill needs signal. Try again when you have some.");
    const result = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/*"], copyToCacheDirectory: true });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    const base64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
    await send(base64, asset.name, asset.mimeType ?? (asset.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg"));
  };

  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.hint}>Send a photo or PDF for the office to review and cost to this job.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <View style={{ flexGrow: 1, flexBasis: 132 }}>
          <ThemedButton label={busy ? "Sending… (about 20s)" : "Snap a bill"} onPress={() => void snap()} disabled={busy} />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 132 }}>
          <ThemedButton label="Choose a PDF" variant="secondary" onPress={() => void pickPdf()} disabled={busy} />
        </View>
      </View>
    </View>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  return {
    hint: { color: tokens.textMuted, fontSize: font.label, fontFamily: fontFamily.mobileFontFamily },
  };
}
