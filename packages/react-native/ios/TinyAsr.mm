// iOS side of @mosinbalsing/tinyasr-react-native: NOT WRITTEN YET (Phase 3 of the plan).
//
// What goes here, mirroring android/src/main/java/com/mosin/tinyasr/TinyAsrModule.kt:
// - a class implementing the generated NativeTinyAsrSpec (codegen "TinyAsrSpec"), registered as "TinyAsr"
// - load(): download to the Application Support folder, gunzip, tinyasr_load_file(), tinyasr_set_threads() with
//   sysctlbyname("hw.perflevel0.physicalcpu") (the performance cores), on a serial queue of user-initiated QoS
// - start(): AVAudioSession .record, AVAudioEngine input tap, AVAudioConverter to 16 kHz mono float, 640-sample
//   chunks to tinyasr_session_push(), emit "TinyAsrEvents" with the JSON it returns
// - transcribeFile(): AVAudioFile + AVAudioConverter to 16 kHz mono float, then tinyasr_file_* as in tinyasr_jni.c
// - detect(): tinylid_load / tinylid_set_vad / tinylid_detect
// TinyASRSwift (https://swiftpackageindex.com/cayde-6/TinyASRSwift, Apache 2.0) is a working Swift wrapper to learn from.
#import <Foundation/Foundation.h>
