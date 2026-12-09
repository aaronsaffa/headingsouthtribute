import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swipeStep } from '../public/assets/gallery-viewer.js';

test('horizontal swipes advance left and go back right, including a small vertical drift', () => {
  assert.equal(swipeStep(-120, 0), 1);
  assert.equal(swipeStep(120, 0), -1);
  assert.equal(swipeStep(-80, 24), 1);
  assert.equal(swipeStep(80, -24), -1);
});

test('taps, jitter and predominantly vertical gestures leave the current photo unchanged', () => {
  for (const [dx, dy] of [[0, 0], [20, 2], [-20, -2], [44, 0], [60, 120], [-60, -120], [60, 60]]) assert.equal(swipeStep(dx, dy), 0);
});
