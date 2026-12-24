import { Alert, RefreshControl, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Notification } from "@jmssaas/shared";
import { useNotifications } from "../../../lib/use-notifications";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { Feed } from "../../../components/Daybook";

function routeForNotification(n: Notification): string | null {
  if (n.type === "channel_message") return `/channels/${n.data.conversation_id}`;
  if (n.type === "inbox_message") return `/inbox/${n.data.message_id}`;
  if (n.type === "quote_accepted" || n.type === "quote_viewed") return `/sales/quotes/${n.data.quote_id}`;
  if (n.type === "invoice_accepted") return `/sales/invoices/${n.data.invoice_id}`;
  if (n.type === "lead_signup") return `/jobs/${n.data.job_card_id}`;
  if (n.type === "recurring_jobs") return n.data.count === 1 ? `/jobs/${n.data.job_card_id}` : "/jobs";
  if (n.type === "gbp_draft") return "/marketing/google-posts";
  if (n.type === "blog_draft") return "/marketing/blog-posts";
  if (n.type === "compliance_expiry") return "/compliance";
  if (n.type === "quote_call_reminder") return n.data.job_card_id ? `/jobs/${n.data.job_card_id}` : "/jobs";
  return null;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const { notifications, loading, error, markRead, markMany, refetch } = useNotifications();

  const handlePress = async (n: Notification) => {
    if (!n.read_at) {
      try { await markRead(n.id); }
      catch { Alert.alert("Couldn’t mark this notification as read", "Check your connection and try again."); }
    }
    const route = routeForNotification(n);
    if (route) router.push(route as Href);
  };

  return <SafeAreaView style={styles.screen} edges={["top"]}>
    <StatusBar style="light"/>
    <Pressable accessibilityRole="button" onPress={()=>router.navigate("/")} style={{padding:16}}><Text style={styles.home}>‹ Home</Text></Pressable>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingHorizontal:16,paddingBottom:32}}
      refreshControl={<RefreshControl refreshing={loading} tintColor={styles.home.color} colors={[styles.home.color]} onRefresh={refetch}/>}>
      {error&&<View style={{gap:4}}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={()=>refetch()} style={{paddingVertical:12}}><Text style={styles.home}>Try again</Text></Pressable>
      </View>}
      {(!error||notifications.length>0)&&<Feed loading={loading} items={notifications.map(n=>({id:n.id,title:n.title,body:n.body??"",category:n.type.replace(/_/g," "),read:!!n.read_at,time:new Date(n.created_at).toLocaleString("en-AU")}))}
        open={id=>{const n=notifications.find(x=>x.id===id);if(n)void handlePress(n)}}
        mark={async ids=>{try{await markMany(ids)}catch{Alert.alert("Couldn’t mark notifications as read","Check your connection and try again.")}}}/> }
    </ScrollView>
  </SafeAreaView>;
}
function createStyles({tokens,font,fontFamily}:StyleTheme){
 return {screen:{flex:1,backgroundColor:tokens.background},home:{color:tokens.accent,fontWeight:"700" as const,fontSize:font.body,fontFamily:fontFamily.mobileFontFamily},error:{color:tokens.danger,paddingBottom:12}};
}
