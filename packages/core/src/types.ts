/** One recognized word. Times are in seconds from the start of the audio. */
export interface Word {
  text: string;
  start: number;
  end: number;
  /** When true, no space goes before this word (punctuation, "\n" paragraph breaks, CJK). */
  join?: boolean;
}

/** Events TinyASR's live session returns from push / finish (see include/tinyasr.h, library version 10). */
export type AsrEvent =
  | { type: 'commit'; words: Word[] }
  | { type: 'partial'; open: Word[]; tail: Word[] }
  | { type: 'replace'; words: Word[] }
  | { type: 'eou'; at: number; p: number };

/** A language code as the model files name them, e.g. "en", "hi", "uz-Cyrl". */
export type LanguageCode = string;

export interface RecognizerOptions {
  /**
   * The language to recognize, or "auto" to detect it with tinylid among `candidates`.
   * TinyASR recognizes exactly one language per recording. Default: "en".
   */
  language?: LanguageCode | 'auto';
  /** Languages the speaker is likely to use, most likely first. Used with language "auto". Default: ["en"]. */
  candidates?: LanguageCode[];
  /** Where the model files are. Default: TinyASR's Hugging Face repo. Set your own CDN here to self-host. */
  modelBaseUrl?: string;
  /** Beam width of the accurate pass: 0 is TinyASR's default (4), 1 is greedy and fastest. Default: 1 on web. */
  beam?: number;
  /** Load the optional paragraph model (tinypar, ~0.7 MiB) so long text is split into paragraphs. Default: false. */
  paragraphs?: boolean;
  /** Progress of model downloads, 0 to 1. */
  onProgress?: (progress: DownloadProgress) => void;
}

export interface DownloadProgress {
  file: string;
  loaded: number;
  total: number;
  /** 0..1 for this file; NaN when the server sent no length. */
  fraction: number;
}

export interface StartOptions {
  /** The words not final yet, as one string (replace what you showed before). */
  onPartial?: (text: string) => void;
  /** New final words. */
  onFinal?: (words: Word[]) => void;
  /** The whole transcript so far: final text plus the current partial. Easiest to render. */
  onText?: (text: string) => void;
  /** A pause. p above 0.5 means the sentence most likely ended. */
  onEndOfTurn?: (p: number) => void;
  /** Language in use; called once at start, and again if auto-detect switches. */
  onLanguage?: (code: LanguageCode) => void;
  onError?: (error: Error) => void;
}

export interface TranscribeOptions {
  language?: LanguageCode | 'auto';
  candidates?: LanguageCode[];
  /** 0..1 while the file is transcribed. */
  onProgress?: (fraction: number) => void;
  /** Words as soon as each piece is ready. */
  onWords?: (words: Word[]) => void;
}

export interface TranscriptResult {
  text: string;
  language: LanguageCode;
  words: Word[];
}

export interface RecordingSession {
  /** Stops the microphone, flushes the last words and returns the final transcript. */
  stop(): Promise<TranscriptResult>;
  /** Stops without waiting for the last words. */
  cancel(): void;
  readonly language: LanguageCode;
}

export interface Recognizer {
  /** Starts the microphone and live transcription. */
  start(options?: StartOptions): Promise<RecordingSession>;
  /** Transcribes a recorded file: a Blob or File on web, a file URI on React Native. */
  transcribeFile(input: unknown, options?: TranscribeOptions): Promise<TranscriptResult>;
  /** For apps that capture audio themselves: 16 kHz mono float in [-1, 1]. */
  transcribePcm(pcm: Float32Array, options?: TranscribeOptions): Promise<TranscriptResult>;
  /** Downloads the models for these languages ahead of time (for example on Wi-Fi). */
  download(languages: LanguageCode[]): Promise<void>;
  isDownloaded(language: LanguageCode): Promise<boolean>;
  deleteModels(): Promise<void>;
  /** The languages this library version can recognize. */
  languages(): LanguageCode[];
  /** Frees the models and workers. */
  dispose(): Promise<void>;
}
