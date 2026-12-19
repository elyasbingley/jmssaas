import { Text, View } from "react-native";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";

export function ThemedRequiresConnectionNotice({ label }: { label: string }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Offline</Text>
      <Text style={styles.body}>
        {`This device is offline. Reconnect to use ${label}.`}
      </Text>
    </View>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { backgroundColor: tokens.background, flex: 1, alignItems: "center" as const, justifyContent: "center" as const, padding: 24, gap: 8 },
    title: {
      fontSize: font.title,
      fontWeight: "700" as const,
      color: tokens.accent,
      letterSpacing: 1.5,
      textTransform: "uppercase" as const,
      ...mono,
    },
    body: { textAlign: "center" as const, color: tokens.textMuted, fontSize: font.body - 1, ...mono },
  };
}
