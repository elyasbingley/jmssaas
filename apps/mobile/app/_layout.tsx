import { useEffect } from "react";
import {connectPowerSync} from "../lib/powersync";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { PowerSyncContext } from "@powersync/react";
import { powersync } from "../lib/powersync";
import { AuthProvider, useAuth } from "../lib/auth-context";
import { ThemeProvider } from "../lib/theme-context";
import { usePushNotifications } from "../lib/use-push-notifications";

export default function RootLayout() {
  return (
    <PowerSyncContext.Provider value={powersync}>
      <AuthProvider>
        <ThemeProvider>
          <SafeAreaProvider>
            <StatusBar style="dark" />
            <RootNavigator />
          </SafeAreaProvider>
        </ThemeProvider>
      </AuthProvider>
    </PowerSyncContext.Provider>
  );
}

function RootNavigator() {
  const { session, profile, signOut, isLoading, isWaitingForFirstSync } = useAuth();
  const segments = useSegments() as string[];
  const router = useRouter();
  usePushNotifications();

  useEffect(() => {
    if (isLoading || (session && !profile)) return;
    const inAuthGroup = segments[0] === "login";
    if (!session && !inAuthGroup) {
      router.replace("/login");
    } else if (session && (inAuthGroup || segments.length === 0)) {
      router.replace("/");
    }
  }, [session, profile, isLoading, segments, router]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  // Signed in, but this device hasn't finished its one-time initial sync
  // yet and has no local profile row - render a clear waiting state rather
  // than a Stack that looks ready but silently no-ops every write.
  if (session && !profile) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.title}>{isWaitingForFirstSync?"Setting up your account":"Waiting for your JMS profile"}</Text>
        <Text style={styles.body}>
          Keep the app online while it downloads your profile and jobs. If this takes longer than expected, retry or sign in again.
        </Text>
        <Pressable style={styles.action} accessibilityRole="button" onPress={()=>connectPowerSync().catch(()=>Alert.alert("Couldn’t connect","Check your connection and retry."))}><Text style={styles.label}>Retry sync</Text></Pressable>
        <Pressable style={styles.action} accessibilityRole="button" onPress={()=>void signOut()}><Text style={styles.label}>Sign out</Text></Pressable>
      </View>
    );
  }

  // Outside the tab bar entirely: the (tabs) group (its own Tabs
  // navigator - just Home/Jobs/Notifications/More now, see
  // app/(tabs)/_layout.tsx), login, and every other section - each with
  // its own nested Stack/header, reached via a Home icon, a More button,
  // or drilling into a job/client/etc, not its own tab.
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="company-settings" options={{ headerShown: false }} />
      <Stack.Screen name="dashboard-settings" options={{ headerShown: false }} />
      <Stack.Screen name="schedule" options={{ headerShown: false }} />
      <Stack.Screen name="team" options={{ headerShown: false }} />
      <Stack.Screen name="timesheet" options={{ headerShown: false }} />
      <Stack.Screen name="take-payment" options={{ headerShown: false }} />
      <Stack.Screen name="job-setup" options={{ headerShown: false }} />
      <Stack.Screen name="inventory-setup" options={{ headerShown: false }} />
      <Stack.Screen name="automation-settings" options={{ headerShown: false }} />
      <Stack.Screen name="ui-settings" options={{ headerShown: false }} />
      <Stack.Screen name="google-calendar-settings" options={{ headerShown: false }} />
      <Stack.Screen name="real-estate" />
      <Stack.Screen name="reports" />
      <Stack.Screen name="subcontractors" />
      <Stack.Screen name="b2b-referrals" />
      <Stack.Screen name="knowledge" />
      <Stack.Screen name="notes" />
      <Stack.Screen name="inbox" />
      <Stack.Screen name="channels" />
      <Stack.Screen name="tasks" />
      <Stack.Screen name="calendar" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="sales" />
    </Stack>
  );
}

const styles = StyleSheet.create({
  label:{color:"#59e8d3",fontSize:16,fontWeight:"700"},
  action:{minHeight:48,paddingHorizontal:20,backgroundColor:"#173632",borderRadius:14,justifyContent:"center"},
  center: { backgroundColor:"#071311",flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
  title: { color:"#eef8f6",fontSize: 20, fontWeight: "700", marginTop: 4 },
  body: { textAlign: "center", color: "#aac2bd" },
});
