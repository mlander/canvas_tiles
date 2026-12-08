/**
 * @file
 * Pure layout model for the Canvas Tiles grid editor. No DOM access.
 *
 * A layout string is a CSS grid-template-areas value: rows separated by " | ",
 * cells by a space, each cell a pool name c01..c24. Cells sharing a name form
 * one rectangular tile. Names identify content slots, so they are never
 * renumbered. Every function returns a new model; inputs are not mutated.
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

  const MAX_CELLS = 24;
  const MAX_COLUMNS = 12;
  const DEFAULT = 'c01 c02 | c03 c04';
  const NAME_PATTERN = /^c(0[1-9]|1[0-9]|2[0-4])$/;

  const POOL = [];
  for (let i = 1; i <= MAX_CELLS; i++) {
    POOL.push('c' + String(i).padStart(2, '0'));
  }

  const PRESETS = [
    { id: 'cols-2', label: '2 columns', areas: 'c01 c02' },
    { id: 'cols-3', label: '3 columns', areas: 'c01 c02 c03' },
    { id: 'cols-4', label: '4 columns', areas: 'c01 c02 c03 c04' },
    { id: 'grid-2x2', label: '2 x 2', areas: 'c01 c02 | c03 c04' },
    { id: 'wide-left', label: 'Wide left', areas: 'c01 c01 c02' },
    { id: 'wide-right', label: 'Wide right', areas: 'c01 c02 c02' },
    { id: 'tall-left', label: 'Tall left + 2', areas: 'c01 c02 | c01 c03' },
    { id: 'tall-right', label: '2 + tall right', areas: 'c01 c03 | c02 c03' },
    { id: 'header-3', label: 'Header + 3', areas: 'c01 c01 c01 | c02 c03 c04' },
    { id: 'bento', label: 'Bento', areas: 'c01 c01 c02 | c03 c04 c02' },
  ];

  const clone = (model) => ({ rows: model.rows.map((row) => row.slice()) });

  /** Parses a candidate string into rows, or returns null when invalid. */
  function parseStrict(str) {
    if (typeof str !== 'string' || str.trim() === '') {
      return null;
    }
    const rows = str.trim().split(/\s*\|\s*/).map((row) => row.split(/\s+/));
    const model = { rows };
    return isValid(model) ? model : null;
  }

  function parse(str) {
    return parseStrict(str) || parseStrict(DEFAULT);
  }

  function serialize(model) {
    return model.rows.map((row) => row.join(' ')).join(' | ');
  }

  function isValid(model) {
    const rows = model && model.rows;
    if (!Array.isArray(rows) || rows.length === 0) {
      return false;
    }
    const width = rows[0].length;
    if (width < 1 || width > MAX_COLUMNS) {
      return false;
    }
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== width) {
        return false;
      }
      if (!row.every((name) => NAME_PATTERN.test(name))) {
        return false;
      }
    }
    // Each name must fill its bounding box completely.
    return tilesOf(rows).every((t) => {
      for (let r = t.r0; r <= t.r1; r++) {
        for (let c = t.c0; c <= t.c1; c++) {
          if (rows[r][c] !== t.name) {
            return false;
          }
        }
      }
      return true;
    });
  }

  /** Bounding boxes per name; does not check that they are filled. */
  function tilesOf(rows) {
    const map = new Map();
    rows.forEach((row, r) => row.forEach((name, c) => {
      const t = map.get(name);
      if (!t) {
        map.set(name, { name, r0: r, c0: c, r1: r, c1: c });
      }
      else {
        t.r0 = Math.min(t.r0, r);
        t.c0 = Math.min(t.c0, c);
        t.r1 = Math.max(t.r1, r);
        t.c1 = Math.max(t.c1, c);
      }
    }));
    return Array.from(map.values()).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  function tiles(model) {
    return tilesOf(model.rows);
  }

  function usedNames(model) {
    return new Set([].concat(...model.rows));
  }

  function freeNames(model) {
    const used = usedNames(model);
    return POOL.filter((name) => !used.has(name));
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

  /** Merges every tile inside the expanded rect into its lowest name. */
  function merge(model, rect) {
    const r = expandRect(model, rect);
    const next = clone(model);
    let lowest = null;
    for (let y = r.r0; y <= r.r1; y++) {
      for (let x = r.c0; x <= r.c1; x++) {
        const name = model.rows[y][x];
        if (lowest === null || name < lowest) {
          lowest = name;
        }
      }
    }
    for (let y = r.r0; y <= r.r1; y++) {
      for (let x = r.c0; x <= r.c1; x++) {
        next.rows[y][x] = lowest;
      }
    }
    return next;
  }

  function findTile(model, name) {
    return tiles(model).find((t) => t.name === name) || null;
  }

  function canSplit(model, name) {
    const t = findTile(model, name);
    if (!t) {
      return false;
    }
    const cells = (t.r1 - t.r0 + 1) * (t.c1 - t.c0 + 1);
    return cells > 1 && freeNames(model).length >= cells - 1;
  }

  /** The top-left cell keeps the name; the rest take the lowest free names. */
  function split(model, name) {
    if (!canSplit(model, name)) {
      return null;
    }
    const t = findTile(model, name);
    const free = freeNames(model);
    const next = clone(model);
    let i = 0;
    for (let y = t.r0; y <= t.r1; y++) {
      for (let x = t.c0; x <= t.c1; x++) {
        if (y !== t.r0 || x !== t.c0) {
          next.rows[y][x] = free[i++];
        }
      }
    }
    return next;
  }

  function addRow(model) {
    const width = model.rows[0].length;
    const free = freeNames(model);
    if (free.length < width) {
      return null;
    }
    const next = clone(model);
    next.rows.push(free.slice(0, width));
    return next;
  }

  function addColumn(model) {
    const free = freeNames(model);
    if (model.rows[0].length >= MAX_COLUMNS || free.length < model.rows.length) {
      return null;
    }
    const next = clone(model);
    next.rows.forEach((row, i) => row.push(free[i]));
    return next;
  }

  function removeRow(model, r) {
    if (model.rows.length <= 1 || r < 0 || r >= model.rows.length) {
      return null;
    }
    const next = clone(model);
    next.rows.splice(r, 1);
    return next;
  }

  function removeColumn(model, c) {
    if (model.rows[0].length <= 1 || c < 0 || c >= model.rows[0].length) {
      return null;
    }
    const next = clone(model);
    next.rows.forEach((row) => row.splice(c, 1));
    return next;
  }

  return {
    MAX_CELLS, MAX_COLUMNS, DEFAULT, PRESETS,
    parse, serialize, isValid, tiles, freeNames, expandRect, merge,
    canSplit, split, addRow, addColumn, removeRow, removeColumn,
  };
});
