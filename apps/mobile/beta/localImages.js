// Stand in for the editor's picker and storage only in the offline APK.
// Keep the asset as a local URI through the picker contract, avoiding base64 allocations.
const { File, Paths } = require("expo-file-system");
const { getDocumentAsync } = require("expo-document-picker");
const { Alert } = require("react-native");
exports.requestMediaLibraryPermissionsAsync = async () => ({ granted: true });
exports.launchImageLibraryAsync = async () => {
  try {
    const res = await getDocumentAsync({
      type: ["image/jpeg", "image/png"],
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      const file = res.assets[0];
      return {
        canceled: false,
        assets: [{ mimeType: file.mimeType, base64: file.uri }],
      };
    }
  } catch {
    Alert.alert("Couldn’t open photo", "Choose a local JPEG or PNG.");
  }
  return { canceled: true };
};
exports.decode = (uri) => uri;
function pathFor(name) {
  return new File(Paths.document, "practice-line-" + name.split("/").pop());
}
exports.storage = {
  from: () => ({
    async upload(name, uri) {
      await new File(uri).copy(pathFor(name));
      return { error: null };
    },
    getPublicUrl(name) {
      return { data: { publicUrl: pathFor(name).uri } };
    },
  }),
};
