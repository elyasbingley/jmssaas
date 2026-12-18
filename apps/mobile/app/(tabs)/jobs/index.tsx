import { PickerField } from "../../../components/theme/TouchControls";
import {useNewForm} from "../../../components/QuickActions";
import {Directory,Row} from "../../../components/FieldUI";
import {bookings,numberDesc} from "../../../lib/fieldModel";
import {useFocusEffect,useLocalSearchParams} from "expo-router";
import {BackHandler} from "react-native";
import { useCallback,useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePowerSync, useQuery } from "@powersync/react";
import { v4 as uuidv4 } from "uuid";
import {
  createJobCardSchema,
  type CalendarEvent,
  type Client,
  type JobCard,
  type JobLifecycleStage,
  type ServiceCategory,
} from "@jmssaas/shared";
import { useAuth } from "../../../lib/auth-context";
import { useIsOnline } from "../../../lib/connectivity";
import { useRefetchOnFocus, useSupabaseFetch } from "../../../lib/use-supabase-fetch";
import { supabase } from "../../../lib/supabase";
import { formatClientAddress } from "../../../lib/format";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { ThemedModal } from "../../../components/theme/ThemedModal";
import { ThemedFormField } from "../../../components/theme/ThemedFormField";
import { ThemedPickerModal } from "../../../components/theme/ThemedPickerModal";
import { ThemedButton } from "../../../components/theme/ThemedButton";
import { EMPTY_LEAD_SOURCE, LeadSourceFields, leadSourceColumns, type LeadSourceValue } from "../../../components/LeadSourceFields";

export default function JobsScreen() {
  const router = useRouter();
  const powersync = usePowerSync();
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const isOnline = useIsOnline();
  const styles = useThemedStyles(createStyles);

  const { data: jobCards } = useQuery<JobCard>(
    isAdmin
      ? "SELECT * FROM job_cards ORDER BY created_at DESC"
      : "SELECT * FROM job_cards WHERE assigned_technician_id = ? ORDER BY created_at DESC",
    isAdmin ? [] : [profile?.id ?? ""]
  );
  const { data: clients } = useQuery<Client>("SELECT * FROM clients ORDER BY name");
  const { data: categories } = useQuery<ServiceCategory>("SELECT * FROM service_categories ORDER BY name");
  const { data: stages } = useQuery<JobLifecycleStage>("SELECT * FROM job_lifecycle_stages ORDER BY position");
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const stageById = new Map(stages.map((s) => [s.id, s]));

  const { data: bookedEvents, error: bookingError, refetch: refetchBookedEvents } = useSupabaseFetch<CalendarEvent[]>(async () => {
    if (!isOnline) return [];
    const midnight=new Date();
    midnight.setHours(0,0,0,0);
    const rows: CalendarEvent[]=[];
    for(let offset=0;;offset+=500){
      const {data,error}=await supabase.from("calendar_events")
        .select("id, job_card_id, start_at, end_at")
        .not("job_card_id","is",null).gt("end_at",midnight.toISOString())
        .order("start_at").order("id").range(offset,offset+499);
      if(error)throw error;
      rows.push(...((data??[]) as CalendarEvent[]));
      if(!data||data.length<500)return rows;
    }
  }, [isOnline,profile?.id,profile?.tenant_id]);
  useRefetchOnFocus(refetchBookedEvents);

  const [scope,choose]=useState("");
  const {view}=useLocalSearchParams<{view?:string}>();
  useFocusEffect(useCallback(()=>{
    if(view==="mine"){choose("mine");setSearch("");router.setParams({view:undefined})}
  },[view,router]));
  const [now,tick]=useState(()=>new Date());
  useFocusEffect(useCallback(()=>{
    tick(new Date());
    const timer=setInterval(()=>tick(new Date()),30000);
    const sub=BackHandler.addEventListener("hardwareBackPress",()=>{
      if(!scope)return false;
      choose("");setSearch("");return true;
    });
    return ()=>{clearInterval(timer);sub.remove()};
  },[scope]));
  const ready=isOnline&&!!bookedEvents&&!bookingError;
  const {today,upcoming}=bookings(bookedEvents??[],now);
  const mine=(job:JobCard)=>!!profile&&job.assigned_technician_id===profile.id&&upcoming.has(job.id);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const searchedJobs = jobCards.filter((job) => {
    if (!query) return true;
    const client = clientById.get(job.client_id);
    return (
      job.title.toLowerCase().includes(query) ||
      (job.number ?? "").toLowerCase().includes(query) ||
      (client?.name ?? "").toLowerCase().includes(query)
    );
  });
  const matches=searchedJobs.filter(j=>scope==="all" ? true :
    scope==="today"?ready&&today.has(j.id):scope==="mine"?ready&&mine(j):
    scope==="scheduled"?ready&&upcoming.has(j.id):scope==="unscheduled"?ready&&!upcoming.has(j.id):
    j.lifecycle_stage_id===scope);
  if(scope==="all")matches.sort((a,b)=>numberDesc(a.number,b.number));
  const bookingsUnavailable=!ready&&["today","mine","scheduled","unscheduled"].includes(scope);
  const heading:Record<string,string>={today:"Today",mine:"My Schedule",all:"All Jobs",scheduled:"Scheduled",unscheduled:"Unscheduled"};
  const [modalVisible, setModalVisible] = useState(false);
  useNewForm(setModalVisible,isAdmin);
  const [clientPickerVisible, setClientPickerVisible] = useState(false);
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const [stagePickerVisible, setStagePickerVisible] = useState(false);
  const [client, setClient] = useState<Client | null>(null);
  const [category, setCategory] = useState<ServiceCategory | null>(null);
  const [stage, setStage] = useState<JobLifecycleStage | null>(null);
  const [source, setSource] = useState<LeadSourceValue>(EMPTY_LEAD_SOURCE);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const resetForm = () => {
    setClient(null);
    setCategory(null);
    setStage(null);
    setSource(EMPTY_LEAD_SOURCE);
    setTitle("");
    setDescription("");
    setFormError(null);
  };

  const closeModal = () => {
    setModalVisible(false);
    resetForm();
  };

  const handleCreate = async () => {
    const result = createJobCardSchema.safeParse({
      client_id: client?.id,
      title,
      description,
      service_category_id: category?.id,
      lifecycle_stage_id: stage?.id,
      ...leadSourceColumns(source),
    });
    if (!result.success) {
      setFormError(client ? (result.error.issues[0]?.message ?? "Invalid job") : "Pick a client first");
      return;
    }
    if (!profile) return;

    const jobId = uuidv4();
    const now = new Date().toISOString();
    await powersync.execute(
      `INSERT INTO job_cards (id, tenant_id, client_id, title, description, service_category_id, lifecycle_stage_id, referral_partner_id, lead_source_id, assigned_technician_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        jobId,
        profile.tenant_id,
        result.data.client_id,
        result.data.title,
        result.data.description || null,
        result.data.service_category_id ?? null,
        result.data.lifecycle_stage_id ?? null,
        result.data.referral_partner_id ?? null,
        result.data.lead_source_id ?? null,
        // Defaults to whoever created it - desktop's JobDetail.tsx has the
        // only reassignment picker today, so "change it" happens there.
        profile.id,
        profile.id,
        now,
        now,
      ]
    );

    resetForm();
    setModalVisible(false);
    router.push(`/jobs/${jobId}`);
  };

  function renderJobRow(job: JobCard) {
    const jobClient = clientById.get(job.client_id);
    const address = jobClient ? formatClientAddress(jobClient) : null;
    const stage = stageById.get(job.lifecycle_stage_id ?? "");
    return (
      <Pressable accessibilityRole="button" key={job.id} style={({pressed})=>[styles.row,pressed&&{opacity:.72}]} onPress={() => router.push(`/jobs/${job.id}`)}>
        <View style={styles.rowLeft}>
          <Text style={styles.rowClientName} numberOfLines={1}>
            {jobClient?.name ?? "Unknown client"}
          </Text>
          {address ? (
            <Text style={styles.rowAddress} numberOfLines={1}>
              {address}
            </Text>
          ) : null}
          {jobClient?.phone ? (
            <Text style={styles.rowAddress} numberOfLines={1}>
              {jobClient.phone}
            </Text>
          ) : null}
          <Text style={styles.rowJobTitle} numberOfLines={2}>
            {job.title}
          </Text>
          {stage ? (
            <View
              style={[
                styles.stageBadge,
                { borderColor: stage.color ?? styles.stageBadge.borderColor },
              ]}
            >
              <Text style={styles.stageBadgeText} numberOfLines={1}>
                {stage.name}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.rowNumber}>{job.number ?? "Pending sync"}</Text>
      </Pressable>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <View style={styles.header}>
          <Text numberOfLines={1} style={[styles.headerTitle,{flex:1}]}>{scope?(heading[scope]??stageById.get(scope)?.name):"Jobs"}</Text>
          {isAdmin ? (
            <Pressable accessibilityRole="button" accessibilityLabel="New job" style={styles.addButton} onPress={() => setModalVisible(true)} hitSlop={8}>
              <Text style={styles.addButtonText}>+</Text>
            </Pressable>
          ) : null}
        </View>

        {scope?<View style={{flexDirection:"row",alignItems:"center",paddingRight:16}}>
          <Pressable accessibilityRole="button" style={{padding:16}} onPress={()=>{choose("");setSearch("")}}><Text style={styles.link}>‹  Jobs</Text></Pressable>
          {!bookingsUnavailable&&<Text style={styles.searchPlaceholder}>{matches.length} {matches.length===1?"job":"jobs"}</Text>}
          {!!search&&<Pressable accessibilityRole="button" style={{marginLeft:"auto",paddingVertical:14}} onPress={()=>setSearch("")}><Text style={styles.link}>Clear search</Text></Pressable>}
        </View>:null}
        {scope?<TextInput accessibilityLabel="Search jobs" style={styles.searchInput} placeholder="Job number, title or client" placeholderTextColor={styles.searchPlaceholder.color} value={search} onChangeText={setSearch}/>:null}
        <ScrollView keyboardShouldPersistTaps="handled" key={scope} style={styles.list} contentContainerStyle={styles.listContent}>
         {!ready&&<Text style={styles.offlineNotice}>{!isOnline?"Connect to see bookings.":bookingError?"Could not load bookings.":"Loading bookings…"}</Text>}
         {bookingError&&isOnline&&<Pressable accessibilityRole="button" style={{padding:16}} onPress={()=>refetchBookedEvents()}><Text style={styles.link}>Retry bookings</Text></Pressable>}
         {!scope?<View style={{paddingHorizontal:16}}>
           <Directory select={choose} total={jobCards.length}
             today={ready?jobCards.filter(j=>today.has(j.id)).length:"—"}
             mine={ready?jobCards.filter(mine).length:"—"}
             stages={stages.map(stage=>({...stage,count:jobCards.filter(j=>j.lifecycle_stage_id===stage.id).length}))}/>
         </View>:<>
           {scope==="all"&&ready&&<View style={{margin:16,gap:6}}>{["scheduled","unscheduled"].map(k=><Row key={k} label={heading[k]!} press={()=>choose(k)}/>)}</View>}
           {matches.map(renderJobRow)}
           {!bookingsUnavailable&&!matches.length&&<Text style={styles.empty}>No matching jobs.</Text>}
         </>}
        </ScrollView>
      </SafeAreaView>

      <ThemedModal visible={modalVisible} onClose={closeModal}>
        <Text style={styles.modalTitle}>New Job</Text>

        <PickerField style={styles.pickerField} onPress={() => setClientPickerVisible(true)}>
          <Text style={styles.pickerFieldLabel}>Client</Text>
          <Text style={client ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>
            {client?.name ?? "Select a client"}
          </Text>
        </PickerField>

        {client ? (
          <View style={styles.clientSummary}>
            {client.phone ? <Text style={styles.clientSummarySub}>{client.phone}</Text> : null}
            {client.email ? <Text style={styles.clientSummarySub}>{client.email}</Text> : null}
            {formatClientAddress(client) ? (
              <Text style={styles.clientSummarySub}>{formatClientAddress(client)}</Text>
            ) : null}
          </View>
        ) : null}

        <ThemedFormField label="Title" placeholder="e.g. Roof inspection" value={title} onChangeText={setTitle} />
        <ThemedFormField
          label="Description (optional)"
          placeholder="e.g. valley channel inspection, supply and install"
          value={description}
          onChangeText={setDescription}
          multiline
          style={styles.multiline}
        />

        <View style={styles.pickerRow}>
          <PickerField style={[styles.pickerField, styles.pickerFieldHalf]} onPress={() => setCategoryPickerVisible(true)}>
            <Text style={styles.pickerFieldLabel}>Category (optional)</Text>
            <Text style={category ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>
              {category?.name ?? "None"}
            </Text>
          </PickerField>
          <PickerField style={[styles.pickerField, styles.pickerFieldHalf]} onPress={() => setStagePickerVisible(true)}>
            <Text style={styles.pickerFieldLabel}>Stage (optional)</Text>
            <Text style={stage ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>{stage?.name ?? "None"}</Text>
          </PickerField>
        </View>

        <LeadSourceFields value={source} onChange={setSource} />

        {formError ? <Text style={styles.error}>{formError}</Text> : null}
        <View style={styles.modalActions}>
          <Pressable onPress={closeModal}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <ThemedButton label="Save" onPress={handleCreate} />
        </View>
      </ThemedModal>

      <ThemedPickerModal
        visible={clientPickerVisible}
        title="Select client"
        selectedKey={client?.id}
        items={clients}
        getKey={(c) => c.id}
        getLabel={(c) => c.name}
        onSelect={setClient}
        onClose={() => setClientPickerVisible(false)}
      />

      <ThemedPickerModal
        visible={categoryPickerVisible}
        title="Select category"
        selectedKey={category?.id}
        getColor={item => item.color}
        items={categories}
        getKey={(c) => c.id}
        getLabel={(c) => c.name}
        onSelect={setCategory}
        onClose={() => setCategoryPickerVisible(false)}
      />

      <ThemedPickerModal
        visible={stagePickerVisible}
        title="Select stage"
        selectedKey={stage?.id}
        getColor={item => item.color}
        items={stages}
        getKey={(s) => s.id}
        getLabel={(s) => s.name}
        onSelect={setStage}
        onClose={() => setStagePickerVisible(false)}
      />
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    screen: { flex: 1, backgroundColor: tokens.background },
    header: {
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
      paddingHorizontal: 16,
      paddingTop: 12,
    },
    headerTitle: {
      fontSize: font.title + 4,
      fontWeight: "700" as const,
      color: tokens.textPrimary,
      letterSpacing: 1,
      ...mono,
    },
    addButton: {
      width: 48,
      height: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tokens.accent,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      backgroundColor: tokens.accentGlow,
    },
    addButtonText: { color: tokens.accent, fontSize: 22, fontWeight: "700" as const, marginTop: -2, ...mono },
    searchInput: {
      marginHorizontal: 16,
      borderWidth: 1,
      borderColor: tokens.border,
      borderRadius: 14,
      padding: 12,
      fontSize: font.body,
      color: tokens.textPrimary,
      backgroundColor: tokens.surface,
      ...mono,
    },
    searchPlaceholder: { color: tokens.textMuted },
    list: { flex: 1, marginTop: 8 },
    listContent: { paddingBottom: 24 },
    offlineNotice: {
      marginHorizontal: 16,
      marginBottom: 4,
      color: tokens.textMuted,
      fontSize: font.label,
      ...mono,
    },
    sectionHeader: {
      marginHorizontal: 16,
      marginTop: 12,
      marginBottom: 4,
      color: tokens.accent,
      fontWeight: "700" as const,
      fontSize: font.label,
      letterSpacing: 1.5,
      textTransform: "uppercase" as const,
      ...mono,
    },
    sectionHeaderSpaced: { marginTop: 20 },
    row: {
      backgroundColor:tokens.surface,borderRadius:18,marginVertical:4,paddingHorizontal:14,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      marginHorizontal: 16,
      paddingVertical: 12,
      borderWidth: 1,
      borderColor: tokens.border,
      gap: 12,
    },
    rowLeft: { flex: 1, gap: 1 },
    rowClientName: { fontSize: font.body + 1, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    rowAddress: { fontSize: font.label, color: tokens.textMuted, ...mono },
    rowJobTitle: { fontSize: font.body, color: tokens.textPrimary, marginTop: 3, ...mono },
    stageBadge: {
      alignSelf: "flex-start" as const,
      marginTop: 6,
      borderWidth: 1,
      borderColor: tokens.border,
      borderRadius: 100,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    stageBadgeText: {
      fontSize: font.label - 1,
      fontWeight: "700" as const,
      color: tokens.textMuted,
      letterSpacing: 0.5,
      ...mono,
    },
    rowNumber: { alignSelf:"flex-start" as const,maxWidth:"33%" as const, fontSize: font.label, fontWeight: "700" as const, color: tokens.accent, letterSpacing: 1, ...mono },
    empty: { marginHorizontal: 16, color: tokens.textMuted, fontSize: font.body - 1, ...mono },
    modalTitle: {
      fontSize: font.title,
      fontWeight: "700" as const,
      color: tokens.accent,
      marginBottom: 4,
      letterSpacing: 1.5,
      textTransform: "uppercase" as const,
      ...mono,
    },
    pickerField: { borderWidth: 1, borderColor: tokens.border, borderRadius: 14, padding: 12, backgroundColor: tokens.background, gap: 4 },
    pickerFieldHalf: { flex: 1 },
    pickerRow: { flexDirection: "row" as const, gap: 8 },
    pickerFieldLabel: {
      fontSize: font.label,
      fontWeight: "700" as const,
      color: tokens.textMuted,
      letterSpacing: 1,
      textTransform: "uppercase" as const,
      ...mono,
    },
    pickerFieldText: { fontSize: font.body, color: tokens.textPrimary, ...mono },
    pickerFieldPlaceholder: { fontSize: font.body, color: tokens.textMuted, ...mono },
    clientSummary: { backgroundColor: tokens.background, borderRadius: 14, borderWidth: 1, borderColor: tokens.border, padding: 10, gap: 2 },
    clientSummarySub: { fontSize: font.label, color: tokens.textMuted, ...mono },
    multiline: { minHeight: 80, textAlignVertical: "top" as const },
    modalActions: { flexDirection: "row" as const, justifyContent: "flex-end" as const, alignItems: "center" as const, gap: 20, marginTop: 8 },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    error: { color: tokens.danger, ...mono },
  };
}
