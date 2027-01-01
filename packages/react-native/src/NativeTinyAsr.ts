import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * The native side (android/, ios/): TinyASR's C API compiled for the device, microphone capture at 16 kHz, model
 * downloads into the app's documents folder. Audio never crosses into JS; only JSON text events come up.
 */
export interface Spec extends TurboModule {
  /** Downloads (if needed), unpacks and loads the model file and Silero VAD. Returns the model's language codes. */
  load(modelUrl: string, vadUrl: string, paraUrl: string | null, threads: number): Promise<string[]>;
  isDownloaded(modelUrl: string): Promise<boolean>;
  deleteModels(): Promise<void>;
  /** Starts the microphone and a live session in one language. Events arrive as "TinyAsrEvents". */
  start(modelUrl: string, language: string, beam: number): Promise<string>;
  /** Stops the microphone, finishes the session (last events are emitted) and returns the language. */
  stop(): Promise<string>;
  cancel(): void;
  /** Transcribes an audio file (file:// URI), decoded natively to 16 kHz mono. Returns JSON of Word[]. */
  transcribeFile(modelUrl: string, uri: string, language: string, beam: number): Promise<string>;
  /** Same for 16 kHz mono float audio given as base64 of little-endian float32. */
  transcribePcm(modelUrl: string, pcmBase64: string, language: string, beam: number): Promise<string>;
  /** tinylid: which candidate is spoken in the file, as JSON {language, p}, or null with no speech. */
  detect(lidUrl: string, vadUrl: string, uri: string, candidates: string): Promise<string | null>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('TinyAsr');
