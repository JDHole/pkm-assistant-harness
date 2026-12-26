import { isDeepStrictEqual } from 'node:util';
import { lastToolResults, textTurn, toolCallTurn } from '../mock/fake-llm-server.js';
import { awaitBackgroundSubTasks } from '../lib/runTurn.js';
import { assert } from './_asserts.js';
import { isSubAgentRequest } from './_subAgent.js';
import type { FixturePayload, Scenario } from './_asserts.js';

let receiptText = '';

export default ({
  file: '81_wybor_suba_jawny_chip', name: 'jawny wybór użytkownika',
  opis: 'aspect_explicit ma pierwszeństwo nad reason',
  agent: 'Tester', autonomy: 'yolo', liveSkip: 'wymaga jawnych argumentów delegacji',
  setup() { receiptText = ''; },
  offlineScript: (ctx: FixturePayload) => {
    if (isSubAgentRequest(ctx.request)) return textTurn('Wynik zadania.');
    const results = lastToolResults(ctx.request);
    if (!results.length) return toolCallTurn('delegate', { task: 'Jawne zadanie.', aspect: 'worker', aspect_explicit: true, reason: 'Ten powód nie jest wyborem modelu.', background: true });
    receiptText = results[0];
    return textTurn('Zlecono zadanie.');
  },
  async asserts({ plugin }: FixturePayload) {
    assert(!!receiptText, 'Model nie otrzymał wyniku delegate.');
    const receipt = JSON.parse(receiptText);
    await awaitBackgroundSubTasks(plugin, { timeoutMs: 15000 });
    assert(receipt.started === true && receipt.task_id, `Pokwitowanie: ${JSON.stringify(receipt)}`);
    assert(isDeepStrictEqual(receipt.selection, { kind: 'user' }), `Wybór: ${JSON.stringify(receipt.selection)}`);
    const task = plugin.subTaskRegistry.getTask(receipt.task_id);
    assert(isDeepStrictEqual(task?.selection, { kind: 'user' }), `Wybór w rejestrze: ${JSON.stringify(task)}`);
    assert(task?.taskPreview === 'Jawne zadanie.' && task.result?.text === 'Wynik zadania.', `Zadanie w rejestrze: ${JSON.stringify(task)}`);
  },
} satisfies Scenario);
