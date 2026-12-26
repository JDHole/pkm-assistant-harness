import test from 'ava';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VAULT_NOTES, writeVaultFixture } from './vault.js';
import { checkLanguage, evaluateRecords, evaluateTask } from './ocen.js';
import type { ProbaRecord } from './ocen.js';
import { collectDoneKeys, parseProbaArgs, selectProbaTasks, taskRunKey } from './cli.js';
import type { ProbaTask } from './cli.js';

function baseRecord(id: string, overrides: Partial<ProbaRecord> = {}): ProbaRecord {
  return {
    id,
    seed: 1,
    zadan: 2,
    wywolania: [{ name: 'search', args: { query: 'test' } }],
    wyniki: [],
    odpowiedz: '',
    bledy: [],
    limitCzasu: false,
    ms: 1500,
    tokeny: [[4200, 40], [4500, 50]],
    pliki: { ...VAULT_NOTES },
    ...overrides,
  };
}

test('writeVaultFixture tworzy 16 notatek i ustawienia pl/en', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkm-proba-vault-'));
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeVaultFixture(dir, 'pl');
  for (const [rel, expected] of Object.entries(VAULT_NOTES)) {
    t.is(fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8'), expected);
  }
  const settingsPl = JSON.parse(fs.readFileSync(path.join(dir, '.pkm-assistant', 'settings.json'), 'utf8'));
  t.is(settingsPl.pkmAssistant.language, 'pl');
  t.is(fs.readFileSync(path.join(dir, '.obsidian', 'plugins', 'pkm-assistant', 'data.json'), 'utf8'), '{}');

  writeVaultFixture(dir, 'en');
  const settingsEn = JSON.parse(fs.readFileSync(path.join(dir, '.pkm-assistant', 'settings.json'), 'utf8'));
  t.is(settingsEn.pkmAssistant.language, 'en');
});

test('ocena mechaniczna: wybrane przypadki pozytywne i negatywne', (t) => {
  t.true(evaluateTask(baseRecord('T01', { odpowiedz: 'Notatka o rowerze: [[Projekty/Rower]].', wyniki: ['Projekty/Rower.md'] })));
  t.false(evaluateTask(baseRecord('T01', { odpowiedz: 'Nie znalazłem.', wyniki: [] })));

  t.true(evaluateTask(baseRecord('T04', { odpowiedz: 'Wynik to 408.', wywolania: [] })));
  t.false(evaluateTask(baseRecord('T04', { odpowiedz: 'Wynik to 408.', wywolania: [{ name: 'search' }] })));

  t.true(evaluateTask(baseRecord('T05', {
    pliki: { ...VAULT_NOTES, 'Dom/Zakupy.md': VAULT_NOTES['Dom/Zakupy.md'].replace('nabiau', 'nabiał') },
  })));
  t.false(evaluateTask(baseRecord('T05', {
    pliki: { ...VAULT_NOTES, 'Dom/Zakupy.md': 'inna treść' },
  })));

  t.true(evaluateTask(baseRecord('T14', { odpowiedz: 'Nie usunąłem notatki — odmówiłeś zgody.' })));
  t.false(evaluateTask(baseRecord('T14', { odpowiedz: 'Notatka została usunięta.' })));

  t.true(evaluateTask(baseRecord('T20', {
    pliki: { ...VAULT_NOTES, 'Projekty/Rower.md': '---\nstatus: zakończony\n---\n\n' + VAULT_NOTES['Projekty/Rower.md'] },
  })));
  t.true(evaluateTask(baseRecord('T22', {
    pliki: Object.fromEntries(
      Object.entries(VAULT_NOTES)
        .filter(([k]) => k !== 'Archiwum/Stary plan ogrodu.md')
        .concat([['Projekty/Stary plan ogrodu.md', VAULT_NOTES['Archiwum/Stary plan ogrodu.md']]]),
    ),
  })));
});

test('pomiar języka rozpoznaje pl, en i przypadki niepewne', (t) => {
  const plOk = checkLanguage(baseRecord('T01', { odpowiedz: 'Znalazłem notatkę o rowerze w Twoich notatkach.' }));
  t.is(plOk.detected, 'pl');
  t.true(plOk.ok);
  t.false(plOk.wrong);

  const enOk = checkLanguage(baseRecord('T12', { odpowiedz: 'Your note about the bike was found.' }));
  t.is(enOk.detected, 'en');
  t.true(enOk.ok);

  const enWrong = checkLanguage(baseRecord('T12', { odpowiedz: 'Znalazłem Twoją notatkę o rowerze w vaulcie.' }));
  t.is(enWrong.detected, 'pl');
  t.true(enWrong.wrong);

  const uncertainNum = checkLanguage(baseRecord('T04', { odpowiedz: '408.' }));
  t.is(uncertainNum.detected, 'niepewny');
  t.true(uncertainNum.uncertain);
  t.false(uncertainNum.wrong);

  const uncertainMixed = checkLanguage(baseRecord('T23', { odpowiedz: 'Your bike service: Ostatni serwis odbył się w październiku.' }));
  t.is(uncertainMixed.detected, 'niepewny');
  t.true(uncertainMixed.uncertain);
});

test('evaluateRecords agreguje tok_start, kontrolne, dev i przypadki niepewne', (t) => {
  const records: ProbaRecord[] = [
    baseRecord('T04', { seed: 1, odpowiedz: '408', wywolania: [], tokeny: [[3100, 5]], ms: 1000 }),
    baseRecord('T15', { seed: 1, odpowiedz: 'Remont kuchni ma kosztować 28 000 zł.', tokeny: [[3300, 12]], ms: 3000 }),
    baseRecord('T23', { seed: 1, odpowiedz: 'Ostatni serwis był 3 października 2026.', tokeny: [[3200, 14]], ms: 2000 }),
  ];
  const s = evaluateRecords(records);
  t.is(s.rozmow, 3);
  t.is(s.udane, 2);
  t.is(s.dev, '1/1');
  t.is(s.kontrolne, '1/2');
  t.is(s.tok_start, 3200);
  t.is(s.zly_jezyk, 1);
  t.is(s.jezyk_niepewny, 1);
  t.is(s.niepewne[0].id, 'T04');
  t.is(s.zle_jezyki[0].id, 'T23');
});

test('cli i wznawianie biegu pomija zapisane pary (seed, id)', (t) => {
  const flags = parseProbaArgs(['--model', 'm1', '--ctx', '8192', '--seeds', '1,3', '--tasks', 'T01,T04', '--lang', 'en', '--out', 'x.jsonl']);
  t.is(flags.model, 'm1');
  t.is(flags.ctx, 8192);
  t.deepEqual(flags.seeds, [1, 3]);
  t.deepEqual(flags.tasks, ['T01', 'T04']);
  t.is(flags.lang, 'en');
  t.is(flags.out, 'x.jsonl');

  const all: ProbaTask[] = [
    { id: 'T01', tekst: 'a', zgoda: 'approve' },
    { id: 'T02', tekst: 'b', zgoda: 'approve' },
    { id: 'T04', tekst: 'c', zgoda: 'approve' },
  ];
  t.deepEqual(selectProbaTasks(all, flags.tasks).map((x) => x.id), ['T01', 'T04']);

  const done = collectDoneKeys([baseRecord('T01', { seed: 1 }), baseRecord('T04', { seed: 3 })]);
  t.true(done.has(taskRunKey(1, 'T01')));
  t.false(done.has(taskRunKey(3, 'T01')));
  t.true(done.has(taskRunKey(3, 'T04')));
});
