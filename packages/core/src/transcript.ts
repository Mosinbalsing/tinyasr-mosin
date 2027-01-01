import type { AsrEvent, Word } from './types.js';

/** Joins words with spaces, except before a word marked join (punctuation, "\n", CJK). */
export function wordsToText(words: Word[]): string {
  let s = '';
  for (const w of words) s += s && !w.join ? ' ' + w.text : w.text;
  return s;
}

/** Keeps the transcript of a live session from TinyASR's events (INTEGRATION.md, "Live dictation"). */
export class Transcript {
  final: Word[] = [];
  partial: Word[] = [];

  /** Applies events; returns the new final words of this batch. */
  apply(events: AsrEvent[]): { committed: Word[]; eou?: number } {
    const committed: Word[] = [];
    let eou: number | undefined;
    for (const ev of events) {
      switch (ev.type) {
        case 'commit':
          this.final.push(...ev.words);
          committed.push(...ev.words);
          this.partial = [];
          break;
        case 'partial':
          this.partial = [...ev.open, ...ev.tail];
          break;
        case 'replace':
          this.final = [...ev.words];
          this.partial = [];
          break;
        case 'eou':
          eou = ev.p;
          break;
      }
    }
    return { committed, eou };
  }

  get finalText(): string {
    return wordsToText(this.final);
  }

  get partialText(): string {
    return wordsToText(this.partial);
  }

  /** Final text plus the current partial. */
  get text(): string {
    return wordsToText([...this.final, ...this.partial]);
  }
}

/**
 * When to trust tinylid while listening (thresholds from TinyASR's web demo, INTEGRATION.md): the less speech it
 * heard, the surer it must be.
 */
export function detectionThreshold(secondsOfAudio: number): number {
  if (secondsOfAudio < 2) return 0.85;
  if (secondsOfAudio < 5) return 0.75;
  return 0.6;
}

/** At the end of a recording, take tinylid's guess only from this probability up. */
export const FINAL_DETECTION_THRESHOLD = 0.4;
