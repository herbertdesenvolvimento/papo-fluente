import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isGoodRepeat, similarity, practiceLine } from '../public/js/practice.js';

test('aceita a repetição certa mesmo com contrações e pontuação diferentes', () => {
  assert.ok(isGoodRepeat("I'm 20 years old", 'I am 20 years old.'));
  assert.ok(isGoodRepeat('she likes pizza', 'She likes pizza!'));
  assert.ok(isGoodRepeat('I didn’t go to the beach', 'I did not go to the beach'));
});

test('recusa a repetição que mantém o erro ou fala outra coisa', () => {
  assert.ok(!isGoodRepeat('I have 20 years', 'I am 20 years old'));
  assert.ok(!isGoodRepeat('hello', 'She likes pizza'));
  assert.equal(similarity('', 'x'), 0);
});

test('as duas tutoras têm falas para cada situação', () => {
  for (const p of ['gentil', 'desbocada']) {
    for (const k of ['ok', 'again', 'moveOn', 'ask']) assert.ok(practiceLine(p, k).length > 3);
  }
});
