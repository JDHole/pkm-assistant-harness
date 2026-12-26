/**
 * Czyste helpery CLI i wznawiania biegu próby (bez importów `@plugin/` ani `obsidian` — testowalne pod AVA).
 */
import os from 'node:os';
import path from 'node:path';
import type { ProbaRecord } from './ocen.js';
import type { ProbaLang } from './vault.js';

export interface ProbaTask {
  id: string;
  tekst: string;
  zgoda: 'approve' | 'deny';
}

export interface ProbaCliFlags {
  model: string;
  ctx: number;
  seeds: number[];
  tasks: string[];
  lang: ProbaLang;
  out: string;
  evalOnly: string | null;
  timeoutMs: number;
  help: boolean;
}

function parseCsv(val: string): string[] {
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseProbaArgs(argv: string[]): ProbaCliFlags {
  let model = 'qwen3-vl:8b-instruct';
  let ctx = 16384;
  let seeds: number[] = [1, 2, 3];
  let tasks: string[] = [];
  let lang: ProbaLang = 'pl';
  let out = '';
  let evalOnly: string | null = null;
  let timeoutMs = 240000;
  let help = false;

  const takeValue = (i: number, flag: string, inline?: string): { val: string; nextIdx: number } => {
    if (inline !== undefined) return { val: inline, nextIdx: i };
    const next = argv[i + 1];
    if (next === undefined) throw new Error(`Brak wartości dla flagi ${flag}`);
    return { val: next, nextIdx: i + 1 };
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      help = true;
      continue;
    }
    const eqIdx = a.indexOf('=');
    const flag = eqIdx >= 0 ? a.slice(0, eqIdx) : a;
    const inline = eqIdx >= 0 ? a.slice(eqIdx + 1) : undefined;

    switch (flag) {
      case '--model': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        model = val;
        i = nextIdx;
        break;
      }
      case '--ctx': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        const parsed = Number(val);
        if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`Nieprawidłowe --ctx: ${val}`);
        ctx = parsed;
        i = nextIdx;
        break;
      }
      case '--seeds': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        const parsed = parseCsv(val).map(Number);
        if (parsed.length === 0 || parsed.some((n) => !Number.isInteger(n))) {
          throw new Error(`Nieprawidłowe --seeds: ${val}`);
        }
        seeds = parsed;
        i = nextIdx;
        break;
      }
      case '--tasks':
      case '--only': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        tasks = parseCsv(val).map((t) => t.toUpperCase());
        i = nextIdx;
        break;
      }
      case '--lang': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        if (val !== 'pl' && val !== 'en') throw new Error(`Nieprawidłowe --lang (pl|en): ${val}`);
        lang = val;
        i = nextIdx;
        break;
      }
      case '--out': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        out = val;
        i = nextIdx;
        break;
      }
      case '--eval': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        evalOnly = val;
        i = nextIdx;
        break;
      }
      case '--timeout-ms': {
        const { val, nextIdx } = takeValue(i, flag, inline);
        const parsed = Number(val);
        if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`Nieprawidłowe --timeout-ms: ${val}`);
        timeoutMs = parsed;
        i = nextIdx;
        break;
      }
      default:
        throw new Error(`Nieznana flaga: ${a}`);
    }
  }

  if (!out) {
    out = path.join(os.tmpdir(), 'pkm-proba', `wynik-${lang}.jsonl`);
  }

  return { model, ctx, seeds, tasks, lang, out, evalOnly, timeoutMs, help };
}

export function selectProbaTasks(allTasks: ProbaTask[], onlyIds: string[]): ProbaTask[] {
  if (onlyIds.length === 0) return allTasks;
  const want = new Set(onlyIds.map((s) => s.toUpperCase()));
  const known = new Set(allTasks.map((t) => t.id.toUpperCase()));
  for (const id of want) {
    if (!known.has(id)) throw new Error(`Nieznane zadanie w --tasks: ${id}`);
  }
  return allTasks.filter((t) => want.has(t.id.toUpperCase()));
}

export function taskRunKey(seed: number, taskId: string): string {
  return `${seed}:${taskId}`;
}

export function collectDoneKeys(records: ProbaRecord[]): Set<string> {
  const done = new Set<string>();
  for (const r of records) {
    if (typeof r.seed === 'number' && typeof r.id === 'string') {
      done.add(taskRunKey(r.seed, r.id));
    }
  }
  return done;
}
