import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMistakes } from '../public/js/demo.js';

const fix = (text) => findMistakes(text).corrected;

test('corrige erros comuns de falantes de português', () => {
  assert.equal(fix('I have 20 years'), 'I am 20 years old');
  assert.equal(fix('she like pizza'), 'she likes pizza');
  assert.equal(fix('he don\'t know'), 'he doesn\'t know');
  assert.equal(fix('I didn\'t went there'), 'I didn\'t go there');
  assert.equal(fix('i am happy'), 'I am happy');
  assert.equal(fix('I assisted a movie'), 'I watched a movie');
  assert.equal(fix('It depends of the weather'), 'It depends on the weather');
});

test('não acusa erro em frases corretas', () => {
  assert.equal(findMistakes('Did she go to the party?').corrections.length, 0);
  assert.equal(findMistakes('I am 20 years old and I like travel.').corrections.length, 0);
});
