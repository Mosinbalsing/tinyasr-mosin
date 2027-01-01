// Expo example (development build, not Expo Go: Expo Go can't load native code).
// Not run yet: it needs the Android library built first (scripts/build-android.sh). See the README.
import { useState } from 'react';
import { Button, PermissionsAndroid, Platform, SafeAreaView, Text, View } from 'react-native';
import { createRecognizer } from '@mosinbalsing/tinyasr-react-native';
import { useSpeechToText } from '@mosinbalsing/tinyasr/react';

async function askMic() {
  if (Platform.OS !== 'android') return true;
  return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === 'granted';
}

export default function App() {
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const stt = useSpeechToText({ create: createRecognizer, language });
  return (
    <SafeAreaView style={{ flex: 1, padding: 24, gap: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: '600' }}>Offline speech-to-text</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title="English" onPress={() => setLanguage('en')} disabled={language === 'en'} />
        <Button title="Hindi" onPress={() => setLanguage('hi')} disabled={language === 'hi'} />
      </View>
      <Button
        title={stt.recording ? 'Stop' : 'Record'}
        onPress={async () => (stt.recording ? stt.stop() : (await askMic()) && stt.start())}
      />
      <Text>{stt.status}{stt.language ? ` · ${stt.language}` : ''}</Text>
      {stt.error && <Text style={{ color: 'red' }}>{stt.error.message}</Text>}
      <Text style={{ fontSize: 18 }}>{stt.text}</Text>
    </SafeAreaView>
  );
}
