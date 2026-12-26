import { isDeepStrictEqual } from 'node:util';
import { lastToolResults, textTurn, toolCallTurn } from '../mock/fake-llm-server.js';
import { awaitBackgroundSubTasks } from '../lib/runTurn.js';
import { assert } from './_asserts.js';
import { isSubAgentRequest } from './_subAgent.js';
import type { FixturePayload, Scenario } from './_asserts.js';

const tasks = [
  { task: 'Pierwsze zadanie.', aspect: 'worker', reason: 'Pierwszy literalny powód.' },
  { task: 'Odrzucone zadanie.', aspect: 'nieistniejacy-aspekt-xyz', reason: 'Powód odmowy.' },
  { task: 'Trzecie zadanie.', aspect: 'explorer', reason: 'Trzeci literalny powód.' },
];
let receiptText = '';

export default ({
  file: '80_wybor_suba_rownolegle_odrzucone', name: 'wybór aspektu w paczce z odmową',
  opis: 'odrzucone środkowe zadanie nie przesuwa powodów wyboru pozostałych',
  agent: 'Tester', autonomy: 'yolo', liveSkip: 'wymaga sterowanej paczki delegacji',
  setup() { receiptText = ''; },
  offlineScript: (ctx: FixturePayload) => {
    if (isSubAgentRequest(ctx.request)) return textTurn('Wynik zadania.');
    const results = lastToolResults(ctx.request);
    if (!results.length) return toolCallTurn('delegate', { tasks, background: true });
    receiptText = results[0];
    return textTurn('Zlecono zadania.');
  },
  async asserts({ plugin }: FixturePayload) {
    assert(!!receiptText, 'Model nie otrzymał wyniku delegate.');
    const receipt = JSON.parse(receiptText);
    await awaitBackgroundSubTasks(plugin, { timeoutMs: 15000 });
    assert(receipt.started === true && receipt.tasks?.length === 2, `Pokwitowanie: ${JSON.stringify(receipt)}`);
    assert(receipt.rejected?.length === 1 && receipt.rejected[0].task === tasks[1].task && receipt.rejected[0].error?.includes(tasks[1].aspect), `Odmowa: ${JSON.stringify(receipt.rejected)}`);
    assert(receipt.queued === undefined, `Odrzucone zadanie nie powinno być w kolejce: ${JSON.stringify(receipt)}`);
    const expected = [tasks[0].reason, tasks[2].reason];
    const registered = plugin.subTaskRegistry.list();
    assert(registered.length === 2 && !registered.some((task: FixturePayload) => task.taskPreview === tasks[1].task), `Rejestr: ${JSON.stringify(registered)}`);
    for (let i = 0; i < 2; i++) {
      const item = receipt.tasks[i];
      assert(isDeepStrictEqual(item.selection, { kind: 'model', reason: expected[i] }), `Wybór ${i}: ${JSON.stringify(item)}`);
      const task = registered.find((entry: FixturePayload) => entry.id === item.task_id || entry.threadId === item.sub_id);
      assert(task?.taskPreview === tasks[i === 0 ? 0 : 2].task && task.result?.text === 'Wynik zadania.', `Wpis rejestru ${i}: ${JSON.stringify(task)}`);
      assert(isDeepStrictEqual(task.selection, { kind: 'model', reason: expected[i] }), `Wybór w rejestrze ${i}: ${JSON.stringify(task.selection)}`);
    }
    assert(receipt.tasks[0].task_id !== receipt.tasks[1].task_id, 'Zadania mają ten sam identyfikator.');
    assert(isDeepStrictEqual(receipt.rejected[0].selection, { kind: 'model', reason: tasks[1].reason }), `Wybór odmowy: ${JSON.stringify(receipt.rejected[0])}`);
  },
} satisfies Scenario);
