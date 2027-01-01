import catalogJson from './catalog-data.js';

/**
 * The model catalog, a snapshot of TinyASR's models.json (commit caecfc0 of dkaraush/tinyasr), with only file names.
 * Each entry lists the language codes a file is offered for, default variant first, and the lowest library version
 * allowed to use it. "tinylid", "tinypar" and "silero-vad" are the helper models, not languages.
 */
export interface CatalogEntry {
  languages: string[];
  file: string;
  version: number;
}

export const CATALOG: CatalogEntry[] = catalogJson as CatalogEntry[];

/** The library version the bundled WASM and native builds are compiled from (tinyasr_version()). */
export const LIBRARY_VERSION = 10;

export const DEFAULT_MODEL_BASE_URL = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/';

export const HELPERS = ['tinylid', 'tinypar', 'silero-vad'] as const;

/** Codes compare ignoring case, with "_" equal to "-" (the library reports "sr_latn" for "sr-Latn"). */
export function normalizeCode(code: string): string {
  return code.toLowerCase().replace(/_/g, '-');
}

/** The base language: the part before the first "-" ("uz-Cyrl" -> "uz"). */
export function baseLanguage(code: string): string {
  return normalizeCode(code).split('-')[0];
}

/**
 * TinyASR's version rule (INTEGRATION.md): for each code, use the entry with the highest version that is at most
 * the library's version; ignore newer entries. Resolved per code, because a new version may regroup languages.
 */
export function resolveCatalog(entries: CatalogEntry[] = CATALOG, libVersion = LIBRARY_VERSION): Map<string, CatalogEntry> {
  const best = new Map<string, CatalogEntry>();
  for (const e of entries) {
    if (e.version > libVersion) continue;
    for (const code of e.languages) {
      const k = normalizeCode(code);
      const cur = best.get(k);
      if (!cur || e.version > cur.version) best.set(k, e);
    }
  }
  return best;
}

/** The model file for a language code, or for its base language's default variant. */
export function fileForLanguage(code: string, resolved = resolveCatalog()): CatalogEntry | undefined {
  const k = normalizeCode(code);
  const exact = resolved.get(k);
  if (exact) return exact;
  const base = baseLanguage(k);
  for (const [c, e] of resolved) if (baseLanguage(c) === base && !HELPERS.includes(c as never)) return e;
  return undefined;
}

/** The helper model file (tinylid, tinypar, silero-vad). */
export function helperFile(name: (typeof HELPERS)[number], resolved = resolveCatalog()): CatalogEntry {
  const e = resolved.get(name);
  if (!e) throw new Error(`tinyasr: no ${name} in the model catalog`);
  return e;
}

/** All speech language codes this library version can recognize, in catalog order. */
export function speechLanguages(resolved = resolveCatalog()): string[] {
  return [...resolved.keys()].filter((c) => !HELPERS.includes(c as never));
}

/** Uncompressed file name: "en-ru-uk.tzf.gz" -> "en-ru-uk.tzf". */
export function unpackedName(file: string): string {
  return file.replace(/\.gz$/, '');
}
