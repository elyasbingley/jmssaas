import { useState, type ReactNode } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";

interface PickerProps<T> {
  visible: boolean;
  title: string;
  items: T[];
  getLabel: (item: T) => string;
  getKey: (item: T) => string;
  onSelect: (item: T) => void;
  onClose: () => void;
  selectedKey?: string;
  getColor?: (item: T) => string | null | undefined;
  footer?: ReactNode;
  header?: ReactNode;
  busy?: boolean;
  closeOnSelect?: boolean;
}

// Unmount the search and list on every exit, including Android Back.
export function ThemedPickerModal<T>(props: PickerProps<T>) {
  return props.visible ? <ChoiceSheet {...props} /> : null;
}

function ChoiceSheet<T>({title, items, getLabel, getKey, onSelect, onClose, selectedKey,
  getColor, footer, header, busy, closeOnSelect = true}: PickerProps<T>) {
  const [query, setQuery] = useState("");
  const s = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const term = query.trim().toLowerCase();
  const filtered = term ? items.filter(item => getLabel(item).toLowerCase().includes(term)) : items;

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[s.sheet, {paddingBottom: Math.max(12, insets.bottom)}]} accessibilityViewIsModal>
          <View style={s.heading}>
            <Text accessibilityRole="header" style={s.title}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose}
              style={({pressed}) => [s.icon, pressed && s.active]}>
              <Text style={s.symbol}>×</Text>
            </Pressable>
          </View>
          {header}
          <View style={s.search}>
            <View accessible={false} style={s.lens}><View style={s.handle}/></View>
            <TextInput accessibilityLabel={"Search " + title} style={s.input} placeholder="Search options"
              placeholderTextColor={s.empty.color} autoCapitalize="none" autoCorrect={false}
              returnKeyType="search" value={query} onChangeText={setQuery}/>
            {!!query && <Pressable accessibilityRole="button" onPress={() => setQuery("")} style={s.icon}>
              <Text style={s.clear}>Clear</Text>
            </Pressable>}
          </View>
          <FlatList data={filtered} keyExtractor={getKey} style={s.list}
            contentContainerStyle={s.content} keyboardShouldPersistTaps="always" keyboardDismissMode="on-drag"
            extraData={selectedKey}
            renderItem={({item}) => {
              const selected = getKey(item) === selectedKey;
              const color = getColor?.(item);
              return (
                <Pressable accessibilityRole="button" accessibilityState={{selected, disabled: !!busy}}
                  disabled={busy} onPress={() => { onSelect(item); if (closeOnSelect) onClose(); }}
                  style={({pressed}) => [s.row, (selected || pressed) && s.active, pressed && s.pressed]}>
                  {color ? <View style={[s.dot, {backgroundColor: color}]}/> : null}
                  <Text style={[s.label, selected && s.clear]}>{getLabel(item)}</Text>
                  {selected ? <Text style={s.check}>✓</Text> : <View style={s.chevron}/>}
                </Pressable>
              );
            }}
            ListEmptyComponent={<Text style={s.empty}>{items.length ? "No matches. Try a different search." : "No options available."}</Text>}
            ListFooterComponent={footer ? <View>{footer}</View> : null}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles({tokens: t, font}: StyleTheme) {
  return StyleSheet.create({
    overlay: {flex:1, backgroundColor:"rgba(0,0,0,0.52)", justifyContent:"flex-end", alignItems:"center"},
    sheet: {backgroundColor:t.surface, width:"100%", maxWidth:620, maxHeight:"90%", borderTopLeftRadius:28,
      borderTopRightRadius:28, paddingHorizontal:18, paddingTop:14, borderWidth:1, borderColor:t.border, gap:12},
    heading: {flexDirection:"row", alignItems:"center", gap:12},
    title: {flex:1, fontSize:font.title+2, color:t.textPrimary, fontWeight:"700"},
    icon: {minWidth:46, minHeight:46, paddingHorizontal:8, alignItems:"center", justifyContent:"center", backgroundColor:t.background, borderRadius:23},
    symbol: {color:t.textPrimary, fontSize:25},
    search: {flexDirection:"row", alignItems:"center", gap:14, backgroundColor:t.background, borderColor:t.border, borderWidth:1, paddingLeft:16, paddingRight:4, borderRadius:16},
    lens: {width:15, height:15, borderWidth:2, borderRadius:8, borderColor:t.textMuted},
    handle: {position:"absolute", right:-6, bottom:-3, width:8, height:2, backgroundColor:t.textMuted, transform:[{rotate:"45deg"}]},
    input: {flex:1, minHeight:52, fontSize:Math.max(16,font.body), color:t.textPrimary},
    list: {flexShrink:1, flexGrow:0},
    content: {gap:8, paddingBottom:12},
    row: {flexDirection:"row", alignItems:"center", gap:12, minHeight:56, paddingHorizontal:16, paddingVertical:12,
      backgroundColor:t.background, borderWidth:1, borderColor:t.border, borderRadius:16},
    active: {backgroundColor:t.accentGlow, borderColor:t.accent},
    pressed: {opacity:0.7},
    label: {flex:1, fontSize:Math.max(16,font.body), color:t.textPrimary, fontWeight:"500"},
    clear: {fontWeight:"700", color:t.accent},
    dot: {height:14, width:14, borderRadius:7, borderWidth:1, borderColor:t.border},
    check: {fontSize:19, color:t.accent, fontWeight:"700"},
    chevron: {width:8, height:8, transform:[{rotate:"45deg"}], borderRightWidth:2, borderTopWidth:2, borderColor:t.textMuted},
    empty: {color:t.textMuted, padding:20, textAlign:"center", fontSize:font.body},
  });
}
