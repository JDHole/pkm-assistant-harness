import test from 'ava';
import { contextBlockPrefix, withoutContextBlock } from './_contextBlock.js';

test('strips one leading context block PL or EN', t => {
  const en = '<context>\nNow: Tuesday, 2026-11-17 10:42\n</context>\n\n';
  const pl = '<kontekst>\nTeraz: poniedziałek, 2026-11-17 11:42\n</kontekst>\n\n';
  t.is(withoutContextBlock(en + 'P6-A'), 'P6-A');
  t.is(withoutContextBlock(pl + 'P6-A'), 'P6-A');
  t.is(withoutContextBlock(en + pl + 'P6-A'), pl + 'P6-A');
  t.true(contextBlockPrefix.test(en + 'P6-A'));
  t.false(contextBlockPrefix.test('P6-A'));
  for (const input of ['P6-A', 'x\n' + en + 'P6-A', '<context>\nNow: x\n</context>\nP6-A', '<context>\nNow: x\n</kontekst>\n\nP6-A']) {
    t.is(withoutContextBlock(input), input);
  }
});

test('strips a context block that carries nested vault content', t => {
  const block = '<context>\nNow: Tuesday, 2026-11-17 10:42\nOpen note: Notatki/x.md\n'
    + '<vault_content source="active_note">\n# X\n</vault_content>\n</context>\n\n';
  t.is(withoutContextBlock(block + 'Treść'), 'Treść');
});
