/**
 * @file
 * Pure layout model for the Canvas Tiles grid editor. No DOM access.
 *
 * An arrangement string is a CSS grid-template-areas value: rows separated by
 * " | ", cells by a space. Each cell is t<k> or "." for an empty cell. Tile
 * number k is the position of a child component in the slot, counted from
 * one, up to 9999. Cells sharing a number form one rectangular tile. Column
 * widths may follow after " / ", one whole number up to 9999 per column:
 * "t1 t1 t2 | t3 t4 t2 / 6 3 3". A width can carry a kind after a colon: fit
 * (as wide as its content), small, medium or large (a fixed width). The number
 * stays the nominal share: "t1 t2 t3 / 3:medium 6 3:fit".
 *
 * A layout string is the default arrangement, followed by one override per
 * breakpoint: "t1 t2 | t3 t4 @medium: 2 @small: t2 | t1 | t3 | t4". An
 * override is one of:
 * - a number from 1 to 12: the tiles follow each other in that many columns,
 *   with " reversed" after it the last tile first;
 * - "auto small", "auto medium" or "auto large": as many columns as fit at
 *   that least width;
 * - "swipe": one row to swipe through;
 * - an arrangement of the same tiles;
 * - "inherit": no change at this breakpoint.
 * Under the name "default", which stands for every width, only "auto" means
 * something; any other override there is dropped.
 *
 * Drupal\canvas_tiles\Layout reads the same strings the same way on the
 * server. The two share the cases in tests/fixtures/layouts.json.
 *
 * A model is { rows: number[][], cols?: number[], kinds?: string[],
 * heights?: string[] } holding the tile number of each cell, or 0 for an empty
 * cell, the column widths when they differ, the kind of each column (an empty
 * string for a share of the width) when any column has one, and the height of
 * each row (an empty string for as tall as its content) when any row has one.
 * Kinds always come with widths.
 * Operations return a change { model, plan }. The new model is always
 * canonical (tiles numbered in reading order). The plan tells the caller what
 * to do with the child components: plan.tiles[i] describes new tile i + 1
 * (the old tile it continues and the old tiles it absorbs), and plan.removed
 * lists old tiles whose child is deleted. Every function returns new data;
 * inputs are not mutated.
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
  // The name that stands for "at every width" where breakpoints are named.
  const ALWAYS = 'default';
  const DEFAULT = 't1 t2 | t3 t4';
  // The longest layout string that is read, as on the server.
  const MAX_LENGTH = 4000;
  const TOKEN_PATTERN = /^t[1-9][0-9]{0,3}$/;
  // A width may carry "fit" or the name of a fixed width, as on the server.
  const KIND_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
  const WIDTH_PATTERN = /^([1-9][0-9]{0,3})(?::([a-z][a-z0-9_]{0,31}))?$/;
  const COLUMNS_PATTERN = /^([1-9]|1[0-2])( reversed)?$/;
  // What a column can be besides a share of the width, where a grid names
  // no fixed widths of its own.
  const KINDS = ['fit', 'small', 'medium', 'large'];
  // The height of a row: a dot for as tall as its content, else a name.
  const HEIGHT_PATTERN = /^(\.|[a-z][a-z0-9_]{0,31})$/;
  // A row as tall as the tallest row marked this way.
  const EQUAL = 'equal';
  // A row as tall as its content, whatever the grid sets for its rows.
  const CONTENT = 'auto';
  // The shapes a row can give its tiles, as on the server.
  const ROW_SHAPES = ['square', 'landscape', 'wide'];
  // A name starts with a letter, so no name reads as a number.
  const NAME_PATTERN = /^([a-z][a-z0-9_]*):\s*(.+)$/;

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

  /** Column widths, or undefined when all columns are equally wide. */
  function tidyCols(cols) {
    return cols && cols.some((w) => w !== cols[0]) ? cols.slice() : undefined;
  }

  /** Column kinds, or undefined when every column is a share of the width. */
  function tidyKinds(cols, kinds) {
    return cols && kinds && kinds.some((k) => k !== '') ? kinds.slice() : undefined;
  }

  /** Row heights, or undefined when every row is as tall as its content. */
  function tidyHeights(rows, heights) {
    return heights && heights.length === rows.length && heights.some((k) => k !== '') ? heights.slice() : undefined;
  }

  /**
   * A model of the given rows, with column widths when they differ or when a
   * column has a kind, the kinds when there are any, and the row heights when
   * a row has one.
   */
  function build(rows, cols, kinds, heights) {
    const model = { rows };
    const types = tidyKinds(cols, kinds);
    const widths = types ? cols.slice() : tidyCols(cols);
    const tall = tidyHeights(rows, heights);
    if (widths) {
      model.cols = widths;
    }
    if (types) {
      model.kinds = types;
    }
    if (tall) {
      model.heights = tall;
    }
    return model;
  }

  /**
   * Gives a change the column widths, kinds and row heights that belong to its
   * new model.
   */
  function keep(change, cols, kinds, heights) {
    if (change) {
      change.model = build(change.model.rows, cols, kinds, heights);
    }
    return change;
  }

  /** The kinds without the one of a removed column. */
  function dropKind(kinds, index) {
    return kinds ? kinds.filter((_, i) => i !== index) : undefined;
  }

  /** Parses an arrangement string into a model; null when invalid. */
  function parse(str) {
    if (typeof str !== 'string' || str.trim() === '') {
      return null;
    }
    const parts = str.trim().split(/\s*\/\s*/);
    // After the rows: the column widths, which start with a digit, then the
    // row heights, which never do. Either may be left out.
    let widthText = null;
    let heightText = null;
    for (const part of parts.slice(1)) {
      const isWidths = /^[0-9]/.test(part);
      if (heightText !== null || (isWidths && widthText !== null)) {
        return null;
      }
      if (isWidths) {
        widthText = part;
      }
      else {
        heightText = part;
      }
    }
    const rows = [];
    for (const rowStr of parts[0].split(/\s*\|\s*/)) {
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
    let heights;
    if (heightText !== null) {
      const names = heightText.split(/\s+/);
      if (names.length !== rows.length || !names.every((name) => HEIGHT_PATTERN.test(name))) {
        return null;
      }
      heights = names.map((name) => (name === '.' ? '' : name));
    }
    if (widthText === null) {
      return build(rows, undefined, undefined, heights);
    }
    const tokens = widthText.split(/\s+/);
    if (tokens.length !== width || !tokens.every((w) => WIDTH_PATTERN.test(w))) {
      return null;
    }
    const matches = tokens.map((w) => WIDTH_PATTERN.exec(w));
    return build(rows, matches.map((m) => parseInt(m[1], 10)), matches.map((m) => m[2] || ''), heights);
  }

  function serialize(model) {
    const rows = model.rows
      .map((row) => row.map((n) => (n === 0 ? '.' : 't' + n)).join(' '))
      .join(' | ');
    const heights = model.heights ? ' / ' + model.heights.map((name) => name || '.').join(' ') : '';
    if (!model.cols) {
      return rows + heights;
    }
    const widths = model.cols.map((w, i) => (model.kinds && model.kinds[i] ? w + ':' + model.kinds[i] : String(w)));
    return rows + ' / ' + widths.join(' ') + heights;
  }

  /**
   * Parses a layout string; null when the default arrangement is invalid.
   *
   * @return {?{base: Object, overrides: Object<string, Object>}}
   *   Overrides are keyed by breakpoint name. Each is { kind: 'columns',
   *   columns }, { kind: 'custom', model } or { kind: 'inherit' }. An override
   *   that cannot be read is left out.
   */
  function parseLayout(str) {
    if (typeof str !== 'string' || str.length > MAX_LENGTH) {
      return null;
    }
    const parts = str.trim().split(/\s+@/);
    const base = parse(parts[0]);
    if (!base) {
      return null;
    }
    // Without a prototype, so a breakpoint can have any name, also one that
    // every object has, such as "constructor".
    const overrides = Object.create(null);
    parts.slice(1).forEach(function (part) {
      const match = NAME_PATTERN.exec(part.trim());
      if (!match) {
        return;
      }
      const value = match[2].trim();
      const columns = COLUMNS_PATTERN.exec(value);
      let override = null;
      if (value === 'inherit') {
        override = { kind: 'inherit' };
      }
      else if (value === 'swipe') {
        override = { kind: 'swipe' };
      }
      else if (/^auto (small|medium|large)$/.test(value)) {
        override = { kind: 'auto', size: value.slice(5) };
      }
      else if (columns) {
        override = { kind: 'columns', columns: parseInt(columns[1], 10) };
        if (columns[2]) {
          override.reversed = true;
        }
      }
      else {
        const model = parse(value);
        override = model ? { kind: 'custom', model } : null;
      }
      // At every width tiles either keep the arrangement or follow each
      // other in as many columns as fit; nothing else is offered there.
      if (override && (match[1] !== ALWAYS || override.kind === 'auto')) {
        overrides[match[1]] = override;
      }
    });
    return { base, overrides };
  }

  function serializeLayout(layout) {
    return Object.keys(layout.overrides).reduce(function (str, name) {
      const o = layout.overrides[name];
      let value = 'inherit';
      if (o.kind === 'columns') {
        value = String(o.columns) + (o.reversed ? ' reversed' : '');
      }
      else if (o.kind === 'custom') {
        value = serialize(o.model);
      }
      else if (o.kind === 'auto') {
        value = 'auto ' + o.size;
      }
      else if (o.kind === 'swipe') {
        value = 'swipe';
      }
      return str + ' @' + name + ': ' + value;
    }, serialize(layout.base));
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
    return build(finish(model.rows, {}, []).model.rows, model.cols, model.kinds, model.heights);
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
    return keep(finish(matrix, { [survivor]: found.slice(1) }, []), model.cols, model.kinds, model.heights);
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
    return keep(finish(matrix, {}, []), model.cols, model.kinds, model.heights);
  }

  function addRow(model) {
    const width = model.rows[0].length;
    const matrix = cloneRows(model.rows);
    const row = [];
    for (let i = 1; i <= width; i++) {
      row.push(-i);
    }
    matrix.push(row);
    // Where every row has the same height, the new row takes it too.
    const heights = model.heights
      && model.heights.concat(model.heights.every((name) => name === model.heights[0]) ? model.heights[0] : '');
    return keep(finish(matrix, {}, []), model.cols, model.kinds, heights);
  }

  function addColumn(model, least) {
    if (model.rows[0].length >= MAX_COLUMNS) {
      return null;
    }
    const matrix = cloneRows(model.rows);
    matrix.forEach((row, i) => row.push(-(i + 1)));
    const next = widen(model.cols, least, model.kinds);
    return keep(finish(matrix, {}, []), next, model.kinds ? model.kinds.concat('') : undefined, model.heights);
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
    const heights = model.heights && model.heights.filter((_, i) => i !== index);
    return keep(finish(matrix, {}, removed), model.cols, model.kinds, heights);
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
    return keep(finish(matrix, {}, removed), narrow(model.cols, index), dropKind(model.kinds, index), model.heights);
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
    return keep(finish(matrix, absorbMap, []), target.cols, target.kinds, target.heights);
  }

  /** Exchanges the places of two tiles. */
  function swap(model, a, b) {
    if (a === b || !findTile(model, a) || !findTile(model, b)) {
      return null;
    }
    const matrix = model.rows.map((row) => row.map((n) => {
      if (n === a) {
        return b;
      }
      return n === b ? a : n;
    }));
    return keep(finish(matrix, {}, []), model.cols, model.kinds, model.heights);
  }

  /* ---- Column widths --------------------------------------------------- */

  /**
   * Widths for a column added at the end: half of the widest column. When
   * columns have kinds the widths stay, so the new column gets the least width.
   */
  function widen(cols, least, kinds) {
    if (!cols) {
      return undefined;
    }
    // Only a share of the width can give some of it away: the number of a
    // column that is fixed or as wide as its content is not its width.
    const shares = cols.map((width, i) => (kinds && kinds[i] ? 0 : width));
    const widest = shares.lastIndexOf(Math.max.apply(null, shares));
    const taken = Math.floor(shares[widest] / 2);
    // No column wide enough to halve: back to equal widths, or with kinds,
    // which need the widths, the least width for the new column.
    if (taken < (least || 1)) {
      return kinds ? cols.concat(least || 1) : undefined;
    }
    const next = cols.slice();
    next[widest] -= taken;
    next.push(taken);
    return next;
  }

  /** Widths after a column is removed: its neighbor takes the width. */
  function narrow(cols, index) {
    if (!cols) {
      return undefined;
    }
    const next = cols.slice();
    next[index > 0 ? index - 1 : 1] += next[index];
    next.splice(index, 1);
    return next;
  }

  /** Splits a number of units over columns as evenly as whole numbers allow. */
  function spread(units, width) {
    if (units < width) {
      return null;
    }
    const share = Math.floor(units / width);
    const rest = units % width;
    return Array.from({ length: width }, (_, i) => share + (i < rest ? 1 : 0));
  }

  /** The relative width of every column. */
  function shares(model) {
    return model.cols ? model.cols.slice() : model.rows[0].map(() => 1);
  }

  /**
   * Moves the border between column index and the next one by delta units.
   *
   * Equal columns first get whole units out of the given total. No column
   * gets narrower than the least width, one unit when none is given. Returns
   * the new model, or null when nothing changes.
   */
  function resizeColumn(model, index, delta, units, least) {
    const width = model.rows[0].length;
    if (index < 0 || index >= width - 1 || !delta) {
      return null;
    }
    // Only shares of the width can be traded.
    if (model.kinds && (model.kinds[index] || model.kinds[index + 1])) {
      return null;
    }
    const cols = model.cols ? model.cols.slice() : spread(units, width);
    if (!cols) {
      return null;
    }
    const low = least || 1;
    const pair = cols[index] + cols[index + 1];
    // Two columns too narrow to both reach the least width stay as they are.
    if (pair < 2 * low) {
      return null;
    }
    const left = Math.max(low, Math.min(pair - low, cols[index] + delta));
    if (left === cols[index]) {
      return null;
    }
    cols[index] = left;
    cols[index + 1] = pair - left;
    return build(cloneRows(model.rows), cols, model.kinds, model.heights);
  }

  /** The same arrangement with equally wide columns. */
  function equalColumns(model) {
    return build(cloneRows(model.rows), undefined, undefined, model.heights);
  }

  /** The height of every row; an empty string for as tall as its content. */
  function rowHeights(model) {
    return model.heights ? model.heights.slice() : model.rows.map(() => '');
  }

  /**
   * Gives one row a height, or an empty string for as tall as its content.
   *
   * Returns the new model, or null when the row is unknown, the height is not
   * a name or nothing changes.
   */
  function setRowHeight(model, index, height) {
    const count = model.rows.length;
    if (!Number.isInteger(index) || index < 0 || index >= count || (height !== '' && !KIND_PATTERN.test(height))) {
      return null;
    }
    const next = rowHeights(model);
    if (next[index] === height) {
      return null;
    }
    next[index] = height;
    return build(cloneRows(model.rows), model.cols, model.kinds, next);
  }

  /**
   * Gives every row the same height: "equal" for as tall as the tallest row,
   * or an empty string for as tall as its content. Null when nothing changes.
   */
  function setRowHeights(model, height) {
    if (rowHeights(model).every((name) => name === height)) {
      return null;
    }
    return build(cloneRows(model.rows), model.cols, model.kinds, model.rows.map(() => height));
  }

  /** The kind of every column; an empty string for a share of the width. */
  function kinds(model) {
    return model.kinds ? model.kinds.slice() : model.rows[0].map(() => '');
  }

  /**
   * Gives one column a kind, or an empty string to make it a share again.
   *
   * Equal columns first get whole units out of the given total. Returns the
   * new model, or null when the column is unknown, the kind is not a name or
   * nothing changes.
   */
  function setColumnKind(model, index, kind, units) {
    const width = model.rows[0].length;
    if (!Number.isInteger(index) || index < 0 || index >= width || (kind !== '' && !KIND_PATTERN.test(kind))) {
      return null;
    }
    const next = kinds(model);
    if (next[index] === kind) {
      return null;
    }
    const cols = model.cols ? model.cols.slice() : spread(units, width);
    if (!cols) {
      return null;
    }
    next[index] = kind;
    return build(cloneRows(model.rows), cols, next, model.heights);
  }

  /* ---- Breakpoint overrides -------------------------------------------- */

  /** Single empty cells, shaped like tiles with number 0. */
  function emptyCells(model) {
    const cells = [];
    model.rows.forEach((row, r) => row.forEach((n, c) => {
      if (n === 0) {
        cells.push({ n: 0, r0: r, c0: c, r1: r, c1: c });
      }
    }));
    return cells;
  }

  /** Drops rows and columns that hold no tile; null when no tile is left. */
  function tidy(model) {
    const filled = (row) => row.some((n) => n !== 0);
    let rows = model.rows.filter(filled);
    if (!rows.length) {
      return null;
    }
    const heights = model.heights && model.heights.filter((_, i) => filled(model.rows[i]));
    let cols = model.cols;
    let types = model.kinds;
    for (let c = rows[0].length - 1; c >= 0 && rows[0].length > 1; c--) {
      if (rows.every((row) => row[c] === 0)) {
        rows = rows.map((row) => row.filter((_, i) => i !== c));
        cols = narrow(cols, c);
        types = dropKind(types, c);
      }
    }
    return build(rows, cols, types, heights);
  }

  /**
   * Carries an override arrangement over a change of the default arrangement.
   *
   * Tiles keep their place under their new number. A tile that no longer
   * exists leaves its cells empty. Returns null when no tile is left.
   */
  function remap(model, plan) {
    const numbers = {};
    plan.tiles.forEach((t, i) => {
      if (t.from) {
        numbers[t.from] = i + 1;
      }
    });
    const rows = model.rows.map((row) => row.map((n) => numbers[n] || 0));
    return tidy(build(rows, model.cols, model.kinds, model.heights));
  }

  /** Applies a change of the default arrangement to a whole layout. */
  function applyBase(layout, change) {
    const overrides = Object.create(null);
    Object.keys(layout.overrides).forEach(function (name) {
      const o = layout.overrides[name];
      if (o.kind !== 'custom') {
        overrides[name] = o;
        return;
      }
      const model = remap(o.model, change.plan);
      if (model) {
        overrides[name] = { kind: 'custom', model };
      }
    });
    return { base: change.model, overrides };
  }

  /** Gives a tile the first empty cell, or a new row of its own. */
  function seat(model, n) {
    const rows = cloneRows(model.rows);
    for (const row of rows) {
      const free = row.indexOf(0);
      if (free !== -1) {
        row[free] = n;
        return build(rows, model.cols, model.kinds, model.heights);
      }
    }
    rows.push(rows[0].map(() => n));
    return build(rows, model.cols, model.kinds, model.heights && model.heights.concat(''));
  }

  /**
   * Brings a layout in line with a tile list that changed outside the editor.
   *
   * @param {{base: Object, overrides: Object}} layout
   *   The layout before the change.
   * @param {Array<?number>} froms
   *   Per tile of the new list, in order: the number it had before, or null
   *   for a tile that is new.
   *
   * @return {?{base: Object, overrides: Object}}
   *   The layout in which every remaining tile kept its cells, the cells of
   *   a deleted tile are empty and every new tile has a place. Null when no
   *   tile of the old layout is left.
   */
  function follow(layout, froms) {
    const plan = { tiles: froms.map((from) => ({ from, absorb: [] })), removed: [] };
    let base = remap(layout.base, plan);
    if (!base) {
      return null;
    }
    const placed = new Set(tiles(base).map((t) => t.n));
    froms.forEach((_, i) => {
      if (!placed.has(i + 1)) {
        base = seat(base, i + 1);
      }
    });
    return applyBase(layout, { model: base, plan });
  }

  /** Tile numbers up to total that an arrangement does not place. */
  function unplaced(model, total) {
    const placed = new Set(tiles(model).map((t) => t.n));
    const free = [];
    for (let n = 1; n <= total; n++) {
      if (!placed.has(n)) {
        free.push(n);
      }
    }
    return free;
  }

  /**
   * Turns a change made to an override arrangement back into tile numbers.
   *
   * An override arranges tiles that already exist, so it never creates or
   * deletes one. A place the change left without a tile takes the lowest tile
   * that has no place, or stays empty. Returns the new arrangement, or null
   * when it would hold no tile.
   */
  function place(change, total) {
    if (!change) {
      return null;
    }
    const kept = new Set(change.plan.tiles.map((t) => t.from).filter((n) => n));
    const free = [];
    for (let n = 1; n <= total; n++) {
      if (!kept.has(n)) {
        free.push(n);
      }
    }
    const numbers = change.plan.tiles.map((t) => t.from || free.shift() || 0);
    const rows = change.model.rows.map((row) => row.map((k) => (k === 0 ? 0 : numbers[k - 1])));
    return rows.some((row) => row.some((n) => n !== 0))
      ? build(rows, change.model.cols, change.model.kinds, change.model.heights)
      : null;
  }

  /**
   * Tells which old tile each child of a changed list of children continues.
   *
   * @param {string[]} oldIds
   *   The IDs of the children before, in order: child k was tile k.
   * @param {string[]} newIds
   *   The IDs of the children now.
   *
   * @return {Array<?number>}
   *   Per child now, the number of the old tile it continues. A child that is
   *   new takes over the tile that stood in its position when that tile is
   *   gone, so replacing a component in place keeps the tile; else null.
   */
  function fromsOf(oldIds, newIds) {
    const numbers = new Map(oldIds.map((id, i) => [id, i + 1]));
    const kept = new Set(newIds.filter((id) => numbers.has(id)));
    return newIds.map(function (id, i) {
      if (numbers.has(id)) {
        return numbers.get(id);
      }
      return i < oldIds.length && !kept.has(oldIds[i]) ? i + 1 : null;
    });
  }

  /**
   * Tiles 1..total in rows of the given number of columns: in order, or with
   * the last tile first when reversed.
   */
  function flow(total, columns, reversed) {
    const rows = [];
    for (let n = 1; n <= total; n += columns) {
      rows.push(Array.from({ length: columns }, function (_, i) {
        if (n + i > total) {
          return 0;
        }
        return reversed ? total + 1 - (n + i) : n + i;
      }));
    }
    return { rows };
  }

  /** True when tiles do not appear in the order of their numbers. */
  function orderDiffers(model) {
    const seen = tiles(model)
      .slice()
      .sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0)
      .map((t) => t.n);
    return seen.some((n, i) => i > 0 && n < seen[i - 1]);
  }

  /**
   * Says in plain words when a breakpoint applies.
   *
   * Widths are said in whole pixels: a theme often writes 959.98px to stop
   * just short of 960px, and rem or em where an editor thinks in pixels (one
   * of either is counted as 16 pixels, and the width as written follows in
   * brackets).
   *
   * @param {{mediaQuery: string, measure: string}} point
   *   A breakpoint. A condition on a width is measured on the grid itself.
   *
   * @return {string}
   *   A clause such as "When the grid is narrower than 960px".
   */
  function describeBreakpoint(point) {
    const query = String(point.mediaQuery || '').replace(/^(only\s+)?(all|screen)\s+and\s+/i, '').trim();
    if (point.measure !== 'grid') {
      return 'When the window matches ' + query + '';
    }
    const find = (side) => {
      const match = new RegExp('\\(\\s*' + side + '-width\\s*:\\s*([^)]+?)\\s*\\)', 'i').exec(query);
      return match ? match[1] : null;
    };
    const pixels = (length) => {
      const match = /^([0-9]*\.?[0-9]+)(px|rem|em)$/i.exec(length);
      return match ? parseFloat(match[1]) * (match[2].toLowerCase() === 'px' ? 1 : 16) : null;
    };
    const whole = (length) => {
      const px = pixels(length);
      return px === null || Math.abs(px - Math.round(px)) < 0.001;
    };
    // A width the theme gives in rem or em is also shown as written: the
    // pixels are right only where one of them is 16 pixels.
    const say = (length, round) => {
      if (pixels(length) === null) {
        return length;
      }
      return round(pixels(length)) + 'px' + (/px$/i.test(length) ? '' : ' (' + length + ')');
    };
    const max = find('max');
    const min = find('min');
    if (min && max) {
      return 'When the grid is between ' + say(min, Math.round) + ' and ' + say(max, Math.round) + ' wide';
    }
    if (max) {
      return whole(max)
        ? 'When the grid is ' + say(max, Math.round) + ' wide or narrower'
        : 'When the grid is narrower than ' + say(max, Math.ceil) + '';
    }
    if (min) {
      return whole(min)
        ? 'When the grid is ' + say(min, Math.round) + ' wide or wider'
        : 'When the grid is wider than ' + say(min, Math.floor) + '';
    }
    return 'When the grid matches ' + query + '';
  }

  return {
    MAX_COLUMNS, MAX_LENGTH, ALWAYS, DEFAULT, PRESETS,
    parse, serialize, parseLayout, serializeLayout, isValid, tiles, count,
    expandRect, canonical, emptyCells,
    merge, canSplit, split, addRow, addColumn, removeRow, removeColumn,
    applyPreset, swap,
    shares, resizeColumn, equalColumns, kinds, setColumnKind, COLUMN_KINDS: KINDS,
    rowHeights, setRowHeight, setRowHeights, EQUAL, CONTENT, ROW_SHAPES,
    applyBase, remap, place, unplaced, flow, orderDiffers, follow, fromsOf,
    describeBreakpoint,
  };
});
