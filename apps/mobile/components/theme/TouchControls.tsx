import { Pressable, StyleSheet, Text, View, type PressableProps } from "react-native";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";

export function BackButton({onPress, label = "Back"}: {onPress: PressableProps["onPress"]; label?: string}) {
  const s = useThemedStyles(createStyles);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6}
      style={({pressed}) => [s.back, pressed && s.feedback]}>
      <View style={s.left}/>
      <Text style={s.label}>{label}</Text>
    </Pressable>
  );
}

export function PickerField({style, children, disabled, ...props}: PressableProps) {
  const s = useThemedStyles(createStyles);
  return (
    <Pressable accessibilityRole="button" disabled={disabled} {...props}
      style={state => [typeof style === "function" ? style(state) : style, s.field, state.pressed && s.feedback]}>
      {state => <>
        {typeof children === "function" ? children(state) : children}
        {!disabled && <View pointerEvents="none" style={s.down}/>}
      </>}
    </Pressable>
  );
}

function createStyles({tokens:t, font}: StyleTheme) {
  return StyleSheet.create({
    back: {minHeight:48, minWidth:76, paddingHorizontal:10, gap:8, flexDirection:"row",
      alignItems:"center", justifyContent:"center", borderRadius:16, alignSelf:"flex-start"},
    left: {width:10, height:10, borderLeftWidth:2, borderBottomWidth:2, transform:[{rotate:"45deg"}], borderColor:t.accent},
    label: {color:t.accent, fontSize:Math.max(16,font.body), fontWeight:"600"},
    field: {minHeight:52, borderWidth:1, borderColor:t.border, borderRadius:16, paddingRight:38, paddingLeft:14, paddingVertical:12},
    down: {position:"absolute", right:17, top:"50%", marginTop:-6, width:10, height:10,
      borderRightWidth:2, borderBottomWidth:2, borderColor:t.accent, transform:[{rotate:"45deg"}]},
    feedback: {backgroundColor:t.accentGlow, borderColor:t.accent, opacity:0.78},
  });
}
