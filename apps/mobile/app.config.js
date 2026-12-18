const kotlinVersion = "2.2.0";
const maps = process.env.GOOGLE_MAPS_API_KEY_ANDROID;
const services = require("node:fs").existsSync(__dirname+"/google-services.beta.json");
module.exports = {expo:{
  name:"JMS Beta",slug:"jmssaas-mobile",version:"1.20.0",scheme:"jmssaas-beta",
  platforms:["android"],orientation:"portrait",userInterfaceStyle:"dark",icon:"./assets/icon.png",
  android:{
    package:"au.bingley.jmssaas.beta",versionCode:23,allowBackup:false,predictiveBackGestureEnabled:false,
    ...(services?{googleServicesFile:"./google-services.beta.json"}:{}),
    adaptiveIcon:{foregroundImage:"./assets/android-icon-foreground.png",backgroundColor:"#04D8B2"},
    permissions:["android.permission.INTERNET"],
    blockedPermissions:["android.permission.RECORD_AUDIO","android.permission.SYSTEM_ALERT_WINDOW"]
  },
  updates:{enabled:false},
  plugins:[
    "expo-router","./plugins/withOnUserLeaveHintFix.js",
    ["./plugins/withTapToPay.js",{kotlinVersion}],
    ["expo-build-properties",{android:{minSdkVersion:26,kotlinVersion,buildArchs:["arm64-v8a"]}}],
    ["expo-image-picker",{microphonePermission:false}],
    ["expo-camera",{recordAudioAndroid:false}],
    "@react-native-community/datetimepicker","expo-location",
    ["react-native-maps",{androidGoogleMapsApiKey:maps||"beta-key-not-configured"}],
    ["expo-notifications",{icon:"./assets/android-icon-foreground.png",color:"#59E8D3"}]
  ],
  extra:{router:{},betaMaps:!!maps,betaPush:services,eas:{projectId:"71ee6d2f-cd5f-48b9-b557-5c96fd1d50b0"}}
}};
