/**
 * @file
 * Pure layout model for the Canvas Tiles grid editor. No DOM access.
 *
 * A layout string is a CSS grid-template-areas value: rows separated by " | ",
 * cells by a space. Each cell is t<k> or "." for an empty cell. Tile number k
 * is the position of a child component in the slot, counted from one, so
 * there is no upper limit. Cells sharing a number form one rectangular tile.
 *
 * A model is { rows: number[][] } holding the tile number of each cell, or 0
 * for an empty cell. Operations return a change { model, plan }. The new model
 * is always canonical (tiles numbered in reading order). The plan tells the
 * caller what to do with the child components: plan.tiles[i] describes new
 * tile i + 1 (the old tile it continues and the old tiles it absorbs), and
 * plan.removed lists old tiles whose child is deleted. Every function returns
 * new data; inputs are not mutated.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  }
  else {
    root.CanvasTilesModel = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const MAX_COLUMNS = 12;
  const DEFAULT = 't1 t2 | t3 t4';
  const TOKEN_PATTERN = /^t[1-9][0-9]*$/;

  const PRESETS = [
    { id: 'cols-2', label: '2 columns', areas: 't1 t2' },
    { id: 'cols-3', label: '3 columns', areas: 't1 t2 t3' },
    { id: 'cols-4', label: '4 columns', areas: 't1 t2 t3 t4' },
    { id: 'grid-2x2', label: '2 x 2', areas: 't1 t2 | t3 t4' },
    { id: 'wide-left', label: 'Wide left', areas: 't1 t1 t2' },
    { id: 'wide-right', label: 'Wide right', areas: 't1 t2 t2' },
    { id: 'tall-left', label: 'Tall left + 2', areas: 't1 t2 | t1 t3' },
    { id: 'tall-right', label: '2 + tall right', areas: 't1 t2 | t3 t2' },
    { id: 'header-3', label: 'Header + 3', areas: 't1 t1 t1 | t2 t3 t4' },
    { id: 'bento', label: 'Bento', areas: 't1 t1 t2 | t3 t4 t2' },
  ];

  const cloneRows = (rows) => rows.map((row) => row.slice());

  /** Bounding boxes per tile number, sorted by number. */
  function boxes(rows) {
    const map = new Map();
    rows.forEach((row, r) => row.forEach((n, c) => {
      if (n === 0) {
        return;
      }
      const t = map.get(n);
      if (!t) {
        map.set(n, { n, r0: r, c0: c, r1: r, c1: c });
      }
      else {
        t.r0 = Math.min(t.r0, r);
        t.c0 = Math.min(t.c0, c);
        t.r1 = Math.max(t.r1, r);
        t.c1 = Math.max(t.c1, c);
      }
    }));
    return Array.from(map.values()).sort((a, b) => a.n - b.n);
  }

  /** True when every tile fills its bounding box completely. */
  function tilesAreRects(rows) {
    return boxes(rows).every((t) => {
      for (let r = t.r0; r <= t.r1; r++) {
        for (let c = t.c0; c <= t.c1; c++) {
          if (rows[r][c] !== t.n) {
            return false;
          }
        }
      }
      return true;
    });
  }

  /** Parses a layout string into a model, or returns null when invalid. */
  function parse(str) {
    if (typeof str !== 'string' || str.trim() === '') {
      return null;
    }
    const rows = [];
    for (const rowStr of str.trim().split(/\s*\|\s*/)) {
      const cells = rowStr.split(/\s+/);
      const row = [];
      for (const token of cells) {
        if (token === '.') {
          row.push(0);
        }
        else if (TOKEN_PATTERN.test(token)) {
          row.push(parseInt(token.slice(1), 10));
        }
        else {
          return null;
        }
      }
      rows.push(row);
    }
    const width = rows[0].length;
    if (width < 1 || width > MAX_COLUMNS) {
      return null;
    }
    if (!rows.every((row) => row.length === width)) {
      return null;
    }
    if (!tilesAreRects(rows) || boxes(rows).length === 0) {
      return null;
    }
    return { rows };
  }

  function serialize(model) {
    return model.rows
      .map((row) => row.map((n) => (n === 0 ? '.' : 't' + n)).join(' '))
      .join(' | ');
  }

  function isValid(str) {
    return parse(str) !== null;
  }

  function tiles(model) {
    return boxes(model.rows);
  }

  function count(model) {
    return boxes(model.rows).length;
  }

  /**
   * Grows a rect until no tile is cut by its edge, so a selection always
   * covers whole tiles.
   */
  function expandRect(model, rect) {
    let cur = { r0: rect.r0, c0: rect.c0, r1: rect.r1, c1: rect.c1 };
    const all = tiles(model);
    let changed = true;
    while (changed) {
      changed = false;
      for (const t of all) {
        const overlaps = t.r0 <= cur.r1 && t.r1 >= cur.r0 && t.c0 <= cur.c1 && t.c1 >= cur.c0;
        if (!overlaps) {
          continue;
        }
        const next = {
          r0: Math.min(cur.r0, t.r0),
          c0: Math.min(cur.c0, t.c0),
          r1: Math.max(cur.r1, t.r1),
          c1: Math.max(cur.c1, t.c1),
        };
        if (next.r0 !== cur.r0 || next.c0 !== cur.c0 || next.r1 !== cur.r1 || next.c1 !== cur.c1) {
          cur = next;
          changed = true;
        }
      }
    }
    return cur;
  }

  /**
   * Shared last step of every operation.
   *
   * The matrix holds tokens: a positive token is an old tile number, a
   * negative token is a brand-new tile, zero is an empty cell. Walks the
   * matrix in reading order, numbers tiles by first appearance and builds the
   * plan. absorbMap maps an old number to the old numbers merged into it.
   * Returns null when no tile is left.
   */
  function finish(matrix, absorbMap, removed) {
    const numbers = new Map();
    const planTiles = [];
    const rows = matrix.map((row) => row.map((token) => {
      if (token === 0) {
        return 0;
      }
      if (!numbers.has(token)) {
        numbers.set(token, planTiles.length + 1);
        const absorb = token > 0 && absorbMap[token] ? absorbMap[token].slice() : [];
        planTiles.push({
          from: token > 0 ? token : null,
          absorb: absorb.sort((a, b) => a - b),
        });
      }
      return numbers.get(token);
    }));
    if (planTiles.length === 0) {
      return null;
    }
    return {
      model: { rows },
      plan: {
        tiles: planTiles,
        removed: removed.slice().sort((a, b) => a - b),
      },
    };
  }

  /** Renumbers tiles 1..count in reading order of their top-left cells. */
  function canonical(model) {
    return finish(model.rows, {}, []).model;
  }

  /**
   * Merges every tile inside the expanded rect into the first tile met when
   * scanning the rect row by row. Empty cells in the rect are filled.
   */
  function merge(model, rect) {
    const r = expandRect(model, rect);
    const height = model.rows.length;
    const width = model.rows[0].length;
    if (r.r0 < 0 || r.c0 < 0 || r.r1 >= height || r.c1 >= width || r.r0 > r.r1 || r.c0 > r.c1) {
      return null;
    }
    const found = [];
    let empty = false;
    for (let y = r.r0; y <= r.r1; y++) {
      for (let x = r.c0; x <= r.c1; x++) {
        const n = model.rows[y][x];
        if (n === 0) {
          empty = true;
        }
        else if (!found.includes(n)) {
          found.push(n);
        }
      }
    }
    if (found.length === 0 || (found.length === 1 && !empty)) {
      return null;
    }
    const survivor = found[0];
    const matrix = cloneRows(model.rows);
    for (let y = r.r0; y <= r.r1; y++) {
      for (let x = r.c0; x <= r.c1; x++) {
        matrix[y][x] = survivor;
      }
    }
    return finish(matrix, { [survivor]: found.slice(1) }, []);
  }

  function findTile(model, n) {
    return tiles(model).find((t) => t.n === n) || null;
  }

  function canSplit(model, n) {
    const t = findTile(model, n);
    return t !== null && (t.r1 - t.r0 + 1) * (t.c1 - t.c0 + 1) > 1;
  }

  /** The top-left cell keeps the tile; every other cell becomes a new tile. */
  function split(model, n) {
    if (!canSplit(model, n)) {
      return null;
    }
    const t = findTile(model, n);
    const matrix = cloneRows(model.rows);
    let fresh = 0;
    for (let y = t.r0; y <= t.r1; y++) {
      for (let x = t.c0; x <= t.c1; x++) {
        if (y !== t.r0 || x !== t.c0) {
          matrix[y][x] = --fresh;
        }
      }
    }
    return finish(matrix, {}, []);
  }

  function addRow(model) {
    const width = model.rows[0].length;
    const matrix = cloneRows(model.rows);
    const row = [];
    for (let i = 1; i <= width; i++) {
      row.push(-i);
    }
    matrix.push(row);
    return finish(matrix, {}, []);
  }

  function addColumn(model) {
    if (model.rows[0].length >= MAX_COLUMNS) {
      return null;
    }
    const matrix = cloneRows(model.rows);
    matrix.forEach((row, i) => row.push(-(i + 1)));
    return finish(matrix, {}, []);
  }

  function removeRow(model, index) {
    if (model.rows.length <= 1 || index < 0 || index >= model.rows.length) {
      return null;
    }
    const removed = tiles(model)
      .filter((t) => t.r0 === index && t.r1 === index)
      .map((t) => t.n);
    const matrix = cloneRows(model.rows);
    matrix.splice(index, 1);
    return finish(matrix, {}, removed);
  }

  function removeColumn(model, index) {
    if (model.rows[0].length <= 1 || index < 0 || index >= model.rows[0].length) {
      return null;
    }
    const removed = tiles(model)
      .filter((t) => t.c0 === index && t.c1 === index)
      .map((t) => t.n);
    const matrix = cloneRows(model.rows);
    matrix.forEach((row) => row.splice(index, 1));
    return finish(matrix, {}, removed);
  }

  /**
   * Replaces the layout. New tile k continues old tile k in ascending order;
   * surplus old tiles are absorbed by the last new tile.
   */
  function applyPreset(model, areas) {
    const parsed = parse(areas);
    if (!parsed) {
      return null;
    }
    const target = canonical(parsed);
    const old = tiles(model).map((t) => t.n);
    const total = count(target);
    const matrix = target.rows.map((row) => row.map((k) => {
      if (k === 0) {
        return 0;
      }
      return k <= old.length ? old[k - 1] : -k;
    }));
    const absorbMap = {};
    if (old.length > total) {
      absorbMap[old[total - 1]] = old.slice(total);
    }
    return finish(matrix, absorbMap, []);
  }

  return {
    MAX_COLUMNS, DEFAULT, PRESETS,
    parse, serialize, isValid, tiles, count, expandRect, canonical,
    merge, canSplit, split, addRow, addColumn, removeRow, removeColumn,
    applyPreset,
  };
});
