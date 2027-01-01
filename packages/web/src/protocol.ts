import type { AsrEvent, DownloadProgress, Word } from '@mosinbalsing/tinyasr-core';

/** Messages from the page to the recognition worker. */
export type ToWorker =
  | { id: number; type: 'init'; wasmUrls: string[]; modelBaseUrl: string; beam: number; paragraphs: boolean }
  | { id: number; type: 'prepare'; languages: string[]; lid: boolean }
  | { id: number; type: 'isDownloaded'; language: string }
  | { id: number; type: 'deleteModels' }
  | { id: number; type: 'start'; language: string; candidates: string[] }
  | { id: number; type: 'push'; pcm: Float32Array }
  | { id: number; type: 'stop' }
  | { id: number; type: 'cancel' }
  | { id: number; type: 'transcribe'; pcm: Float32Array; language: string; candidates: string[] }
  | { id: number; type: 'dispose' };

/** Messages from the worker. `id` answers a request; 0 is an unrequested notice. */
export type FromWorker =
  | { id: number; type: 'ok'; value?: unknown }
  | { id: number; type: 'error'; message: string }
  | { id: 0; type: 'progress'; progress: DownloadProgress }
  | { id: 0; type: 'events'; events: AsrEvent[] }
  | { id: 0; type: 'language'; language: string }
  | { id: 0; type: 'fileWords'; words: Word[] }
  | { id: 0; type: 'fileProgress'; fraction: number };
