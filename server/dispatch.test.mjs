import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acknowledge } from './dispatch.mjs';

const requested = { deviceId: 'unit-one', version: 'revision-one', stage: 'requested' };

test('acknowledgment rejects another device, another version and skipped stages', () => {
  assert.equal(acknowledge(requested, 'unit-two', 'revision-one', 'received', 1), requested);
  assert.equal(acknowledge(requested, 'unit-one', 'older', 'received', 1), requested);
  assert.equal(acknowledge(requested, 'unit-one', 'revision-one', 'playing', 1), requested);
});
test('only the playing stage records a first-frame timestamp', () => {
  let state = requested;
  for (const stage of ['received', 'downloading', 'ready', 'started']) {
    state = acknowledge(state, 'unit-one', 'revision-one', stage, 1);
    assert.equal(state.firstFrameAt, undefined);
  }
  state = acknowledge(state, 'unit-one', 'revision-one', 'playing', 2);
  assert.equal(state.firstFrameAt, 2);
});
