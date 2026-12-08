'use strict';
// Plain Node test script: node tests/js/tiles-model.test.js
const assert = require('assert');
const M = require('../../js/tiles-model.js');

let count = 0;
function test(name, fn) {
  try {
    fn();
  }
  catch (e) {
    console.error('FAIL: ' + name);
    throw e;
  }
  count++;
}
const s = (m) => M.serialize(m);

test('parse/serialize round trip', () => {
  for (const str of ['c01', 'c01 c02 | c03 c04', 'c01 c01 c02 | c03 c04 c02']) {
    assert.strictEqual(s(M.parse(str)), str);
  }
});

test('parse rejects invalid strings with the default', () => {
  const invalid = [
    '', 'c01 c02 | c03', 'c01 c25', 'c00 c01', 'x01 c02', 'c1 c2',
    'c01 c02 | c02 c01', 'c01 c02 c01', 'c01 c01 c02 | c03 c04 c01',
    'c01 c02 c03 c04 c05 c06 c07 c08 c09 c10 c11 c12 c13',
  ];
  for (const str of invalid) {
    assert.strictEqual(s(M.parse(str)), M.DEFAULT, str);
  }
  assert.strictEqual(s(M.parse(undefined)), M.DEFAULT);
});

test('isValid', () => {
  assert.ok(M.isValid(M.parse('c01 c02')));
  assert.ok(!M.isValid({ rows: [] }));
  assert.ok(!M.isValid({ rows: [['c01', 'c02'], ['c01']] }));
});

test('tiles returns sorted inclusive bounds', () => {
  const t = M.tiles(M.parse('c01 c01 c02 | c03 c04 c02'));
  assert.deepStrictEqual(t, [
    { name: 'c01', r0: 0, c0: 0, r1: 0, c1: 1 },
    { name: 'c02', r0: 0, c0: 2, r1: 1, c1: 2 },
    { name: 'c03', r0: 1, c0: 0, r1: 1, c1: 0 },
    { name: 'c04', r0: 1, c0: 1, r1: 1, c1: 1 },
  ]);
});

test('freeNames', () => {
  const free = M.freeNames(M.parse('c01 c03'));
  assert.strictEqual(free[0], 'c02');
  assert.strictEqual(free[1], 'c04');
  assert.strictEqual(free.length, 22);
});

test('expandRect grows over partially covered tiles', () => {
  const m = M.parse('c01 c01 c02 | c03 c04 c02');
  // Cell (0,1) belongs to c01 (cols 0-1) and touches c02 via col 2.
  assert.deepStrictEqual(M.expandRect(m, { r0: 0, c0: 1, r1: 0, c1: 2 }), { r0: 0, c0: 0, r1: 1, c1: 2 });
  assert.deepStrictEqual(M.expandRect(m, { r0: 1, c0: 0, r1: 1, c1: 1 }), { r0: 1, c0: 0, r1: 1, c1: 1 });
  assert.deepStrictEqual(M.expandRect(m, { r0: 1, c0: 1, r1: 1, c1: 1 }), { r0: 1, c0: 1, r1: 1, c1: 1 });
});

test('merge uses the lowest name and frees the others', () => {
  const m = M.parse('c01 c02 | c03 c04');
  const merged = M.merge(m, { r0: 0, c0: 0, r1: 0, c1: 1 });
  assert.strictEqual(s(merged), 'c01 c01 | c03 c04');
  assert.strictEqual(s(m), 'c01 c02 | c03 c04');
  assert.strictEqual(s(M.merge(m, { r0: 0, c0: 1, r1: 1, c1: 1 })), 'c01 c02 | c03 c02');
  // Partial overlap of c01 and c02 grows to both whole tiles.
  const bento = M.parse('c01 c01 c02 | c03 c04 c02');
  // c02 spans both rows, so the merge covers the whole grid.
  assert.strictEqual(s(M.merge(bento, { r0: 0, c0: 1, r1: 0, c1: 2 })), 'c01 c01 c01 | c01 c01 c01');
});

test('split keeps top-left and assigns lowest free names', () => {
  const m = M.parse('c01 c01 | c05 c06');
  assert.ok(M.canSplit(m, 'c01'));
  assert.strictEqual(s(M.split(m, 'c01')), 'c01 c02 | c05 c06');
  const tall = M.parse('c01 c02 | c01 c02');
  assert.strictEqual(s(M.split(tall, 'c02')), 'c01 c02 | c01 c03');
  assert.ok(!M.canSplit(m, 'c05'));
  assert.strictEqual(M.split(m, 'c05'), null);
});

test('split returns null without enough free names', () => {
  // A 2x3 tile needs 5 free names; only one (c24) is free here.
  const m = M.parse('c01 c01 c01 c02 c03 c04 c05 c06 c07 c08 c09 c10 | c01 c01 c01 c11 c12 c13 c14 c15 c16 c17 c18 c19 | c20 c20 c21 c21 c22 c22 c23 c23 c23 c23 c23 c23');
  assert.deepStrictEqual(M.freeNames(m), ['c24']);
  assert.ok(!M.canSplit(m, 'c01'));
  assert.strictEqual(M.split(m, 'c01'), null);
});

test('addRow / addColumn', () => {
  const m = M.parse('c01 c02');
  assert.strictEqual(s(M.addRow(m)), 'c01 c02 | c03 c04');
  assert.strictEqual(s(M.addColumn(m)), 'c01 c02 c03');
  assert.strictEqual(s(M.addColumn(M.parse('c01 c02 | c03 c04'))), 'c01 c02 c05 | c03 c04 c06');
  assert.strictEqual(s(m), 'c01 c02');
});

test('addRow / addColumn limits', () => {
  const twelve = M.parse('c01 c02 c03 c04 c05 c06 c07 c08 c09 c10 c11 c12');
  assert.strictEqual(M.addColumn(twelve), null);
  assert.strictEqual(s(M.addRow(twelve)).split(' | ').length, 2);
  const full = M.parse('c01 c02 c03 c04 c05 c06 c07 c08 c09 c10 c11 c12 | c13 c14 c15 c16 c17 c18 c19 c20 c21 c22 c23 c24');
  assert.strictEqual(M.addRow(full), null);
  assert.strictEqual(M.addColumn(M.parse('c01 c02 c03 c04 | c05 c06 c07 c08 | c09 c10 c11 c12 | c13 c14 c15 c16 | c17 c18 c19 c20 | c21 c22 c23 c24')), null);
});

test('removeRow / removeColumn shrink spanning tiles', () => {
  const m = M.parse('c01 c02 | c01 c03');
  assert.strictEqual(s(M.removeRow(m, 1)), 'c01 c02');
  assert.strictEqual(s(M.removeRow(m, 0)), 'c01 c03');
  const wide = M.parse('c01 c01 c02 | c03 c04 c05');
  assert.strictEqual(s(M.removeColumn(wide, 0)), 'c01 c02 | c04 c05');
  assert.strictEqual(s(M.removeColumn(wide, 1)), 'c01 c02 | c03 c05');
  assert.strictEqual(M.removeRow(M.parse('c01 c02'), 0), null);
  assert.strictEqual(M.removeColumn(M.parse('c01 | c02'), 0), null);
  assert.ok(M.isValid(M.removeColumn(wide, 2)));
});

test('every preset is valid and round trips', () => {
  assert.strictEqual(M.PRESETS.length, 10);
  for (const p of M.PRESETS) {
    assert.ok(p.id && p.label);
    assert.strictEqual(s(M.parse(p.areas)), p.areas, p.id);
  }
});

console.log('ok ' + count + ' tests');
