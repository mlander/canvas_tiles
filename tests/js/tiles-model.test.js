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
const p = (str) => M.parse(str);

/**
 * Checks that every old tile number appears exactly once across all from,
 * absorb and removed entries, and that the plan matches the new model.
 */
function assertAccounted(oldModel, change) {
  const seen = [];
  for (const t of change.plan.tiles) {
    if (t.from !== null) {
      seen.push(t.from);
    }
    seen.push(...t.absorb);
    assert.deepStrictEqual(t.absorb, t.absorb.slice().sort((a, b) => a - b));
  }
  seen.push(...change.plan.removed);
  const expected = M.tiles(oldModel).map((t) => t.n);
  assert.deepStrictEqual(seen.slice().sort((a, b) => a - b), expected);
  assert.strictEqual(change.plan.tiles.length, M.count(change.model));
  assert.strictEqual(s(M.canonical(change.model)), s(change.model));
}

test('parse/serialize round trip', () => {
  for (const str of ['t1', 't1 t2 | t3 t4', 't1 t1 t2 | t3 t4 t2', 't1 . | . t2']) {
    assert.strictEqual(s(p(str)), str);
  }
  assert.deepStrictEqual(p('t1 . | t2 t2').rows, [[1, 0], [2, 2]]);
});

test('parse rejects ragged rows', () => {
  assert.strictEqual(p('t1 t2 | t3'), null);
  assert.strictEqual(p('t1 | t2 t3'), null);
});

test('parse rejects non-rectangular tiles', () => {
  for (const str of ['t1 t2 | t2 t1', 't1 t2 t1', 't1 t1 t2 | t3 t4 t1', 't1 . t1']) {
    assert.strictEqual(p(str), null, str);
  }
});

test('parse rejects bad tokens and empty input', () => {
  const invalid = ['', '   ', 't0', 't01', 'T1', 'c01', 't', 't1x', 'x', 't1 t-2', 't1 .. t2', '| t1', 't1 |'];
  for (const str of invalid) {
    assert.strictEqual(p(str), null, str);
  }
  assert.strictEqual(p(undefined), null);
  assert.strictEqual(p(5), null);
});

test('parse rejects a layout without tiles', () => {
  assert.strictEqual(p('.'), null);
  assert.strictEqual(p('. . | . .'), null);
});

test('parse limits columns to MAX_COLUMNS', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => 't' + (i + 1)).join(' ');
  assert.strictEqual(M.MAX_COLUMNS, 12);
  assert.strictEqual(s(p(twelve)), twelve);
  assert.strictEqual(p(twelve + ' t13'), null);
});

test('parse accepts non-contiguous numbers and empty cells', () => {
  assert.deepStrictEqual(p('t3 t3 | t7 .').rows, [[3, 3], [7, 0]]);
  assert.ok(M.isValid('t5 t2 | . t9'));
  assert.ok(!M.isValid('t1 t2 | t3'));
});

test('tiles returns sorted inclusive bounds', () => {
  assert.deepStrictEqual(M.tiles(p('t1 t1 t2 | t3 t4 t2')), [
    { n: 1, r0: 0, c0: 0, r1: 0, c1: 1 },
    { n: 2, r0: 0, c0: 2, r1: 1, c1: 2 },
    { n: 3, r0: 1, c0: 0, r1: 1, c1: 0 },
    { n: 4, r0: 1, c0: 1, r1: 1, c1: 1 },
  ]);
  assert.deepStrictEqual(M.tiles(p('t9 . | t2 t2')).map((t) => t.n), [2, 9]);
  assert.strictEqual(M.count(p('t9 . | t2 t2')), 2);
});

test('canonical renumbers in reading order', () => {
  assert.strictEqual(s(M.canonical(p('t3 t3 | t1 t5'))), 't1 t1 | t2 t3');
  assert.strictEqual(s(M.canonical(p('t9 . t4 | t9 . t2'))), 't1 . t2 | t1 . t3');
  const m = p('t2 t1');
  assert.strictEqual(s(M.canonical(m)), 't1 t2');
  assert.strictEqual(s(m), 't2 t1');
});

test('expandRect grows over partially covered tiles', () => {
  const m = p('t1 t1 t2 | t3 t4 t2');
  assert.deepStrictEqual(M.expandRect(m, { r0: 0, c0: 1, r1: 0, c1: 2 }), { r0: 0, c0: 0, r1: 1, c1: 2 });
  assert.deepStrictEqual(M.expandRect(m, { r0: 1, c0: 0, r1: 1, c1: 1 }), { r0: 1, c0: 0, r1: 1, c1: 1 });
  assert.deepStrictEqual(M.expandRect(m, { r0: 1, c0: 1, r1: 1, c1: 1 }), { r0: 1, c0: 1, r1: 1, c1: 1 });
});

test('merge builds a plan and a canonical model', () => {
  const m = p('t1 t2 | t3 t4');
  const change = M.merge(m, { r0: 0, c0: 0, r1: 0, c1: 1 });
  assert.strictEqual(s(change.model), 't1 t1 | t2 t3');
  assert.deepStrictEqual(change.plan, {
    tiles: [{ from: 1, absorb: [2] }, { from: 3, absorb: [] }, { from: 4, absorb: [] }],
    removed: [],
  });
  assertAccounted(m, change);
  assert.strictEqual(s(m), 't1 t2 | t3 t4');
});

test('merge of a column renumbers the rest', () => {
  const m = p('t1 t2 | t3 t4');
  const change = M.merge(m, { r0: 0, c0: 1, r1: 1, c1: 1 });
  assert.strictEqual(s(change.model), 't1 t2 | t3 t2');
  assert.deepStrictEqual(change.plan.tiles, [
    { from: 1, absorb: [] }, { from: 2, absorb: [4] }, { from: 3, absorb: [] },
  ]);
  assertAccounted(m, change);
});

test('merge expands a rect that cuts a tile', () => {
  const bento = p('t1 t1 t2 | t3 t4 t2');
  const change = M.merge(bento, { r0: 0, c0: 1, r1: 0, c1: 2 });
  assert.strictEqual(s(change.model), 't1 t1 t1 | t1 t1 t1');
  assert.deepStrictEqual(change.plan.tiles, [{ from: 1, absorb: [2, 3, 4] }]);
  assertAccounted(bento, change);
});

test('merge works on non-canonical numbers', () => {
  const m = p('t5 t2 | t8 t2');
  const change = M.merge(m, { r0: 0, c0: 0, r1: 1, c1: 0 });
  assert.strictEqual(s(change.model), 't1 t2 | t1 t2');
  assert.deepStrictEqual(change.plan.tiles, [{ from: 5, absorb: [8] }, { from: 2, absorb: [] }]);
  assertAccounted(m, change);
});

test('merge fills empty cells and rejects no-ops', () => {
  const m = p('t1 . | t2 t3');
  const change = M.merge(m, { r0: 0, c0: 0, r1: 0, c1: 1 });
  assert.strictEqual(s(change.model), 't1 t1 | t2 t3');
  assert.deepStrictEqual(change.plan.tiles[0], { from: 1, absorb: [] });
  assertAccounted(m, change);
  assert.strictEqual(M.merge(m, { r0: 1, c0: 0, r1: 1, c1: 0 }), null);
  assert.strictEqual(M.merge(m, { r0: 0, c0: 1, r1: 0, c1: 1 }), null);
  assert.strictEqual(M.merge(p('t1 t1 | t2 t3'), { r0: 0, c0: 0, r1: 0, c1: 1 }), null);
});

test('split keeps the top-left cell and creates new tiles', () => {
  const m = p('t1 t1 | t2 t3');
  const change = M.split(m, 1);
  assert.strictEqual(s(change.model), 't1 t2 | t3 t4');
  assert.deepStrictEqual(change.plan.tiles, [
    { from: 1, absorb: [] }, { from: null, absorb: [] }, { from: 2, absorb: [] }, { from: 3, absorb: [] },
  ]);
  assertAccounted(m, change);
  assert.ok(M.canSplit(m, 1));
  assert.ok(!M.canSplit(m, 2));
  assert.ok(!M.canSplit(m, 9));
  assert.strictEqual(M.split(m, 2), null);
});

test('split of a two by two tile', () => {
  const m = p('t1 t1 t2 | t1 t1 t2');
  const change = M.split(m, 1);
  assert.strictEqual(s(change.model), 't1 t2 t3 | t4 t5 t3');
  assert.deepStrictEqual(change.plan.tiles.map((t) => t.from), [1, null, 2, null, null]);
  assertAccounted(m, change);
});

test('addRow and addColumn create new tiles', () => {
  const m = p('t1 t2');
  const row = M.addRow(m);
  assert.strictEqual(s(row.model), 't1 t2 | t3 t4');
  assert.deepStrictEqual(row.plan.tiles.map((t) => t.from), [1, 2, null, null]);
  assertAccounted(m, row);
  const col = M.addColumn(p('t1 t2 | t3 t4'));
  assert.strictEqual(s(col.model), 't1 t2 t3 | t4 t5 t6');
  assert.deepStrictEqual(col.plan.tiles.map((t) => t.from), [1, 2, null, 3, 4, null]);
  assertAccounted(p('t1 t2 | t3 t4'), col);
  const tall = M.addColumn(p('t1 | t1'));
  assert.strictEqual(s(tall.model), 't1 t2 | t1 t3');
  assert.strictEqual(s(m), 't1 t2');
});

test('addColumn stops at MAX_COLUMNS, addRow does not', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => 't' + (i + 1)).join(' ');
  assert.strictEqual(M.addColumn(p(twelve)), null);
  assert.strictEqual(s(M.addRow(p(twelve)).model).split(' | ').length, 2);
});

test('removeRow deletes tiles inside the row and shortens spanning tiles', () => {
  const m = p('t1 t2 | t1 t3');
  const last = M.removeRow(m, 1);
  assert.strictEqual(s(last.model), 't1 t2');
  assert.deepStrictEqual(last.plan, {
    tiles: [{ from: 1, absorb: [] }, { from: 2, absorb: [] }],
    removed: [3],
  });
  assertAccounted(m, last);
  const first = M.removeRow(m, 0);
  assert.strictEqual(s(first.model), 't1 t2');
  assert.deepStrictEqual(first.plan, {
    tiles: [{ from: 1, absorb: [] }, { from: 3, absorb: [] }],
    removed: [2],
  });
  assertAccounted(m, first);
  assert.strictEqual(M.removeRow(p('t1 t2'), 0), null);
  assert.strictEqual(M.removeRow(m, 2), null);
  assert.strictEqual(M.removeRow(m, -1), null);
});

test('removeColumn deletes tiles inside the column and shortens spanning tiles', () => {
  const wide = p('t1 t1 t2 | t3 t4 t5');
  const first = M.removeColumn(wide, 0);
  assert.strictEqual(s(first.model), 't1 t2 | t3 t4');
  assert.deepStrictEqual(first.plan, {
    tiles: [{ from: 1, absorb: [] }, { from: 2, absorb: [] }, { from: 4, absorb: [] }, { from: 5, absorb: [] }],
    removed: [3],
  });
  assertAccounted(wide, first);
  const mid = M.removeColumn(wide, 1);
  assert.strictEqual(s(mid.model), 't1 t2 | t3 t4');
  assert.deepStrictEqual(mid.plan.removed, [4]);
  assertAccounted(wide, mid);
  assert.strictEqual(M.removeColumn(p('t1 | t2'), 0), null);
  assert.strictEqual(M.removeColumn(wide, 3), null);
});

test('removing the only row with tiles returns null', () => {
  assert.strictEqual(M.removeRow(p('t1 t2 | . .'), 0), null);
  const keep = M.removeRow(p('t1 t2 | . .'), 1);
  assert.strictEqual(s(keep.model), 't1 t2');
  assert.strictEqual(M.removeColumn(p('t1 . | t2 .'), 0), null);
});

test('applyPreset with fewer tiles than before absorbs the surplus', () => {
  const m = p('t1 t2 | t3 t4');
  const change = M.applyPreset(m, 't1 t1 t2');
  assert.strictEqual(s(change.model), 't1 t1 t2');
  assert.deepStrictEqual(change.plan, {
    tiles: [{ from: 1, absorb: [] }, { from: 2, absorb: [3, 4] }],
    removed: [],
  });
  assertAccounted(m, change);
});

test('applyPreset with more tiles than before adds new tiles', () => {
  const m = p('t1 t2');
  const change = M.applyPreset(m, 't1 t1 t2 | t3 t4 t2');
  assert.strictEqual(s(change.model), 't1 t1 t2 | t3 t4 t2');
  assert.deepStrictEqual(change.plan.tiles.map((t) => t.from), [1, 2, null, null]);
  assertAccounted(m, change);
});

test('applyPreset canonicalizes and uses ascending old numbers', () => {
  const m = p('t7 t3');
  const change = M.applyPreset(m, 't2 t1 | t3 t3');
  assert.strictEqual(s(change.model), 't1 t2 | t3 t3');
  assert.deepStrictEqual(change.plan.tiles.map((t) => t.from), [3, 7, null]);
  assertAccounted(m, change);
  assert.strictEqual(M.applyPreset(m, 't1 t2 | t3'), null);
  assert.strictEqual(M.applyPreset(m, ''), null);
});

test('every preset parses and is already canonical', () => {
  assert.strictEqual(M.PRESETS.length, 10);
  assert.deepStrictEqual(M.PRESETS.map((x) => x.label), [
    '2 columns', '3 columns', '4 columns', '2 x 2', 'Wide left', 'Wide right',
    'Tall left + 2', '2 + tall right', 'Header + 3', 'Bento',
  ]);
  for (const preset of M.PRESETS) {
    const model = p(preset.areas);
    assert.ok(model, preset.label);
    assert.strictEqual(s(M.canonical(model)), preset.areas, preset.label);
  }
  assert.ok(M.isValid(M.DEFAULT));
});

test('every operation accounts for each old tile once', () => {
  const m = p('t1 t1 t2 | t3 t4 t2 | t5 t5 t6');
  const changes = [
    M.merge(m, { r0: 1, c0: 0, r1: 2, c1: 1 }),
    M.merge(m, { r0: 0, c0: 0, r1: 2, c1: 2 }),
    M.split(m, 1),
    M.split(m, 2),
    M.addRow(m),
    M.addColumn(m),
    M.removeRow(m, 0),
    M.removeRow(m, 1),
    M.removeRow(m, 2),
    M.removeColumn(m, 0),
    M.removeColumn(m, 2),
    M.applyPreset(m, 't1 t2'),
    M.applyPreset(m, M.PRESETS[9].areas),
  ];
  for (const change of changes) {
    assert.ok(change);
    assertAccounted(m, change);
  }
});

test('a large grid has no tile cap', () => {
  const rows = [];
  let n = 0;
  for (let r = 0; r < 30; r++) {
    const cells = [];
    for (let c = 0; c < 12; c++) {
      cells.push('t' + (++n));
    }
    rows.push(cells.join(' '));
  }
  const str = rows.join(' | ');
  const m = p(str);
  assert.ok(m);
  assert.strictEqual(M.count(m), 360);
  assert.strictEqual(s(m), str);
  assert.strictEqual(M.tiles(m)[359].n, 360);
  const more = M.addRow(m);
  assert.strictEqual(M.count(more.model), 372);
  assertAccounted(m, more);
});

console.log('ok ' + count + ' tests');
