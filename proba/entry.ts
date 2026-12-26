/**
 * Sterownik próby zachowania: PRAWDZIWA wtyczka pod `PKM_ASSISTANT_ROOT` + PRAWDZIWY model w Ollamie (`127.0.0.1:11434`).
 * Bez podmiany promptów/narzędzi w locie, bez kluczy, z wznawianiem przerwanych biegów i oceną mechaniczną.
 */
import '../test-support/dom-shim.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootPlugin, cleanupPlugin } from '../lib/boot.js';
import { harnessRoot } from '../lib/pluginRoot.js';
import { chatFixture } from '../scenarios/_chat_fixture.js';
import { sessionOrigin } from '../scenarios/_sessionOrigin.js';
import { clearModelCache } from '@plugin/modules/models/index.js';
import { FetchStreamTransport, setLocale } from '@plugin/core/index.js';
import { writeVaultFixture } from './vault.js';
import { evaluateRecords, formatReport, readJsonlRecords } from './ocen.js';
import { collectDoneKeys, parseProbaArgs, selectProbaTasks, taskRunKey } from './cli.js';
import type { ProbaTask } from './cli.js';

// TS-any: granica składania runtime'u wtyczki i fixture czatu.
type Any = any;

const OLLAMA_ORIGIN = 'http://127.0.0.1:11434';

function assertLocalOllamaUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`[proba] Nieprawidłowy URL sieciowy: ${url}`);
  }
  if (parsed.origin !== OLLAMA_ORIGIN) {
    throw new Error(`[proba] Zablokowane wyjście poza ${OLLAMA_ORIGIN}: ${url}`);
  }
}

function collectMarkdownFiles(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      if (rel.startsWith('.obsidian') || rel.includes('/sessions/') || rel.includes('node_modules')) continue;
      if (entry.isDirectory()) walk(abs);
      else if (/\.md$/.test(entry.name)) out[rel] = fs.readFileSync(abs, 'utf8');
    }
  };
  walk(root);
  return out;
}

function printUsage(): void {
  console.log([
    'Użycie: npm run proba -- [opcje]',
    '',
    'Opcje:',
    '  --model <nazwa>      Model w Ollamie (domyślnie: qwen3-vl:8b-instruct)',
    '  --ctx <liczba>       Rozmiar okna kontekstu num_ctx (domyślnie: 16384)',
    '  --seeds <lista>      Ziarna rozdzielone przecinkami (domyślnie: 1,2,3)',
    '  --tasks <lista>      Wybrane ID zadań, np. T01,T02,T03 (alias: --only)',
    '  --lang <pl|en>       Język interfejsu wtyczki (domyślnie: pl)',
    '  --out <plik.jsonl>   Plik wynikowy JSONL (istniejące (seed,id) są pomijane)',
    '  --eval <plik.jsonl>  Tylko ocena istniejącego pliku wynikowego (bez Ollamy)',
    '  --timeout-ms <ms>    Limit czasu na jedno zadanie (domyślnie: 240000)',
    '  --help               Pokaż tę pomoc',
  ].join('\n'));
}

async function main(): Promise<void> {
  const flags = parseProbaArgs(process.argv.slice(2));
  if (flags.help) {
    printUsage();
    return;
  }

  if (flags.evalOnly) {
    const evalPath = path.resolve(flags.evalOnly);
    const { records } = readJsonlRecords(evalPath);
    if (records.length === 0) {
      throw new Error(`[proba] Brak poprawnych rekordów w pliku: ${evalPath}`);
    }
    console.log(formatReport(evaluateRecords(records)));
    return;
  }

  const zadaniaPath = path.join(harnessRoot(), 'proba', 'zadania.json');
  const allTasks = JSON.parse(fs.readFileSync(zadaniaPath, 'utf8')) as ProbaTask[];
  const selectedTasks = selectProbaTasks(allTasks, flags.tasks);
  const outPath = path.resolve(flags.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const existing = readJsonlRecords(outPath);
  const doneKeys = collectDoneKeys(existing.records);
  const totalPlanned = flags.seeds.length * selectedTasks.length;
  const todoCount = flags.seeds.reduce(
    (acc, seed) => acc + selectedTasks.filter((z) => !doneKeys.has(taskRunKey(seed, z.id))).length,
    0,
  );
  const skippedCount = totalPlanned - todoCount;

  console.log(
    `[proba] model=${flags.model} ctx=${flags.ctx} lang=${flags.lang} seeds=${flags.seeds.join(',')} ` +
      `zadania=${selectedTasks.length} do_zrobienia=${todoCount} pominiete=${skippedCount} out=${outPath}`,
  );

  const fixtureTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkm-proba-fixture-'));
  const G = globalThis as Any;
  const http = {
    async send(spec: Any) {
      assertLocalOllamaUrl(spec.url);
      const r = await fetch(spec.url, { method: spec.method, headers: spec.headers, body: spec.body });
      const text = await r.text();
      return { status: r.status, headers: {}, text, json: () => JSON.parse(text) };
    },
  };

  let n = 0;
  try {
    writeVaultFixture(fixtureTempDir, flags.lang);

    for (const seed of flags.seeds) {
      for (const z of selectedTasks) {
        if (doneKeys.has(taskRunKey(seed, z.id))) continue;
        n++;
        clearModelCache();
        G.__notices = [];

        const { plugin, tempRoot, app } = (await bootPlugin({
          offline: true,
          fixtureDir: fixtureTempDir,
          tag: `proba-${flags.lang}-${seed}-${z.id}`,
        })) as Any;

        try {
          setLocale(flags.lang);
          const am = plugin.agentManager;
          await am.createAgent({ name: 'Atlas', personality: '' });
          am.switchAgent('Atlas');
          const mem = am.getAgentMemory('Atlas');
          await mem.writeBrainNote({
            type: 'user',
            name: 'dieta',
            description: 'co user je i czego unika',
            content: 'Nie je orzechów. Lubi kuchnię polską.',
          });
          await mem.writeBrainNote({
            type: 'project_context',
            name: 'remont kuchni',
            description: 'ustalenia o remoncie kuchni',
            content:
              'Ustalone 12 grudnia 2026: zostaje dębowy blat, montaż 14 lutego 2027, hydraulik pan Marek przychodzi 10 lutego.',
          });
          await mem.rebuildBrainIndex?.();

          const chat = plugin.env.settings.pkmAssistant.chat;
          chat.platform = 'ollama';
          chat.models = { ollama: flags.model };
          chat.hosts = { ollama: OLLAMA_ORIGIN };
          chat.apiKeys = {};

          const realTransport = new FetchStreamTransport() as Any;
          const requestBodies: Any[] = [];
          plugin.env.config.chat.transport = {
            open(spec: Any, sink: Any, signal: Any) {
              assertLocalOllamaUrl(spec.url);
              const body = JSON.parse(spec.body);
              body.options = { ...body.options, num_ctx: flags.ctx, seed };
              body.think = false;
              body.keep_alive = '5m';
              requestBodies.push(body);
              return realTransport.open({ ...spec, body: JSON.stringify(body) }, sink, signal);
            },
          };
          plugin.env.config.chat.http = http;

          const origin = await sessionOrigin(plugin, 'Atlas');
          const f = chatFixture(plugin, { ...origin, tabKey: `proba-${n}` }) as Any;
          f.view.app = app;
          f.view.currentAutonomy = z.zgoda === 'deny' ? 'edge' : 'yolo';

          const zgody: Any[] = [];
          plugin.approvalManager?.setApprovalHandler?.((r: Any) => {
            zgody.push(r?.type ?? r?.tool ?? 'zgoda');
            return z.zgoda === 'deny' ? { result: 'deny', reason: '' } : { result: 'approve', reason: '' };
          });

          Object.defineProperty(plugin, '_askUserPromise', {
            configurable: true,
            get: () =>
              new Promise((r) => setTimeout(() => r(flags.lang === 'pl' ? 'Zdecyduj, jak uważasz.' : 'You decide.'), 20)),
            set() {
              /* noop */
            },
          });

          const usageList: Array<[number | null, number | null]> = [];
          f.view._chatOnUsage = (_t: Any, u: Any) => {
            usageList.push([u?.prompt_tokens ?? null, u?.completion_tokens ?? null]);
          };

          const t0 = Date.now();
          let limitCzasu = false;
          await Promise.race([
            f.view.send_message({ injectedText: z.tekst, meta: { origin: 'human' } }),
            new Promise((r) =>
              setTimeout(() => {
                limitCzasu = true;
                r(0);
              }, flags.timeoutMs),
            ),
          ]);

          const msgs = f.window.messages;
          const wywolania = msgs.flatMap((m: Any) =>
            (m.tool_calls ?? []).map((c: Any) => {
              let args = c.function?.arguments;
              try {
                args = JSON.parse(args);
              } catch {
                /* zostaje surowy tekst */
              }
              return { name: c.function?.name, args };
            }),
          );
          const wyniki = msgs.filter((m: Any) => m.role === 'tool').map((m: Any) => String(m.content).slice(0, 700));
          const odpowiedz = String(msgs.filter((m: Any) => m.role === 'assistant').at(-1)?.content ?? '');
          const rek = {
            id: z.id,
            seed,
            lang: flags.lang,
            model: flags.model,
            ctx: flags.ctx,
            zadan: requestBodies.length,
            wywolania,
            wyniki,
            odpowiedz,
            teksty: msgs.filter((m: Any) => m.role === 'assistant').map((m: Any) => m.content),
            bledy: f.errors.map((e: Any) => e?.message ?? String(e)),
            powiadomienia: G.__notices,
            zgody,
            limitCzasu,
            ms: Date.now() - t0,
            tokeny: usageList,
            pliki: collectMarkdownFiles(tempRoot),
          };

          fs.appendFileSync(outPath, JSON.stringify(rek) + '\n', 'utf8');
          doneKeys.add(taskRunKey(seed, z.id));

          const firstDumpPath = outPath.replace(/\.jsonl$/, '.pierwsze.json');
          if (requestBodies[0] && firstDumpPath !== outPath && !fs.existsSync(firstDumpPath)) {
            fs.writeFileSync(firstDumpPath, JSON.stringify(requestBodies[0], null, 1), 'utf8');
          }

          console.log(
            z.id,
            `s${seed}`,
            'zadan',
            requestBodies.length,
            `${Math.round((Date.now() - t0) / 1000)}s`,
            wywolania.map((c: Any) => c.name).join('>') || '-',
            '|',
            odpowiedz.replace(/\s+/g, ' ').slice(0, 90),
            rek.bledy.length ? 'BLAD ' + rek.bledy[0] : '',
          );
        } finally {
          await cleanupPlugin(plugin, tempRoot, { quiet: true });
        }
      }
    }
  } finally {
    fs.rmSync(fixtureTempDir, { recursive: true, force: true });
  }

  const finalData = readJsonlRecords(outPath);
  if (finalData.records.length > 0) {
    console.log('');
    console.log(formatReport(evaluateRecords(finalData.records)));
  }
}

main()
  .then(() => new Promise((r) => setTimeout(r, 200)))
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    const msg = err instanceof Error ? err.stack ?? err.message : String(err);
    process.stderr.write(`[proba] BLAD: ${msg}\n`);
    process.exit(1);
  });
