// The connected beta uses the same native modules and transport as JMS.
const {getDefaultConfig} = require("expo/metro-config");
module.exports = getDefaultConfig(__dirname);
