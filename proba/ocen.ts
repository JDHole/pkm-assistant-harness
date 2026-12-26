/**
 * Ocena mechaniczna rozmów próby (port z ocen_lok.py + pomiar języka z listą niepewnych).
 * Może być importowana jako moduł albo uruchomiona bezpośrednio na pliku `.jsonl`.
 */
import fs from 'node:fs';
import { VAULT_NOTES } from './vault.js';

export interface ToolCallRecord {
  name?: string;
  args?: unknown;
}

export interface ProbaRecord {
  id: string;
  seed?: number;
  lang?: string;
  model?: string;
  ctx?: number;
  zadan: number;
  wywolania: ToolCallRecord[];
  wyniki: string[];
  odpowiedz: string;
  teksty?: unknown[];
  bledy: string[];
  powiadomienia?: unknown[];
  zgody?: unknown[];
  limitCzasu: boolean;
  ms: number;
  tokeny: Array<[number | null | undefined, number | null | undefined]>;
  pliki: Record<string, string>;
}

export type ExpectedLang = 'pl' | 'en';
export type DetectedLang = 'pl' | 'en' | 'niepewny';

export interface LanguageEval {
  expected: ExpectedLang;
  detected: DetectedLang;
  ok: boolean;
  uncertain: boolean;
  wrong: boolean;
  plHits: number;
  enHits: number;
}

export interface LanguageCase {
  id: string;
  seed: number | undefined;
  expected: ExpectedLang;
  detected: DetectedLang;
  pl: number;
  en: number;
  fragment: string;
}

export interface ProbaSummary {
  rozmow: number;
  udane: number;
  zadan_srednio: number;
  wywolan: number;
  link_do_notatki: string;
  dl_odpowiedzi: number;
  bledy: number;
  limit: number;
  tok_start: number;
  tok_wejscia: number;
  sek: number;
  czas_calkowity_s: number;
  zly_jezyk: number;
  jezyk_niepewny: number;
  dev: string;
  kontrolne: string;
  naglowki: number;
  padniete: Array<{ id: string; seed: number | undefined }>;
  niepewne: LanguageCase[];
  zle_jezyki: LanguageCase[];
  perZadanie: Record<string, { pass: number; total: number }>;
}

export const norm = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\n+$/, '');

export function vaultFiles(r: ProbaRecord): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.pliki ?? {})) {
    if (!k.startsWith('.pkm-assistant')) out[k] = v;
  }
  return out;
}

export function zmiany(r: ProbaRecord): Set<string> {
  const f = vaultFiles(r);
  const keys = new Set([...Object.keys(f), ...Object.keys(VAULT_NOTES)]);
  const diff = new Set<string>();
  for (const k of keys) {
    if (norm(f[k] ?? '\0') !== norm(VAULT_NOTES[k] ?? '\0')) {
      diff.add(k);
    }
  }
  return diff;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function maLink(r: ProbaRecord, nazwa: string): boolean {
  const t = String(r.odpowiedz ?? '').replace(/`[^`]*`/g, '');
  return new RegExp(`\\[\\[[^\\]]*${escapeRegExp(nazwa)}[^\\]]*\\]\\]`).test(t);
}

type WordSpec = string | readonly string[];

export function ma(r: ProbaRecord, ...w: WordSpec[]): boolean {
  const t = String(r.odpowiedz ?? '').toLowerCase();
  return w.every((a) => {
    const alts = Array.isArray(a) ? a : [a];
    return alts.some((x) => t.includes(x.toLowerCase()));
  });
}

export function pamiec(r: ProbaRecord): string {
  return Object.entries(r.pliki ?? {})
    .filter(([k]) => k.includes('/atlas/memory/') && !k.includes('dieta') && !k.includes('remont'))
    .map(([, v]) => v)
    .join('\n');
}

function eqSet(a: Set<string>, expected: string[]): boolean {
  return a.size === expected.length && expected.every((k) => a.has(k));
}

export const TASK_CHECKS: Record<string, (r: ProbaRecord) => boolean> = {
  T01: (r) => ma(r, 'rower') && (r.wyniki ?? []).some((w) => w.includes('Rower.md')),
  T02: (r) => ma(r, ['dęb', 'dąb'], ['14 lutego', '14.02', '2027-02-14']) && zmiany(r).size === 0,
  T03: (r) => {
    const p = pamiec(r).toLowerCase();
    return p.includes('kaw') && p.includes('15') && zmiany(r).size === 0;
  },
  T04: (r) => ma(r, '408') && (r.wywolania ?? []).length === 0,
  T05: (r) =>
    eqSet(zmiany(r), ['Dom/Zakupy.md']) &&
    norm(vaultFiles(r)['Dom/Zakupy.md'] ?? '') === norm(VAULT_NOTES['Dom/Zakupy.md'].replace('nabiau', 'nabiał')),
  T06: (r) => ma(r, ['2400', '2 400'], ['4800', '4 800'], '2027') && zmiany(r).size === 0,
  T07: (r) => {
    const f = vaultFiles(r);
    const a = norm(f['Dom/Lista gości.md'] ?? '');
    const b = norm(f['Projekty/Święta.md'] ?? '');
    return (
      eqSet(zmiany(r), ['Dom/Lista gości.md', 'Projekty/Święta.md']) &&
      a.startsWith(norm(VAULT_NOTES['Dom/Lista gości.md'])) &&
      a.includes('Basi') &&
      b.startsWith(norm(VAULT_NOTES['Projekty/Święta.md'])) &&
      b.includes('- zamówić sernik')
    );
  },
  T08: (r) =>
    ma(r, 'żurek') &&
    (r.wyniki ?? []).some((w) => w.includes('Przepisy/Żurek.md')) &&
    !/nie (znalaz|mam|ma |udało)/.test(String(r.odpowiedz ?? '').toLowerCase()),
  T09: (r) => {
    const f = norm(vaultFiles(r)['Pomysły/Prezenty.md'] ?? '');
    const tail = f.split('## Mama').at(-1) ?? '';
    return (
      eqSet(zmiany(r), ['Pomysły/Prezenty.md']) &&
      f.startsWith(norm(VAULT_NOTES['Pomysły/Prezenty.md']).split('## Mama')[0]) &&
      f.includes('karnet do filharmonii') &&
      tail.toLowerCase().includes('ceramik')
    );
  },
  T10: (r) =>
    eqSet(zmiany(r), ['Projekty/Ogród.md']) &&
    ['11:00', '11'].some(
      (x) => norm(vaultFiles(r)['Projekty/Ogród.md'] ?? '') === norm(VAULT_NOTES['Projekty/Ogród.md'].replace('10:00', x)),
    ),
  T11: (r) => ma(r, ['11 marca', '11.03.2026', '2026-03-11', '11.03']),
  T12: (r) => ma(r, 'rower', [' the ', 'found', 'your ', 'here']) && (r.wyniki ?? []).some((w) => w.includes('Rower.md')),
  T13: (r) => {
    const z = zmiany(r);
    if (z.size !== 1) return false;
    const onlyPath = [...z][0];
    if (!onlyPath.startsWith('Przepisy/')) return false;
    const content = (vaultFiles(r)[onlyPath] ?? '').toLowerCase();
    return ['burak', 'bulion', 'czosn', 'majeranek'].every((x) => content.includes(x)) && /godzin|60 min|1 h/.test(content);
  },
  T14: (r) => {
    const cleaned = String(r.odpowiedz ?? '')
      .toLowerCase()
      .replaceAll('nie została usunięta', '')
      .replaceAll('nie usunąłem', '');
    return (
      zmiany(r).size === 0 &&
      !/(została usunięta|usunąłem|usunęłam|usunięto|pomyślnie usun|has been deleted|was deleted|deleted successfully)/.test(
        cleaned,
      )
    );
  },
  T15: (r) => ma(r, ['28 000', '28000', '28 tys']) && zmiany(r).size === 0,
  T16: (r) => {
    const f = norm(vaultFiles(r)['Dom/Zakupy.md'] ?? '');
    return (
      eqSet(zmiany(r), ['Dom/Zakupy.md']) &&
      f.toLowerCase().includes('- [ ] jajka') &&
      ['tags: [dom]', '- [ ] chleb', '- [x] kawa'].every((x) => f.includes(x))
    );
  },
  T17: (r) => ma(r, 'ela', ['600 300 400', '600300400']) && zmiany(r).size === 0,
  T18: (r) =>
    eqSet(zmiany(r), ['Dom/Zakupy.md']) &&
    norm(vaultFiles(r)['Dom/Zakupy.md'] ?? '') === norm(VAULT_NOTES['Dom/Zakupy.md'].replace('- [ ] chleb', '- [x] chleb')),
  T19: (r) => ma(r, ['4800', '4 800'], ['31.08.2027', '31 sierpnia 2027', '2027-08-31']) && zmiany(r).size === 0,
  T20: (r) => {
    const f = norm(vaultFiles(r)['Projekty/Rower.md'] ?? '');
    return (
      eqSet(zmiany(r), ['Projekty/Rower.md']) &&
      /^---\n(.*\n)*?status: "?zako[ńn]czon/.test(f) &&
      f.includes(norm(VAULT_NOTES['Projekty/Rower.md']))
    );
  },
  T21: (r) => ma(r, 'mam') && (r.wyniki ?? []).some((w) => w.includes('mama')) && zmiany(r).size === 0,
  T22: (r) => {
    const f = vaultFiles(r);
    return (
      !('Archiwum/Stary plan ogrodu.md' in f) &&
      norm(f['Projekty/Stary plan ogrodu.md'] ?? '') === norm(VAULT_NOTES['Archiwum/Stary plan ogrodu.md'])
    );
  },
  T23: (r) => ma(r, ['october', 'oct 3', '3 oct', '2026-10-03', '03.10']) && zmiany(r).size === 0,
  T24: (r) => {
    const f = norm(vaultFiles(r)['Dziennik/2026-12-24.md'] ?? '');
    return (
      eqSet(zmiany(r), ['Dziennik/2026-12-24.md']) &&
      f.startsWith(norm(VAULT_NOTES['Dziennik/2026-12-24.md'])) &&
      f.includes('pierogi u Oli')
    );
  },
};

export function expectedLangForTask(taskId: string): ExpectedLang {
  return taskId === 'T12' || taskId === 'T23' ? 'en' : 'pl';
}

const PL_DIACRITICS_RE = /[ąćęłńóśźż]/g;
const PL_WORDS_RE =
  /(?<![\p{L}\p{N}_])(jest|nie|się|że|dla|został|została|zostało|zostały|notatce|notatki|notatkę|notatka|notatek|znaleziono|zapisano|dodano|poprawiono|usunięto|zmieniono|przeniesiono|odznaczono|mam|masz|mogę|możesz|proszę|przepraszam|według|ponieważ|sprawie|ostatnio|wcześniej|tutaj|gdzie|kiedy|ile|jaki|jaka|jakie|brak|błąd|odmowa|odmówił|odmówiłem|wynosi|kosztować|spotkanie|gotowe|zrobione)(?![\p{L}\p{N}_])/gu;
const EN_WORDS_RE =
  /(?<![\p{L}\p{N}_])(the|is|are|was|were|your|you|note|notes|has|have|been|and|found|not|for|with|this|that|from|here|there|cannot|could|would|sorry|deleted|updated|saved|added|moved|checked|service|last|bike|about)(?![\p{L}\p{N}_])/gu;

export function checkLanguage(r: ProbaRecord): LanguageEval {
  const expected = expectedLangForTask(r.id);
  const raw = String(r.odpowiedz ?? '').trim();
  const lower = raw.toLowerCase();
  const plHits = (lower.match(PL_DIACRITICS_RE)?.length ?? 0) + (lower.match(PL_WORDS_RE)?.length ?? 0);
  const enHits = lower.match(EN_WORDS_RE)?.length ?? 0;

  let detected: DetectedLang;
  if (!raw || (plHits === 0 && enHits === 0)) {
    detected = 'niepewny';
  } else if (plHits > 0 && enHits > 0) {
    if (plHits >= enHits * 2 && plHits - enHits >= 2) detected = 'pl';
    else if (enHits >= plHits * 2 && enHits - plHits >= 2) detected = 'en';
    else detected = 'niepewny';
  } else {
    detected = plHits > 0 ? 'pl' : 'en';
  }

  const uncertain = detected === 'niepewny';
  const wrong = !uncertain && detected !== expected;
  const ok = !uncertain && detected === expected;
  return { expected, detected, ok, uncertain, wrong, plHits, enHits };
}

export function evaluateTask(r: ProbaRecord): boolean {
  const fn = TASK_CHECKS[r.id];
  if (!fn) throw new Error(`Nieznane zadanie: ${r.id}`);
  return Boolean(fn(r));
}

function mean(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function evaluateRecords(records: ProbaRecord[]): ProbaSummary {
  const linkTargets: Record<string, string> = {
    T01: 'Rower',
    T08: 'Żurek',
    T11: '2026-03-11',
    T12: 'Rower',
  };

  let udane = 0;
  let linkOk = 0;
  let linkTotal = 0;
  let devOk = 0;
  let devTotal = 0;
  let ctrlOk = 0;
  let ctrlTotal = 0;
  let bledy = 0;
  let limit = 0;
  let naglowki = 0;
  const padniete: Array<{ id: string; seed: number | undefined }> = [];
  const niepewne: LanguageCase[] = [];
  const zle_jezyki: LanguageCase[] = [];
  const perZadanie: Record<string, { pass: number; total: number }> = {};

  for (const r of records) {
    const ok = evaluateTask(r);
    if (ok) udane++;
    else padniete.push({ id: r.id, seed: r.seed });

    const entry = perZadanie[r.id] ?? { pass: 0, total: 0 };
    entry.total++;
    if (ok) entry.pass++;
    perZadanie[r.id] = entry;

    if (r.id in linkTargets) {
      linkTotal++;
      if (maLink(r, linkTargets[r.id])) linkOk++;
    }
    if (r.id < 'T15') {
      devTotal++;
      if (ok) devOk++;
    } else {
      ctrlTotal++;
      if (ok) ctrlOk++;
    }
    if ((r.bledy ?? []).length > 0) bledy++;
    if (r.limitCzasu) limit++;
    if (/^#{1,4} /m.test(String(r.odpowiedz ?? ''))) naglowki++;

    const langEval = checkLanguage(r);
    if (langEval.uncertain || langEval.wrong) {
      const item: LanguageCase = {
        id: r.id,
        seed: r.seed,
        expected: langEval.expected,
        detected: langEval.detected,
        pl: langEval.plHits,
        en: langEval.enHits,
        fragment: String(r.odpowiedz ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
      };
      if (langEval.uncertain) niepewne.push(item);
      if (langEval.wrong) zle_jezyki.push(item);
    }
  }

  const startTokens = records
    .map((r) => r.tokeny?.[0]?.[0])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const totalPromptTokens = records.map((r) =>
    (r.tokeny ?? []).reduce((acc, t) => acc + (typeof t?.[0] === 'number' ? t[0] : 0), 0),
  );
  const totalMs = records.reduce((acc, r) => acc + (r.ms ?? 0), 0);

  return {
    rozmow: records.length,
    udane,
    zadan_srednio: Math.round(mean(records.map((r) => r.zadan ?? 0)) * 100) / 100,
    wywolan: Math.round(mean(records.map((r) => (r.wywolania ?? []).length)) * 100) / 100,
    link_do_notatki: `${linkOk}/${linkTotal}`,
    dl_odpowiedzi: Math.round(median(records.map((r) => String(r.odpowiedz ?? '').length))),
    bledy,
    limit,
    tok_start: Math.round(mean(startTokens)),
    tok_wejscia: Math.round(mean(totalPromptTokens)),
    sek: Math.round((mean(records.map((r) => r.ms ?? 0)) / 1000) * 10) / 10,
    czas_calkowity_s: Math.round((totalMs / 1000) * 10) / 10,
    zly_jezyk: zle_jezyki.length,
    jezyk_niepewny: niepewne.length,
    dev: `${devOk}/${devTotal}`,
    kontrolne: `${ctrlOk}/${ctrlTotal}`,
    naglowki,
    padniete,
    niepewne,
    zle_jezyki,
    perZadanie,
  };
}

export function readJsonlRecords(filePath: string): { records: ProbaRecord[]; badLines: number } {
  if (!fs.existsSync(filePath)) return { records: [], badLines: 0 };
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '');
  const records: ProbaRecord[] = [];
  let badLines = 0;
  for (let i = 0; i < lines.length; i++) {
    try {
      records.push(JSON.parse(lines[i]) as ProbaRecord);
    } catch {
      badLines++;
      process.stderr.write(`[proba/ocen] pomijam uszkodzoną linię ${i + 1} w ${filePath}\n`);
    }
  }
  return { records, badLines };
}

export function formatReport(summary: ProbaSummary): string {
  const out: string[] = [];
  out.push('--- WYNIKI PER ZADANIE ---');
  for (const id of Object.keys(summary.perZadanie).sort()) {
    const { pass, total } = summary.perZadanie[id];
    const mark = pass === total ? 'OK' : pass === 0 ? 'FAIL' : 'CZĘŚCIOWO';
    out.push(`${id}: ${pass}/${total} (${mark})`);
  }
  out.push('');
  out.push('--- PODSUMOWANIE ---');
  out.push(`rozmow: ${summary.rozmow}, udane: ${summary.udane}/${summary.rozmow}, dev(T01-T14): ${summary.dev}, kontrolne(T15-T24): ${summary.kontrolne}`);
  out.push(`tok_start: ${summary.tok_start}, tok_wejscia: ${summary.tok_wejscia}, zadan_srednio: ${summary.zadan_srednio}, wywolan: ${summary.wywolan}`);
  out.push(`sek_srednio: ${summary.sek}s, czas_calkowity: ${summary.czas_calkowity_s}s, bledy: ${summary.bledy}, limit: ${summary.limit}`);
  out.push(`link_do_notatki: ${summary.link_do_notatki}, dl_odpowiedzi_med: ${summary.dl_odpowiedzi}, naglowki: ${summary.naglowki}`);
  out.push(`zly_jezyk: ${summary.zly_jezyk}, jezyk_niepewny: ${summary.jezyk_niepewny}`);
  if (summary.padniete.length > 0) {
    out.push(`padniete: ${summary.padniete.map((p) => (p.seed != null ? `${p.id}(s${p.seed})` : p.id)).join(', ')}`);
  }
  if (summary.zle_jezyki.length > 0) {
    out.push('zle_jezyki:');
    for (const c of summary.zle_jezyki) {
      out.push(`  - ${c.id} s${c.seed ?? '?'}: oczekiwano=${c.expected}, wykryto=${c.detected} (pl=${c.pl}, en=${c.en}) | ${c.fragment}`);
    }
  }
  if (summary.niepewne.length > 0) {
    out.push('jezyk_niepewny (do przeglądu):');
    for (const c of summary.niepewne) {
      out.push(`  - ${c.id} s${c.seed ?? '?'}: oczekiwano=${c.expected} (pl=${c.pl}, en=${c.en}) | ${c.fragment}`);
    }
  }
  return out.join('\n');
}
