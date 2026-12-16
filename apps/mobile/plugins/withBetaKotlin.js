// Expo selects KSP via kotlinVersion, but RN's root classpath selects the compiler.
// Keep these aligned without enabling payments in the offline trial.
function pinCompiler(contents, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Expected a Kotlin version");
  const entry = /^([ \t]*)classpath\s*\(\s*['"]org\.jetbrains\.kotlin:kotlin-gradle-plugin(?::[^'"]+)?['"]\s*\)/gm;
  if (contents.match(entry)?.length !== 1) {
    throw Error("Expected one Kotlin compiler classpath in android/build.gradle");
  }
  return contents.replace(entry, '$1classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:' + version + '")');
}

module.exports = function withBetaKotlin(config, { kotlinVersion }) {
  const { withProjectBuildGradle } = require("expo/config-plugins");
  return withProjectBuildGradle(config, mod => {
    mod.modResults.contents = pinCompiler(mod.modResults.contents, kotlinVersion);
    return mod;
  });
};
module.exports.pinCompiler = pinCompiler;