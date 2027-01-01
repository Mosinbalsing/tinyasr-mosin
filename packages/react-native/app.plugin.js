// Expo config plugin: adds the microphone permission on Android and iOS.
// app.json: { "expo": { "plugins": [["@mosinbalsing/tinyasr-react-native", { "microphonePermission": "..." }]] } }
const { withAndroidManifest, withInfoPlist, AndroidConfig } = require('@expo/config-plugins');

const DEFAULT = 'Allow $(PRODUCT_NAME) to use the microphone for speech-to-text.';

module.exports = function withTinyAsr(config, props = {}) {
  config = withInfoPlist(config, (c) => {
    c.modResults.NSMicrophoneUsageDescription = props.microphonePermission || c.modResults.NSMicrophoneUsageDescription || DEFAULT;
    return c;
  });
  config = withAndroidManifest(config, (c) => {
    AndroidConfig.Permissions.ensurePermissions(c.modResults, ['android.permission.RECORD_AUDIO', 'android.permission.INTERNET']);
    return c;
  });
  return config;
};
