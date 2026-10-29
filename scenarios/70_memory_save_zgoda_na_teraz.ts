/** Offline: zgoda na rzeczywisty cel zapisu pamięci chwilowej i zapis w brain.md. */
import { toolCallTurn, textTurn } from '../mock/fake-llm-server.js';
import { assert, assertToolOk, readVaultFile } from './_asserts.js';
import type { Scenario } from './_asserts.js';

const TARGET = '.pkm-assistant/agents/tester/memory/brain.md';
const CONTENT = 'HARNESS-70: użytkownik przygotowuje zielony notes.';

export default ({
  file: '70_memory_save_zgoda_na_teraz',
  name: 'zgoda na pamięć chwilową',
  opis: 'memory_save ephemeral pyta o brain.md i zapisuje stan użytkownika',
  agent: 'Tester',
  autonomy: 'all',
  approve: 'auto',
  liveSkip: 'wymaga deterministycznego wywołania memory_save z konkretnymi argumentami',
  evidenceFiles: [TARGET],
  offlineScript: [
    toolCallTurn('memory_save', { ephemeral: true, section: 'user', content: CONTENT }),
    textTurn('Zapamiętano stan użytkownika.'),
  ],
  asserts({ result, approvals, vaultRoot }) {
    assertToolOk(result, 'memory_save', /"ephemeral"\s*:\s*true/);
    assert(approvals.some((a: { tool: string; path: string; agent: string; decision: string }) =>
      a.tool === 'memory.write' && a.path === TARGET && a.agent === 'Tester' && a.decision === 'approve'),
    `Brak zgody memory_save na dokładny cel ${TARGET}: ${JSON.stringify(approvals)}`);
    const brain = readVaultFile(vaultRoot, TARGET);
    assert(brain.includes(`## Na teraz: User\n- ${CONTENT}`), `Brak treści w sekcji użytkownika w ${TARGET}.`);
  },
} satisfies Scenario);
