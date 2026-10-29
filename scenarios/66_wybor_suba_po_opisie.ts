/** Wybór członka ekipy według opisu: prompt, pokwitowanie i rejestr na żywym pluginie. */
import { textTurn, toolCallTurn, lastToolResults } from '../mock/fake-llm-server.js';
import { isDeepStrictEqual } from 'node:util';
import { assert } from './_asserts.js';
import type { FixturePayload, Scenario } from './_asserts.js';

const team = [
  ['tester-tabele', 'Porządkuje liczby i przygotowuje tabele.'],
  ['tester-teksty', 'Redaguje i poprawia teksty.'],
  ['tester-zrodla', 'Wyszukuje i porównuje źródła.'],
];
const reason = 'Porządkuje liczby i przygotowuje tabele.';
const state = { prompt: '', receipt: '' };

export default ({
  file: '66_wybor_suba_po_opisie', name: 'wybór suba według opisu',
  opis: 'Zleć uporządkowanie danych w tabeli.', agent: 'Tester', autonomy: 'yolo',
  liveSkip: 'wymaga deterministycznego wyboru i uzasadnienia przez model',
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
  setup() { state.prompt = ''; state.receipt = ''; },
  offlineScript({ request }: FixturePayload) {
    const system = request?.messages?.find((m: FixturePayload) => m.role === 'system')?.content || '';
    if (String(system).includes('Jesteś sub-agentem ')) return textTurn('Tabela jest gotowa.');
    const results = lastToolResults(request);
    if (!results.length) {
      state.prompt = String(system);
      return toolCallTurn('delegate', { task: 'Uporządkuj dane w tabeli.', aspect: 'tester-tabele', reason });
    }
    state.receipt = results.join('\n');
    return textTurn('Delegacja została przekazana.');
  },
  async asserts({ plugin }: FixturePayload) {
    const teamLine = '- Twoje sub-agenty: tester-tabele (Porządkuje liczby i przygotowuje tabele.), tester-teksty (Redaguje i poprawia teksty.), tester-zrodla (Wyszukuje i porównuje źródła.)';
    assert(state.prompt.split(/\r?\n/).includes(teamLine), `Brak pełnej listy subów z opisami w prompcie: ${state.prompt}`);
    const rule = 'Porównaj zadanie z opisami swoich subów z listy ekipy. Jeśli któryś pasuje, podaj jego dokładną nazwę w aspect i jedno zdanie powodu w reason. Jeśli żaden nie pasuje, pomiń aspect. Nie wymyślaj nazw spoza listy. Wybór wskazany przez użytkownika ma pierwszeństwo.';
    assert(state.prompt.includes(rule), `Brak reguły doboru ekipy w prompcie: ${state.prompt}`);
    let receipt: FixturePayload;
    try { receipt = JSON.parse(state.receipt); } catch { throw new Error(`Nieczytelna zwrotka delegate: ${state.receipt}`); }
    assert(receipt.started && receipt.task_id && receipt.name === 'tester-tabele', `Zła zwrotka: ${state.receipt}`);
    assert(isDeepStrictEqual(receipt.selection, { kind: 'model', reason }), `Zły wybór w zwrotce: ${state.receipt}`);
    const task = plugin.subTaskRegistry.getTask(receipt.task_id);
    assert(task?.name === 'tester-tabele', `Zły worker w rejestrze: ${JSON.stringify(task)}`);
    assert(isDeepStrictEqual(task?.selection, { kind: 'model', reason }), `Zły wybór w rejestrze: ${JSON.stringify(task?.selection)}`);
  },
} satisfies Scenario);
