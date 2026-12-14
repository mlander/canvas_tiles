'use strict';
// Plain Node test script: node tests/js/tiles-model.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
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

test('column widths parse, serialize and reject a wrong count', () => {
  const m = p('t1 t1 t2 | t3 t4 t2 / 6 3 3');
  assert.deepStrictEqual(m.cols, [6, 3, 3]);
  assert.strictEqual(s(m), 't1 t1 t2 | t3 t4 t2 / 6 3 3');
  assert.strictEqual(p('t1 t2 / 6'), null);
  assert.strictEqual(p('t1 t2 / 6 0'), null);
  assert.strictEqual(p('t1 t2 / 6 6 / 1 1'), null);
  // Equal widths are the same as no widths.
  assert.strictEqual(s(p('t1 t2 / 6 6')), 't1 t2');
});

test('resizeColumn moves whole units between two columns', () => {
  const m = p('t1 t2 t3');
  assert.strictEqual(s(M.resizeColumn(m, 0, 2, 12)), 't1 t2 t3 / 6 2 4');
  const wide = p('t1 t2 t3 / 6 2 4');
  assert.strictEqual(s(M.resizeColumn(wide, 1, -5, 12)), 't1 t2 t3 / 6 1 5');
  assert.strictEqual(M.resizeColumn(p('t1 t2 / 11 1'), 0, 1, 12), null);
  assert.strictEqual(M.resizeColumn(m, 2, 1, 12), null);
  assert.strictEqual(M.resizeColumn(m, 0, 0, 12), null);
  // With a least width no column gets narrower than that.
  assert.strictEqual(s(M.resizeColumn(m, 1, -5, 12, 2)), 't1 t2 t3 / 4 2 6');
  assert.strictEqual(M.resizeColumn(wide, 1, -5, 12, 2), null);
  assert.strictEqual(s(M.resizeColumn(m, 0, 9, 12, 3)), 't1 t2 t3 / 5 3 4');
  assert.strictEqual(M.resizeColumn(p('t1 t2 / 10 2'), 0, 1, 12, 2), null);
  // A column that is too narrow already is widened by the first move.
  assert.strictEqual(s(M.resizeColumn(p('t1 t2 t3 / 6 1 5'), 1, -1, 12, 2)), 't1 t2 t3 / 6 2 4');
  assert.strictEqual(M.resizeColumn(p('t1 t2 t3 / 10 1 1'), 1, 1, 12, 2), null);
  // Five columns do not divide twelve units evenly.
  assert.strictEqual(s(M.resizeColumn(p('t1 t2 t3 t4 t5'), 3, 1, 12)), 't1 t2 t3 t4 t5 / 3 3 2 3 1');
  assert.strictEqual(s(M.equalColumns(wide)), 't1 t2 t3');
  assert.deepStrictEqual(M.shares(wide), [6, 2, 4]);
  assert.deepStrictEqual(M.shares(m), [1, 1, 1]);
});

test('operations carry column widths along', () => {
  const m = p('t1 t2 t3 / 6 3 3');
  assert.strictEqual(s(M.merge(m, { r0: 0, c0: 1, r1: 0, c1: 2 }).model), 't1 t2 t2 / 6 3 3');
  assert.strictEqual(s(M.addRow(m).model), 't1 t2 t3 | t4 t5 t6 / 6 3 3');
  // Equal results drop the widths.
  assert.strictEqual(s(M.addColumn(m).model), 't1 t2 t3 t4');
  assert.strictEqual(s(M.addColumn(p('t1 t2 / 8 4')).model), 't1 t2 t3');
  assert.strictEqual(s(M.addColumn(p('t1 t2 / 9 3')).model), 't1 t2 t3 / 5 3 4');
  // A new column takes half of the widest one, unless that is too narrow.
  assert.strictEqual(s(M.addColumn(p('t1 t2 / 9 3'), 4).model), 't1 t2 t3 / 5 3 4');
  assert.strictEqual(s(M.addColumn(p('t1 t2 / 9 3'), 5).model), 't1 t2 t3');
  assert.strictEqual(s(M.removeColumn(m, 2).model), 't1 t2');
  assert.strictEqual(s(M.removeColumn(m, 0).model), 't1 t2 / 9 3');
  assert.strictEqual(s(M.applyPreset(m, 't1 t2').model), 't1 t2');
});

test('column kinds parse, serialize and keep equal numbers', () => {
  const m = p('t1 t2 t3 / 3:medium 6 3:fit');
  assert.deepStrictEqual(m.cols, [3, 6, 3]);
  assert.deepStrictEqual(m.kinds, ['medium', '', 'fit']);
  assert.strictEqual(s(m), 't1 t2 t3 / 3:medium 6 3:fit');
  // Equal numbers stay when a column has a kind.
  const equal = p('t1 t2 / 6:small 6');
  assert.deepStrictEqual(equal.cols, [6, 6]);
  assert.strictEqual(s(equal), 't1 t2 / 6:small 6');
  // Without a kind the model has none and reads as before.
  assert.strictEqual(p('t1 t2 / 3 9').kinds, undefined);
  assert.strictEqual(s(p('t1 t2 / 6 6')), 't1 t2');
  const invalid = [
    't1 t2 / 6: 6', 't1 t2 / :fit 6', 't1 t2 / 6:fit:fit 6', 't1 t2 / 0:fit 6',
    't1 t2 / 6:Wide 6', 't1 t2 / 6:9x 6', 't1 t2 / 6:' + 'a'.repeat(33) + ' 6',
  ];
  for (const str of invalid) {
    assert.strictEqual(p(str), null, str);
  }
  // Any name of a fixed width is read, up to 32 characters.
  assert.strictEqual(s(p('t1 t2 / 6:wide 6')), 't1 t2 / 6:wide 6');
  assert.strictEqual(s(p('t1 t2 / 6:a_b2 6')), 't1 t2 / 6:a_b2 6');
  const longest = 'a'.repeat(32);
  assert.strictEqual(s(p('t1 t2 / 6:' + longest + ' 6')), 't1 t2 / 6:' + longest + ' 6');
  const l = M.parseLayout('t1 t2 / 4:large 8 @small: t2 t1 / 6 6:fit');
  assert.strictEqual(M.serializeLayout(l), 't1 t2 / 4:large 8 @small: t2 t1 / 6 6:fit');
});

test('kinds lists one entry per column', () => {
  assert.deepStrictEqual(M.kinds(p('t1 t2 t3')), ['', '', '']);
  assert.deepStrictEqual(M.kinds(p('t1 t2 t3 / 3:medium 6 3:fit')), ['medium', '', 'fit']);
  assert.deepStrictEqual(M.COLUMN_KINDS, ['fit', 'small', 'medium', 'large']);
});

test('setColumnKind sets and clears the kind of a column', () => {
  const equal = p('t1 t2 t3');
  const first = M.setColumnKind(equal, 0, 'fit', 12);
  assert.strictEqual(s(first), 't1 t2 t3 / 4:fit 4 4');
  assert.strictEqual(s(equal), 't1 t2 t3');
  const two = M.setColumnKind(first, 2, 'large', 12);
  assert.strictEqual(s(two), 't1 t2 t3 / 4:fit 4 4:large');
  assert.strictEqual(s(M.setColumnKind(two, 0, 'small', 12)), 't1 t2 t3 / 4:small 4 4:large');
  // Back to a share: the last kind removes the kinds, equal numbers drop.
  const back = M.setColumnKind(first, 0, '', 12);
  assert.strictEqual(s(back), 't1 t2 t3');
  assert.strictEqual(back.kinds, undefined);
  assert.strictEqual(s(M.setColumnKind(two, 0, '', 12)), 't1 t2 t3 / 4 4 4:large');
  // Unequal numbers stay when the kinds go.
  assert.strictEqual(s(M.setColumnKind(p('t1 t2 / 3:fit 9'), 0, '', 12)), 't1 t2 / 3 9');
  // Nothing changes, or the input is unknown.
  assert.strictEqual(M.setColumnKind(first, 0, 'fit', 12), null);
  assert.strictEqual(M.setColumnKind(equal, 1, '', 12), null);
  assert.strictEqual(M.setColumnKind(equal, 3, 'fit', 12), null);
  assert.strictEqual(M.setColumnKind(equal, -1, 'fit', 12), null);
  // Any name of a fixed width is accepted, anything else is not.
  assert.strictEqual(s(M.setColumnKind(equal, 0, 'sidebar', 12)), 't1 t2 t3 / 4:sidebar 4 4');
  assert.strictEqual(s(M.setColumnKind(equal, 2, 'wide_2', 12)), 't1 t2 t3 / 4 4 4:wide_2');
  for (const bad of ['Wide', '9x', 'a-b', 'a b', 'a:fit', 'a'.repeat(33)]) {
    assert.strictEqual(M.setColumnKind(equal, 0, bad, 12), null, bad);
  }
  // Too few units to give each column a whole number.
  assert.strictEqual(M.setColumnKind(equal, 0, 'fit', 2), null);
});

test('resizeColumn leaves columns that are not shares alone', () => {
  const m = p('t1 t2 t3 / 3:fit 6 3');
  assert.strictEqual(M.resizeColumn(m, 0, 1, 12), null);
  assert.strictEqual(M.resizeColumn(p('t1 t2 t3 / 3 6 3:small'), 1, 1, 12), null);
  assert.strictEqual(s(M.resizeColumn(m, 1, 1, 12)), 't1 t2 t3 / 3:fit 7 2');
});

test('operations carry column kinds along', () => {
  const m = p('t1 t2 t3 / 3:medium 6 3:fit');
  assert.strictEqual(s(M.merge(m, { r0: 0, c0: 1, r1: 0, c1: 2 }).model), 't1 t2 t2 / 3:medium 6 3:fit');
  assert.strictEqual(s(M.addRow(m).model), 't1 t2 t3 | t4 t5 t6 / 3:medium 6 3:fit');
  assert.strictEqual(s(M.swap(m, 1, 3).model), 't1 t2 t3 / 3:medium 6 3:fit');
  const wide = p('t1 t1 t2 / 3:medium 6 3:fit');
  assert.strictEqual(s(M.split(wide, 1).model), 't1 t2 t3 / 3:medium 6 3:fit');
  // A new column is a share.
  const added = M.addColumn(m).model;
  assert.strictEqual(s(added), 't1 t2 t3 t4 / 3:medium 3 3:fit 3');
  assert.deepStrictEqual(added.kinds, ['medium', '', 'fit', '']);
  // Even when no column is wide enough to halve, the widths stay.
  assert.strictEqual(s(M.addColumn(p('t1 t2 / 1:fit 1')).model), 't1 t2 t3 / 1:fit 1 1');
  assert.strictEqual(s(M.removeColumn(m, 0).model), 't1 t2 / 9 3:fit');
  assert.strictEqual(s(M.removeColumn(m, 1).model), 't1 t2 / 9:medium 3:fit');
  assert.strictEqual(s(M.removeColumn(m, 2).model), 't1 t2 / 3:medium 9');
  // Removing the only column with a kind drops the kinds.
  assert.strictEqual(M.removeColumn(p('t1 t2 t3 / 4:fit 4 4'), 0).model.kinds, undefined);
  assert.strictEqual(s(M.removeColumn(p('t1 t2 t3 / 4:fit 4 4'), 0).model), 't1 t2 / 8 4');
  // A preset brings its own kinds.
  assert.strictEqual(s(M.applyPreset(m, 't1 t2 / 4:fit 8').model), 't1 t2 / 4:fit 8');
  assert.strictEqual(s(M.applyPreset(m, 't1 t2').model), 't1 t2');
  assert.strictEqual(s(M.equalColumns(m)), 't1 t2 t3');
  assert.strictEqual(s(M.canonical(p('t2 t1 / 6:fit 6'))), 't1 t2 / 6:fit 6');
});

test('follow drops the kind of a column that goes with its tile', () => {
  const l = M.parseLayout('t1 t2 t3 / 3:fit 6 3:large @small: t2 t3 | t1 .');
  const next = M.follow(l, [1, 3]);
  assert.strictEqual(M.serializeLayout(next), 't1 t2 / 9:fit 3:large @small: . t2 | t1 .');
  assert.deepStrictEqual(next.base.kinds, ['fit', 'large']);
  const first = M.follow(M.parseLayout('t1 t2 t3 / 3:fit 6 3:large'), [2, 3]);
  assert.strictEqual(M.serializeLayout(first), 't1 t2 / 9 3:large');
  // A kind that stays keeps its column when the layout is seated again.
  const seated = M.follow(M.parseLayout('t1 t2 / 3:fit 9'), [1, 2, null]);
  assert.strictEqual(M.serializeLayout(seated), 't1 t2 | t3 t3 / 3:fit 9');
});

test('parseLayout reads overrides and drops unreadable ones', () => {
  const str = 't1 t1 t2 | t3 t4 t2 / 6 3 3 @medium: 2 @small: t2 | t1 | t3 | t4 @tiny: inherit';
  const l = M.parseLayout(str);
  assert.strictEqual(s(l.base), 't1 t1 t2 | t3 t4 t2 / 6 3 3');
  assert.deepStrictEqual(l.overrides.medium, { kind: 'columns', columns: 2 });
  assert.strictEqual(l.overrides.small.kind, 'custom');
  assert.strictEqual(s(l.overrides.small.model), 't2 | t1 | t3 | t4');
  assert.deepStrictEqual(l.overrides.tiny, { kind: 'inherit' });
  assert.strictEqual(M.serializeLayout(l), str);
  const partial = M.parseLayout('t1 t2 @a: 99 @b: t1 t2 | t1 @c: 1');
  assert.deepStrictEqual(Object.keys(partial.overrides), ['c']);
  assert.strictEqual(M.parseLayout('t1 | t2 t3 @small: 1'), null);
  assert.strictEqual(M.serializeLayout(M.parseLayout('t1 t2')), 't1 t2');
});

test('applyBase keeps overrides in step with the default arrangement', () => {
  const l = M.parseLayout('t1 t2 | t3 t4 @small: t4 | t3 | t2 | t1 @medium: 2');
  // Merge tiles 1 and 2: old 3 becomes 2, old 4 becomes 3, old 2 is gone.
  const merged = M.applyBase(l, M.merge(l.base, { r0: 0, c0: 0, r1: 0, c1: 1 }));
  assert.strictEqual(M.serializeLayout(merged), 't1 t1 | t2 t3 @small: t3 | t2 | t1 @medium: 2');
  // A new row adds tiles the override does not place.
  const grown = M.applyBase(l, M.addRow(l.base));
  assert.strictEqual(s(grown.overrides.small.model), 't4 | t3 | t2 | t1');
  assert.deepStrictEqual(M.unplaced(grown.overrides.small.model, 6), [5, 6]);
  // An override left without any tile is dropped.
  const one = M.parseLayout('t1 t2 @small: t2');
  const gone = M.applyBase(one, M.removeColumn(one.base, 1));
  assert.deepStrictEqual(Object.keys(gone.overrides), []);
});

test('place turns a change of an override back into tile numbers', () => {
  const o = p('t3 t1 | t2 t4');
  // Merging the top row: tile 3 stays, tile 1 loses its place.
  const merged = M.place(M.merge(o, { r0: 0, c0: 0, r1: 0, c1: 1 }), 4);
  assert.strictEqual(s(merged), 't3 t3 | t2 t4');
  assert.deepStrictEqual(M.unplaced(merged, 4), [1]);
  // Splitting it again hands the free place to the tile without one.
  assert.strictEqual(s(M.place(M.split(merged, 3), 4)), 't3 t1 | t2 t4');
  // A new row has nobody to hold, so it stays empty.
  assert.strictEqual(s(M.place(M.addRow(o), 4)), 't3 t1 | t2 t4 | . .');
  // Swapping two tiles keeps every other tile in place.
  assert.strictEqual(s(M.place(M.swap(o, 3, 4), 4)), 't4 t1 | t2 t3');
  assert.strictEqual(M.swap(o, 3, 3), null);
  assert.strictEqual(M.swap(o, 3, 9), null);
});

test('swap in the default arrangement reorders the tiles', () => {
  const change = M.swap(p('t1 t2 | t3 t3'), 1, 3);
  assert.strictEqual(s(change.model), 't1 t2 | t3 t3');
  assert.deepStrictEqual(change.plan.tiles.map((t) => t.from), [3, 2, 1]);
});

test('flow, orderDiffers and emptyCells', () => {
  assert.strictEqual(s(M.flow(5, 2)), 't1 t2 | t3 t4 | t5 .');
  assert.strictEqual(s(M.flow(3, 1)), 't1 | t2 | t3');
  // Reversed, the last tile comes first.
  assert.strictEqual(s(M.flow(5, 2, true)), 't5 t4 | t3 t2 | t1 .');
  assert.strictEqual(s(M.flow(3, 1, true)), 't3 | t2 | t1');
  const reversed = M.parseLayout('t1 t2 @small: 1 reversed @medium: 2');
  assert.deepStrictEqual(reversed.overrides.small, { kind: 'columns', columns: 1, reversed: true });
  assert.deepStrictEqual(reversed.overrides.medium, { kind: 'columns', columns: 2 });
  assert.strictEqual(M.serializeLayout(reversed), 't1 t2 @small: 1 reversed @medium: 2');
  // As many columns as fit, and one row to swipe through.
  const flowing = M.parseLayout('t1 t2 @default: auto medium @small: swipe @medium: auto huge');
  assert.deepStrictEqual(flowing.overrides[M.ALWAYS], { kind: 'auto', size: 'medium' });
  assert.deepStrictEqual(flowing.overrides.small, { kind: 'swipe' });
  assert.strictEqual(flowing.overrides.medium, undefined);
  assert.strictEqual(M.serializeLayout(flowing), 't1 t2 @default: auto medium @small: swipe');
  assert.strictEqual(M.orderDiffers(p('t1 t2 | t3 t4')), false);
  assert.strictEqual(M.orderDiffers(p('t2 t1 | t3 t4')), true);
  assert.strictEqual(M.orderDiffers(p('t1 t3 | t1 t4')), false);
  assert.deepStrictEqual(M.emptyCells(p('t1 . | . t2')).map((c) => [c.r0, c.c0]), [[0, 1], [1, 0]]);
});

test('follow keeps tiles in place when one is deleted by hand', () => {
  const l = M.parseLayout('t1 t1 t2 | t3 t4 t5 / 6 3 3 @small: t5 | t4 | t3 | t2 | t1');
  // Tile 2 is gone: 3 becomes 2, 4 becomes 3, 5 becomes 4.
  const next = M.follow(l, [1, 3, 4, 5]);
  assert.strictEqual(M.serializeLayout(next), 't1 t1 . | t2 t3 t4 / 6 3 3 @small: t4 | t3 | t2 | t1');
  // A column or row left without any tile is dropped, its width goes to
  // the column beside it.
  const narrow = M.follow(M.parseLayout('t1 t2 | t3 t2 / 4 8'), [1, 3]);
  assert.strictEqual(M.serializeLayout(narrow), 't1 | t2');
  const wide = M.follow(M.parseLayout('t1 t1 t2 | t3 t4 t2 / 6 2 4'), [1, 3, 4]);
  assert.strictEqual(M.serializeLayout(wide), 't1 t1 | t2 t3');
  // Nothing of the old layout is left.
  assert.strictEqual(M.follow(M.parseLayout('t1 t2'), []), null);
  assert.strictEqual(M.follow(M.parseLayout('t1 t2'), [null]), null);
});

test('follow gives a tile dropped in by hand a place', () => {
  // A hole takes the new tile, wherever it sits in the list.
  const holed = M.parseLayout('t1 . | t2 t3 @small: 1');
  assert.strictEqual(M.serializeLayout(M.follow(holed, [1, null, 2, 3])), 't1 t2 | t3 t4 @small: 1');
  // Without a hole it gets a row of its own; nothing else moves.
  const full = M.parseLayout('t1 t2 | t3 t3 @small: t3 | t1 | t2');
  assert.strictEqual(
    M.serializeLayout(M.follow(full, [1, null, 2, 3])),
    't1 t3 | t4 t4 | t2 t2 @small: t4 | t1 | t3'
  );
  // A component that replaces another in the same position takes its cells.
  assert.strictEqual(M.serializeLayout(M.follow(full, [1, 2, 3])), 't1 t2 | t3 t3 @small: t3 | t1 | t2');
});

test('row heights parse, serialize and reject what they should', () => {
  const heights = p('t1 t2 | t3 t4 / large .');
  assert.deepStrictEqual(heights.heights, ['large', '']);
  assert.strictEqual(heights.cols, undefined);
  assert.strictEqual(s(heights), 't1 t2 | t3 t4 / large .');
  const both = p('t1 t2 | t3 t4 / 6 3 / equal small');
  assert.deepStrictEqual(both.cols, [6, 3]);
  assert.deepStrictEqual(both.heights, ['equal', 'small']);
  assert.strictEqual(s(both), 't1 t2 | t3 t4 / 6 3 / equal small');
  const kinds = p('t1 t2 | t3 t4 / 6:fit 3 / tall_2 .');
  assert.deepStrictEqual(kinds.kinds, ['fit', '']);
  assert.strictEqual(s(kinds), 't1 t2 | t3 t4 / 6:fit 3 / tall_2 .');
  // Equal widths drop, the heights stay.
  assert.strictEqual(s(p('t1 t2 | t3 t4 / 6 6 / equal equal')), 't1 t2 | t3 t4 / equal equal');
  // Only dots are no heights.
  assert.strictEqual(p('t1 t2 | t3 t4 / . .').heights, undefined);
  assert.strictEqual(s(p('t1 t2 | t3 t4 / 6 3 / . .')), 't1 t2 | t3 t4 / 6 3');
  // A model without heights has none.
  assert.strictEqual(p('t1 t2').heights, undefined);
  for (const str of [
    't1 t2 / large / 6 6', 't1 t2 / 6 3 / 6 3', 't1 t2 / large / small', 't1 t2 | t3 t4 / large',
    't1 t2 / large small', 't1 t2 / Large', 't1 t2 / 9x', 't1 t2 / ' + 'a'.repeat(33), 't1 t2 /',
    't1 t2 | t3 t4 / 6 3 / large',
  ]) {
    assert.strictEqual(p(str), null, str);
  }
  assert.strictEqual(s(p('t1 t2 / ' + 'a'.repeat(32))), 't1 t2 / ' + 'a'.repeat(32));
  assert.strictEqual(M.EQUAL, 'equal');
  assert.strictEqual(M.CONTENT, 'auto');
  assert.deepStrictEqual(M.ROW_SHAPES, ['square', 'landscape', 'wide']);
});

test('rowHeights lists one entry per row', () => {
  assert.deepStrictEqual(M.rowHeights(p('t1 t2 | t3 t4 | t5 t6')), ['', '', '']);
  assert.deepStrictEqual(M.rowHeights(p('t1 t2 | t3 t4 / large .')), ['large', '']);
  // The list is a copy.
  const m = p('t1 t2 | t3 t4 / large .');
  M.rowHeights(m).push('x');
  assert.deepStrictEqual(m.heights, ['large', '']);
});

test('setRowHeight sets and clears the height of a row', () => {
  const m = p('t1 t2 | t3 t4');
  assert.strictEqual(s(M.setRowHeight(m, 0, 'large')), 't1 t2 | t3 t4 / large .');
  assert.strictEqual(s(M.setRowHeight(m, 1, 'equal')), 't1 t2 | t3 t4 / . equal');
  assert.strictEqual(s(M.setRowHeight(m, 1, 'tall_2')), 't1 t2 | t3 t4 / . tall_2');
  assert.strictEqual(s(M.setRowHeight(m, 0, 'square')), 't1 t2 | t3 t4 / square .');
  assert.strictEqual(s(M.setRowHeight(m, 1, 'auto')), 't1 t2 | t3 t4 / . auto');
  // The model it was given is not touched.
  assert.strictEqual(m.heights, undefined);
  // Clearing the last height drops the heights.
  const one = M.setRowHeight(p('t1 t2 | t3 t4 / large .'), 0, '');
  assert.strictEqual(s(one), 't1 t2 | t3 t4');
  assert.strictEqual(one.heights, undefined);
  // The widths stay.
  assert.strictEqual(s(M.setRowHeight(p('t1 t2 | t3 t4 / 6:fit 3'), 1, 'small')), 't1 t2 | t3 t4 / 6:fit 3 / . small');
  // An invalid name, an unknown row or no change gives null.
  for (const name of ['Large', '9x', 'a b', 'a-b', '.', 'a'.repeat(33), 'x;y']) {
    assert.strictEqual(M.setRowHeight(m, 0, name), null, name);
  }
  assert.strictEqual(M.setRowHeight(m, 2, 'large'), null);
  assert.strictEqual(M.setRowHeight(m, -1, 'large'), null);
  assert.strictEqual(M.setRowHeight(m, 0.5, 'large'), null);
  assert.strictEqual(M.setRowHeight(m, '0', 'large'), null);
  assert.strictEqual(M.setRowHeight(m, 0, ''), null);
  assert.strictEqual(M.setRowHeight(p('t1 t2 | t3 t4 / large .'), 0, 'large'), null);
});

test('setRowHeights sets every row', () => {
  const m = p('t1 t2 | t3 t4 / large .');
  assert.strictEqual(s(M.setRowHeights(m, 'equal')), 't1 t2 | t3 t4 / equal equal');
  assert.strictEqual(s(M.setRowHeights(p('t1 t2 | t3 t4'), 'medium')), 't1 t2 | t3 t4 / medium medium');
  const cleared = M.setRowHeights(m, '');
  assert.strictEqual(s(cleared), 't1 t2 | t3 t4');
  assert.strictEqual(cleared.heights, undefined);
  assert.strictEqual(s(M.setRowHeights(p('t1 t2 | t3 t4 / 6 3'), 'equal')), 't1 t2 | t3 t4 / 6 3 / equal equal');
  // Nothing changes: null.
  assert.strictEqual(M.setRowHeights(p('t1 t2 | t3 t4'), ''), null);
  assert.strictEqual(M.setRowHeights(p('t1 t2 | t3 t4 / equal equal'), 'equal'), null);
});

test('operations carry row heights along', () => {
  const m = p('t1 t2 | t3 t4 | t5 t6 / large . equal');
  // Merge, split, swap keep the heights.
  assert.strictEqual(s(M.merge(m, { r0: 0, c0: 0, r1: 0, c1: 1 }).model), 't1 t1 | t2 t3 | t4 t5 / large . equal');
  const wide = p('t1 t1 | t2 t3 / large .');
  assert.strictEqual(s(M.split(wide, 1).model), 't1 t2 | t3 t4 / large .');
  assert.strictEqual(s(M.swap(m, 1, 6).model), 't1 t2 | t3 t4 | t5 t6 / large . equal');
  // Column operations keep the heights.
  const cols = p('t1 t2 t3 | t4 t5 t6 / 6 3 3 / large .');
  assert.strictEqual(s(M.addColumn(cols).model), 't1 t2 t3 t4 | t5 t6 t7 t8 / large .');
  assert.strictEqual(s(M.removeColumn(cols, 2).model), 't1 t2 | t3 t4 / large .');
  assert.strictEqual(s(M.removeColumn(cols, 0).model), 't1 t2 | t3 t4 / 9 3 / large .');
  assert.strictEqual(s(M.addColumn(p('t1 t2 | t3 t4 / equal .')).model), 't1 t2 t3 | t4 t5 t6 / equal .');
  assert.strictEqual(s(M.resizeColumn(cols, 0, 1)), 't1 t2 t3 | t4 t5 t6 / 7 2 3 / large .');
  assert.strictEqual(s(M.setColumnKind(cols, 2, 'fit', 3)), 't1 t2 t3 | t4 t5 t6 / 6 3 3:fit / large .');
  assert.strictEqual(s(M.equalColumns(cols)), 't1 t2 t3 | t4 t5 t6 / large .');
  assert.strictEqual(s(M.equalColumns(p('t1 t2 | t3 t4 / 6 3 / . .'))), 't1 t2 | t3 t4');
  // A preset takes its own heights, or none.
  assert.strictEqual(s(M.applyPreset(m, 't1 t2 | t3 t4 / . equal').model), 't1 t2 | t3 t4 / . equal');
  assert.strictEqual(s(M.applyPreset(m, 't1 t2 | t3 t4').model), 't1 t2 | t3 t4');
  assert.strictEqual(s(M.applyPreset(p('t1 t2 | t3 t4'), 't1 t2 | t3 t4 / 6 3 / large small').model), 't1 t2 | t3 t4 / 6 3 / large small');
  assert.strictEqual(s(M.canonical(p('t2 t1 | t3 t4 / large .'))), 't1 t2 | t3 t4 / large .');
});

test('addRow gives the new row the shared height or none', () => {
  // Rows that differ: the new row is as tall as its content.
  assert.strictEqual(s(M.addRow(p('t1 t2 | t3 t4 / large .')).model), 't1 t2 | t3 t4 | t5 t6 / large . .');
  // Rows that share a height: the new row takes it.
  assert.strictEqual(s(M.addRow(p('t1 t2 | t3 t4 / equal equal')).model), 't1 t2 | t3 t4 | t5 t6 / equal equal equal');
  assert.strictEqual(s(M.addRow(p('t1 t2 | t3 t4 / large large')).model), 't1 t2 | t3 t4 | t5 t6 / large large large');
  assert.strictEqual(s(M.addRow(p('t1 t2 / equal')).model), 't1 t2 | t3 t4 / equal equal');
  // Without heights there are none to take.
  assert.strictEqual(M.addRow(p('t1 t2 | t3 t4')).model.heights, undefined);
  assert.strictEqual(s(M.addRow(p('t1 t2 | t3 t4 / 6 3 / large .')).model), 't1 t2 | t3 t4 | t5 t6 / 6 3 / large . .');
});

test('removeRow drops the height of the row', () => {
  const m = p('t1 t2 | t3 t4 | t5 t6 / large . equal');
  assert.strictEqual(s(M.removeRow(m, 0).model), 't1 t2 | t3 t4 / . equal');
  assert.strictEqual(s(M.removeRow(m, 1).model), 't1 t2 | t3 t4 / large equal');
  assert.strictEqual(s(M.removeRow(m, 2).model), 't1 t2 | t3 t4 / large .');
  // The last height goes with its row.
  const gone = M.removeRow(p('t1 t2 | t3 t4 | t5 t6 / . . large'), 2).model;
  assert.strictEqual(s(gone), 't1 t2 | t3 t4');
  assert.strictEqual(gone.heights, undefined);
  assert.strictEqual(s(M.removeRow(p('t1 t2 | t3 t4 / 6 3 / large .'), 1).model), 't1 t2 / 6 3 / large');
});

test('breakpoint helpers carry row heights along', () => {
  const l = M.parseLayout('t1 t2 | t3 t4 / large . @small: t4 t3 | t2 t1 / equal small');
  assert.strictEqual(M.serializeLayout(l), 't1 t2 | t3 t4 / large . @small: t4 t3 | t2 t1 / equal small');
  // remap keeps the heights of an override that follows a change.
  const merged = M.applyBase(l, M.merge(l.base, { r0: 0, c0: 0, r1: 0, c1: 1 }));
  assert.strictEqual(
    M.serializeLayout(merged),
    't1 t1 | t2 t3 / large . @small: t3 t2 | . t1 / equal small'
  );
  // A row that holds no tile any more goes with its height.
  const lost = M.remap(p('t1 t2 | t3 t4 | t5 t6 / large . equal'), { tiles: [{ from: 1 }, { from: 2 }, { from: 5 }, { from: 6 }], removed: [] });
  assert.strictEqual(s(lost), 't1 t2 | t3 t4 / large equal');
  const first = M.remap(p('t1 t2 | t3 t4 | t5 t6 / large . equal'), { tiles: [{ from: 3 }, { from: 4 }, { from: 5 }, { from: 6 }], removed: [] });
  assert.strictEqual(s(first), 't1 t2 | t3 t4 / . equal');
  assert.strictEqual(M.remap(p('t1 t2 / large'), { tiles: [], removed: [1, 2] }), null);
  // place keeps the heights, and a new row has none.
  const o = p('t3 t1 | t2 t4 / large .');
  assert.strictEqual(s(M.place(M.swap(o, 3, 4), 4)), 't4 t1 | t2 t3 / large .');
  assert.strictEqual(s(M.place(M.addRow(o), 4)), 't3 t1 | t2 t4 | . . / large . .');
  assert.strictEqual(s(M.place(M.merge(o, { r0: 0, c0: 0, r1: 0, c1: 1 }), 4)), 't3 t3 | t2 t4 / large .');
});

test('follow keeps row heights, and drops those of a row that empties', () => {
  const l = M.parseLayout('t1 t2 | t3 t4 | t5 t6 / large . equal @small: t6 t5 | t4 t3 | t2 t1 / equal . small');
  // Tiles 3 and 4 are deleted: their row goes with its height.
  const next = M.follow(l, [1, 2, 5, 6]);
  assert.strictEqual(
    M.serializeLayout(next),
    't1 t2 | t3 t4 / large equal @small: t4 t3 | t2 t1 / equal small'
  );
  // One tile of a row is deleted: the row stays with its height.
  const half = M.follow(l, [1, 2, 3, 5, 6]);
  assert.strictEqual(
    M.serializeLayout(half),
    't1 t2 | t3 . | t4 t5 / large . equal @small: t5 t4 | . t3 | t2 t1 / equal . small'
  );
  // A tile dropped in by hand gets a hole, else a row without a height.
  const holed = M.parseLayout('t1 . | t2 t3 / large equal');
  assert.strictEqual(M.serializeLayout(M.follow(holed, [1, null, 2, 3])), 't1 t2 | t3 t4 / large equal');
  const full = M.parseLayout('t1 t2 | t3 t3 / large equal');
  assert.strictEqual(M.serializeLayout(M.follow(full, [1, 2, 3, null])), 't1 t2 | t3 t3 | t4 t4 / large equal .');
  // A tile deleted first leaves a hole; no row or column is empty.
  assert.strictEqual(
    M.serializeLayout(M.follow(M.parseLayout('t1 t2 | t3 t3 / large equal'), [2, 3])),
    '. t1 | t2 t2 / large equal'
  );
});

test('parseLayout and serializeLayout agree with the shared fixtures', () => {
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/layouts.json'), 'utf8'));
  assert.ok(cases.length >= 25);
  for (const c of cases) {
    const layout = M.parseLayout(c.input);
    const actual = layout === null ? null : M.serializeLayout(layout);
    assert.strictEqual(actual, c.normalized, JSON.stringify(c.input));
  }
});

test('parseLayout refuses a string longer than the limit', () => {
  const long = 't1 t2 @small: 2' + ' '.repeat(M.MAX_LENGTH);
  assert.ok(long.length > M.MAX_LENGTH);
  assert.strictEqual(M.parseLayout(long), null);
  assert.notStrictEqual(M.parseLayout('t1 t2 @small: 2'), null);
});

test('fromsOf keeps tiles, hands a gone tile to a new child in its place', () => {
  assert.deepStrictEqual(M.fromsOf(['a', 'b', 'c'], ['a', 'c']), [1, 3]);
  // Delete b and add x at the end.
  assert.deepStrictEqual(M.fromsOf(['a', 'b', 'c'], ['a', 'c', 'x']), [1, 3, null]);
  // Replace b by x in place.
  assert.deepStrictEqual(M.fromsOf(['a', 'b', 'c'], ['a', 'x', 'c']), [1, 2, 3]);
  // Two new children after one deletion: c moved up into b's position, so
  // neither new child sits where a gone tile stood.
  assert.deepStrictEqual(M.fromsOf(['a', 'b', 'c'], ['a', 'c', 'x', 'y']), [1, 3, null, null]);
  // Two gone tiles, two new children in their positions: both continue.
  assert.deepStrictEqual(M.fromsOf(['a', 'b', 'c'], ['a', 'x', 'y']), [1, 2, 3]);
  // A pure reorder is a permutation.
  assert.deepStrictEqual(M.fromsOf(['a', 'b', 'c'], ['c', 'a', 'b']), [3, 1, 2]);
  // Empty lists.
  assert.deepStrictEqual(M.fromsOf([], []), []);
  assert.deepStrictEqual(M.fromsOf(['a', 'b'], []), []);
  assert.deepStrictEqual(M.fromsOf([], ['x', 'y']), [null, null]);
});

test('addColumn takes width only from a share column', () => {
  // The fit column holds 12 as a number, but that is not a width to halve.
  const fit = M.setColumnKind(p('t1 t2 t3'), 2, 'fit', 12);
  assert.strictEqual(s(fit), 't1 t2 t3 / 4 4 4:fit');
  const added = M.addColumn(fit, 1);
  assert.strictEqual(s(added.model), 't1 t2 t3 t4 / 4 2 4:fit 2');
  assert.strictEqual(added.model.cols[2], 4);
  assert.deepStrictEqual(added.model.kinds, ['', '', 'fit', '']);
  // Without any share wide enough, the new column gets the least width.
  const narrow = M.addColumn(p('t1 t2 t3 / 1 1 10:fit'), 1);
  assert.strictEqual(s(narrow.model), 't1 t2 t3 t4 / 1 1 10:fit 1');
  const wide = M.addColumn(p('t1 t2 t3 / 1 1 10:fit'), 2);
  assert.strictEqual(s(wide.model), 't1 t2 t3 t4 / 1 1 10:fit 2');
});

test('describeBreakpoint says widths in whole pixels', () => {
  const d = (mediaQuery, measure) => M.describeBreakpoint({ mediaQuery, measure: measure || 'grid' });
  // A width just short of a round number is the round number.
  assert.strictEqual(d('(max-width: 959.98px)'), 'When the grid is narrower than 960px');
  assert.strictEqual(d('(min-width: 960.02px)'), 'When the grid is wider than 960px');
  // A whole width is part of the range.
  assert.strictEqual(d('(max-width: 640px)'), 'When the grid is 640px wide or narrower');
  assert.strictEqual(d('(min-width: 960px)'), 'When the grid is 960px wide or wider');
  // rem and em are said in pixels, with the width as written after it.
  assert.strictEqual(d('(max-width: 40rem)'), 'When the grid is 640px (40rem) wide or narrower');
  assert.strictEqual(d('all and (max-width: 37.5em)'), 'When the grid is 600px (37.5em) wide or narrower');
  assert.strictEqual(d('(max-width: 47.99rem)'), 'When the grid is narrower than 768px (47.99rem)');
  // Both ends.
  assert.strictEqual(d('(min-width: 640px) and (max-width: 959.98px)'),
    'When the grid is between 640px and 960px wide');
  assert.strictEqual(d('(min-width: 40rem) and (max-width: 60rem)'),
    'When the grid is between 640px (40rem) and 960px (60rem) wide');
  // Another unit stays as written.
  assert.strictEqual(d('(max-width: 50ch)'), 'When the grid is 50ch wide or narrower');
  // Anything else is measured on the window and shown as it is.
  assert.strictEqual(d('screen and (orientation: landscape)', 'window'),
    'When the window matches (orientation: landscape)');
  assert.strictEqual(d('', 'grid'), 'When the grid matches ');
});

console.log('ok ' + count + ' tests');
