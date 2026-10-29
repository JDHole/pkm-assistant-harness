/** Brak aspect uruchamia domyślnego workera i zachowuje selection=default. */
import { textTurn, toolCallTurn, lastToolResults } from '../mock/fake-llm-server.js';
import { isDeepStrictEqual } from 'node:util';
import { assert } from './_asserts.js';
import type { FixturePayload, Scenario } from './_asserts.js';

const team = [
  ['tester-tabele', 'Porządkuje liczby i przygotowuje tabele.'],
  ['tester-teksty', 'Redaguje i poprawia teksty.'],
  ['tester-zrodla', 'Wyszukuje i porównuje źródła.'],
];
const state = { receipt: '' };

export default ({
  file: '67_wybor_suba_brak_dopasowania', name: 'domyślny wybór suba',
  opis: 'Zleć ogólne zadanie bez wyboru członka ekipy.', agent: 'Tester', autonomy: 'yolo',
  liveSkip: 'wymaga deterministycznej delegacji bez aspect',
  fixtures: [
    { path: '.pkm-assistant/agents/tester.yaml', content: [
      'name: Tester', 'description: Agent testowy', 'personality: Testuj.',
      'access_policy_version: 2', 'admin_access: false', 'default_permissions:',
      '  memory: true', '  guidance_mode: true', 'disabled_tools: []', 'default_autonomy: yolo',
      'sub_agents:', ...team.map(([name]) => `  - ${name}`),
      'mcp_servers:', '  - vault', '  - memory', '  - core', '',
    ].join('\n') },
    ...team.map(([name, description]) => ({ path: `.pkm-assistant/sub-agents/${name}/SUB_AGENT.yaml`,
      content: [`name: ${name}`, `description: ${description}`, 'role: researcher', 'tools:', '  - read', 'max_iterations: 3', 'min_iterations: 1', ''].join('\n') })),
  ],
  setup({ plugin }: FixturePayload) { state.receipt = ''; plugin.env.settingsStore.raw.pkmAssistant.globalSubTemplate = null; },
  offlineScript({ request }: FixturePayload) {
    const system = request?.messages?.find((m: FixturePayload) => m.role === 'system')?.content || '';
    if (String(system).includes('Jesteś sub-agentem ')) return textTurn('Zadanie wykonane.');
    const results = lastToolResults(request);
    if (!results.length) return toolCallTurn('delegate', { task: 'Wykonaj ogólne zadanie.' });
    state.receipt = results.join('\n');
    return textTurn('Delegacja została przekazana.');
  },
  async asserts({ plugin }: FixturePayload) {
    let receipt: FixturePayload;
    try { receipt = JSON.parse(state.receipt); } catch { throw new Error(`Nieczytelna zwrotka delegate: ${state.receipt}`); }
    assert(receipt.started && receipt.task_id && receipt.name === 'pkm-sub', `Nie uruchomiono domyślnego workera: ${state.receipt}`);
    assert(isDeepStrictEqual(receipt.selection, { kind: 'default' }), `Zły wybór w zwrotce: ${state.receipt}`);
    const task = plugin.subTaskRegistry.getTask(receipt.task_id);
    assert(task?.name === 'pkm-sub', `Zły worker w rejestrze: ${JSON.stringify(task)}`);
    assert(isDeepStrictEqual(task?.selection, { kind: 'default' }), `Zły wybór w rejestrze: ${JSON.stringify(task?.selection)}`);
  },
} satisfies Scenario);
