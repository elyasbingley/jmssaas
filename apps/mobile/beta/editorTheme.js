const { StyleSheet } = require("react-native");
const { useMemo } = require("react");
const theme = {
  fontFamily: { mobileFontFamily: "sans-serif" },
  font: { body: 16, label: 13, title: 21 },
  tokens: {
    textPrimary: "#eef8f6",
    textMuted: "#aac2bd",
    accent: "#59e8d3",
    accentGlow: "#18423b",
    surface: "#112321",
    background: "#071311",
    border: "#31544e",
    danger: "#ff9389",
    warning: "#ffd08a",
  },
};
exports.useTheme = () => theme;
exports.useThemedStyles = function useThemedStyles(factory) {
  return useMemo(() => StyleSheet.create(factory(theme)), [factory]);
};
