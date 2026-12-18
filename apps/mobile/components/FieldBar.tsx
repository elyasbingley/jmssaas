import React from "react";
import {View,Text,Pressable,StyleSheet,useWindowDimensions} from "react-native";
import Svg,{Path} from "react-native-svg";
const tabs=["Home","Jobs","Add","Calendar","More"] as const;
import { useThemedStyles, type StyleTheme } from "../lib/use-themed-styles";
const icons = {
  Home: "M3 10L12 3L21 10V21H15V14H9V21H3Z",
  Jobs: "M3 7H21V20H3ZM8 7V4H16V7M3 12H21M12 11V14",
  Add: "M5 12H19M12 5V19",
  Calendar: "M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7M8 15H10M14 15H16",
  More: "M5 12H5.3M12 12H12.3M19 12H19.3",
};
export function Navigation({ active, go, disabled }:{active:string,go:(name:string)=>void,disabled:boolean}) {
  const s = useThemedStyles(createStyles);
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 350 || fontScale > 1.25;
  return (
    <View style={s.bar}>
      {tabs.map((name) => {
        const plus = name === "Add",
          selected = name === active;
        const color = plus ? s.plus.color : selected ? s.activeText.color : s.label.color;
        return (
          <Pressable
            key={name}
            accessibilityRole={plus ? "button" : "tab"}
            accessibilityLabel={plus ? "Quick actions" : name}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => go(name)}
            style={({ pressed }) => [
              s.tab,
              selected && s.selected,
              pressed && s.press,
            ]}
          >
            <View style={plus ? s.add : null}>
              <Svg
                width={plus ? 28 : 23}
                height={plus ? 28 : 23}
                viewBox="0 0 24 24"
              >
                <Path
                  d={icons[name]}
                  stroke={color}
                  fill="none"
                  strokeWidth={name === "More" ? 3.4 : 2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            {!plus && !compact && (
              <Text
                style={[s.label, { color }]} numberOfLines={1} adjustsFontSizeToFit
              >
                {name}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
function createStyles({tokens, font, fontFamily}: StyleTheme) {
 return StyleSheet.create({
  label: {color: tokens.textMuted, fontFamily: fontFamily.mobileFontFamily, fontSize: Math.min(font.label, 11), fontWeight: "700", paddingHorizontal: 2},
  activeText: {color: tokens.accent},
  plus: {color: tokens.background},
  bar: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 12,
    marginBottom: 8,
    marginTop: 5,
    padding: 5,
    backgroundColor: tokens.surface,
    borderRadius: 36,
    borderWidth: 1,
    borderColor: tokens.border,
    elevation: 8,
  },
  tab: {
    flex: 1,
    minHeight: 54,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  selected: { backgroundColor: tokens.accentGlow },
  press: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  add: {
    backgroundColor: tokens.accent,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
});
}
