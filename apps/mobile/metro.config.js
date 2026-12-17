// Only installed in the offline Pixel build. The JMS components keep their
// production imports. Resolve the transport and theme to practice modules.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const shared = path.resolve(__dirname, "../../packages/shared/src");
config.watchFolders = [...new Set([...(config.watchFolders || []), shared])];
const previous = config.resolver.resolveRequest;
const bindings = require("./beta/bindings");
config.resolver.resolveRequest = (context, name, platform) => {
  if (Object.hasOwn(bindings, name))
    return {
      type: "sourceFile",
      filePath: path.resolve(__dirname, "beta", bindings[name]),
    };
  return (previous || context.resolveRequest)(context, name, platform);
};
module.exports = config;
