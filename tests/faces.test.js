import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFace, cleanFace, faceKey, randomFace, botFace, seatColours, FACE_COLOURS, PARTS } from '../src/game/faces.js';

test('faces: a face travels as a string and back', () => {
  for (let i = 0; i < 200; i++) {
    const f = randomFace();
    assert.deepEqual(parseFace(faceKey(f)), f);
  }
  assert.equal(parseFace('9-9-9-9'), null);
  assert.equal(parseFace('1-2-3'), null);
  assert.equal(parseFace('<b>'), null);
  assert.equal(cleanFace(`${PARTS.c - 1}-0-0-0`), `${PARTS.c - 1}-0-0-0`);
  assert.equal(cleanFace(null), null);
});

test('faces: each bot always has the same face', () => {
  assert.deepEqual(botFace('Lady Luck'), botFace('Lady Luck'));
  assert.deepEqual(botFace('Someone new'), botFace('Someone new'));
  assert.ok(parseFace(faceKey(botFace('Someone new'))));
});

test('faces: no two seats share a colour, and the first to pick a colour keeps it', () => {
  const blue = { c: 1, e: 0, m: 0, h: 0 };
  const cols = seatColours([blue, blue, null, { c: 0, e: 1, m: 1, h: 1 }, blue, blue, blue, blue]);
  assert.equal(cols[0], FACE_COLOURS[1]);
  assert.equal(cols[3], FACE_COLOURS[0]);
  assert.equal(new Set(cols).size, 8);
});
