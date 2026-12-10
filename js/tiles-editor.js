/**
 * @file
 * Visual grid editor for the Canvas Tiles layout input.
 *
 * Wraps Canvas' 'drupal-canvas-input' React component. Inputs carrying the
 * data-canvas-tiles-areas attribute get a grid editor; every other input
 * renders unchanged.
 *
 * A Tiles grid has one slot. The component in position k of that slot is tile
 * k. An edit therefore changes two things together: the layout string of the
 * grid and its list of child tiles. Both are written in one update of the
 * Canvas store, which Canvas publishes on drupalSettings.canvas for
 * extensions. One update means one preview refresh and one undo step.
 *
 * A tile is any component declared as one (see CanvasTilesHooks). The module
 * ships a plain Tile; a theme can add tiles with settings of their own, such
 * as a background or padding.
 */
(function () {
  'use strict';

  const ATTR = 'data-canvas-tiles-areas';
  const WRAPPED_FLAG = '__canvasTilesWrapped';
  const BUILT_IN = 'sdc.canvas_tiles.tile';
  const POLL_MS = 50;
  const GIVE_UP_MS = 60000;
  const RESELECT_MS = 50;

  function ready() {
    return window.React && window.Redux && window.Drupal
      && window.Drupal.JSXComponents
      && window.Drupal.JSXComponents['drupal-canvas-input'];
  }

  const started = Date.now();
  const timer = setInterval(function () {
    if (ready()) {
      clearInterval(timer);
      install();
    }
    else if (Date.now() - started > GIVE_UP_MS) {
      clearInterval(timer);
    }
  }, POLL_MS);

  function install() {
    const map = window.Drupal.JSXComponents;
    if (map[WRAPPED_FLAG]) {
      return;
    }
    map[WRAPPED_FLAG] = true;

    const React = window.React;
    const h = React.createElement;
    const Model = window.CanvasTilesModel;
    const Original = map['drupal-canvas-input'];

    // Without the model there is nothing to edit with; leave the input as is.
    if (!Model) {
      return;
    }

    // Grids already filled with tiles once in this page session. A grid is
    // filled a single time, so undoing the fill does not trigger it again.
    const filled = new Set();
    // Selection to show again after Canvas rebuilds the form.
    let restore = null;

    /* ---- Canvas store access ------------------------------------------ */

    /** The store and helpers Canvas publishes for extensions, or null. */
    function canvasApi() {
      const canvas = window.drupalSettings && window.drupalSettings.canvas;
      const usable = canvas && canvas.store && canvas.componentSelectionUtils
        && typeof canvas.componentSelectionUtils.setSelectedComponent === 'function';
      return usable ? canvas : null;
    }

    function present(state) {
      return state.layoutModel.present;
    }

    function selectedUuid(state) {
      const items = state.ui && state.ui.selection && state.ui.selection.items;
      return items && items.length ? items[items.length - 1] : null;
    }

    function findNode(nodes, uuid) {
      for (const node of nodes || []) {
        if (node.uuid === uuid) {
          return node;
        }
        const found = findNode(node.components, uuid) || findNode(node.slots, uuid);
        if (found) {
          return found;
        }
      }
      return null;
    }

    /**
     * Components declared as a tile, keyed by Canvas component ID.
     *
     * @return {Object<string, {label: string, slot: string, default: boolean}>}
     */
    function tileTypes() {
      const settings = window.drupalSettings && window.drupalSettings.canvasTiles;
      const declared = (settings && settings.tiles) || {};
      if (Object.keys(declared).length) {
        return declared;
      }
      const fallback = {};
      fallback[BUILT_IN] = { label: 'Tile', slot: 'content', default: false };
      return fallback;
    }

    function typeOf(node) {
      return String(node.type).split('@')[0];
    }

    function isTile(node) {
      return !!tileTypes()[typeOf(node)] && !!node.slots && node.slots.length > 0;
    }

    /** The slot of a tile that takes its content. */
    function tileSlot(node) {
      const name = tileTypes()[typeOf(node)].slot;
      return node.slots.find((slot) => slot.name === name) || node.slots[0];
    }

    /** Everything a tile holds, the content slot first. */
    function contentOf(node) {
      const main = tileSlot(node);
      return node.slots.reduce(
        (list, slot) => (slot === main ? list : list.concat(slot.components)),
        main.components.slice()
      );
    }

    function isEmptyTile(node) {
      return isTile(node) && node.slots.every((slot) => slot.components.length === 0);
    }

    /** The components Canvas offers, keyed by component ID. */
    function components(state) {
      const query = state.componentAndLayoutApi
        && state.componentAndLayoutApi.queries['getComponents(undefined)'];
      return (query && query.data) || {};
    }

    /** Tile types the editor can create: declared, and offered by Canvas. */
    function offeredTypes(state) {
      const all = components(state);
      return Object.keys(tileTypes()).filter((id) => all[id]);
    }

    function hasSettings(component) {
      return !!component && Object.keys(component.propSources || {}).length > 0;
    }

    /** The tile type of a new grid. */
    function defaultType(state) {
      const types = tileTypes();
      const ids = offeredTypes(state);
      return ids.find((id) => id !== BUILT_IN && types[id].default)
        || (ids.indexOf(BUILT_IN) !== -1 ? BUILT_IN : ids[0])
        || null;
    }

    /** The type new tiles of a grid get: its most used one, or the default. */
    function preferredType(kids, state) {
      const offered = offeredTypes(state);
      const counts = {};
      let best = null;
      kids.forEach(function (kid) {
        const id = typeOf(kid);
        if (isTile(kid) && offered.indexOf(id) !== -1) {
          counts[id] = (counts[id] || 0) + 1;
          if (!best || counts[id] > counts[best]) {
            best = id;
          }
        }
      });
      return best || defaultType(state);
    }

    /** What the editor needs to know about one grid, as a comparable string. */
    function snapshot(state, uuid) {
      const layer = present(state);
      const node = uuid && findNode(layer.layout, uuid);
      const data = uuid && layer.model[uuid];
      if (!node || !node.slots || !node.slots.length || !data) {
        return '';
      }
      const kids = node.slots[0].components;
      return JSON.stringify([
        data.resolved.areas || '',
        kids.map((kid) => (isEmptyTile(kid) ? '0' : '1')).join(''),
        kids.map((kid) => (isTile(kid) ? typeOf(kid) : '')),
      ]);
    }

    /** Default settings of a new component, built the way Canvas builds them. */
    function initialModel(component) {
      const sources = component.propSources;
      if (!sources) {
        return { resolved: {} };
      }
      const data = { resolved: {}, source: {} };
      Object.keys(sources).forEach(function (name) {
        const prop = sources[name];
        const defaults = prop.default_values || {};
        data.resolved[name] = defaults.resolved || [];
        data.source[name] = {
          expression: prop.expression,
          sourceType: prop.sourceType,
          value: defaults.source || [],
          sourceTypeSettings: prop.sourceTypeSettings || undefined,
        };
      });
      return data;
    }

    /**
     * Creates an empty tile.
     *
     * @param {string} id
     *   Component ID of the tile type.
     * @param {{all: Object, models: Object}} ctx
     *   The offered components and the component settings being edited.
     * @param {Object} [like]
     *   A tile of the same type whose settings the new tile copies.
     */
    function newTile(id, ctx, like) {
      const component = ctx.all[id];
      const uuid = window.crypto.randomUUID();
      const names = Object.keys((component.metadata && component.metadata.slots) || {});
      const copy = like && typeOf(like) === id && ctx.models[like.uuid];
      ctx.models[uuid] = copy ? JSON.parse(JSON.stringify(copy)) : initialModel(component);
      return {
        uuid,
        nodeType: 'component',
        type: component.id + '@' + component.version,
        slots: names.map((name) => ({
          id: uuid + '/' + name, name, nodeType: 'slot', components: [],
        })),
      };
    }

    function dropModels(node, models) {
      delete models[node.uuid];
      (node.slots || []).forEach((slot) => slot.components.forEach((kid) => dropModels(kid, models)));
    }

    /**
     * Rebuilds the child list of a grid from a plan of the layout model.
     *
     * New tiles first take children that had no place in the old layout, then
     * empty tiles are created: of the type and with the settings of ctx.like
     * when given, else of the type ctx.type. Content of an absorbed tile
     * moves into the tile that absorbs it, so merging never discards content.
     */
    function applyPlan(kids, plan, ctx) {
      const models = ctx.models;
      const create = () => (ctx.like ? newTile(typeOf(ctx.like), ctx, ctx.like) : newTile(ctx.type, ctx));
      const used = new Set();
      plan.tiles.forEach((t) => {
        if (t.from) {
          used.add(t.from);
        }
        t.absorb.forEach((n) => used.add(n));
      });
      plan.removed.forEach((n) => used.add(n));
      const spare = kids.filter((kid, i) => !used.has(i + 1));

      const absorb = function (target, source) {
        const content = isTile(source) ? contentOf(source) : [source];
        if (isTile(source)) {
          delete models[source.uuid];
        }
        if (!content.length) {
          return target;
        }
        let holder = target;
        if (!isTile(holder)) {
          holder = newTile(ctx.type, ctx);
          tileSlot(holder).components.push(target);
        }
        content.forEach((item) => tileSlot(holder).components.push(item));
        return holder;
      };

      const next = plan.tiles.map(function (t) {
        let node = (t.from && kids[t.from - 1]) || spare.shift() || create();
        t.absorb.forEach(function (n) {
          if (kids[n - 1]) {
            node = absorb(node, kids[n - 1]);
          }
        });
        return node;
      });
      plan.removed.forEach(function (n) {
        if (kids[n - 1]) {
          dropModels(kids[n - 1], models);
        }
      });
      return next.concat(spare);
    }

    /**
     * Turns the tiles with the given numbers into tiles of another type.
     *
     * The content stays; the settings start from the defaults of the new type.
     */
    function retype(kids, numbers, id, ctx) {
      return kids.map(function (kid, i) {
        if (numbers.indexOf(i + 1) === -1 || typeOf(kid) === id) {
          return kid;
        }
        const tile = newTile(id, ctx);
        const content = isTile(kid) ? contentOf(kid) : [kid];
        if (isTile(kid)) {
          delete ctx.models[kid.uuid];
        }
        content.forEach((item) => tileSlot(tile).components.push(item));
        return tile;
      });
    }

    /** A change that keeps the layout and only repairs the child list. */
    function keepLayout(model) {
      const numbers = Model.tiles(model).map((t) => t.n);
      const canonical = Model.canonical(model);
      return {
        model: canonical,
        plan: { tiles: numbers.map((n) => ({ from: n, absorb: [] })), removed: [] },
      };
    }

    /**
     * Writes a change to the Canvas store.
     *
     * @param {string} uuid
     *   The grid.
     * @param {{model: Object, plan: Object}} change
     *   The new layout and how its tiles follow from the old ones.
     * @param {{like: ?number, retype: ?{numbers: number[], id: string}}} [opts]
     *   like: number of the tile that new tiles copy. retype: tiles to turn
     *   into another type.
     *
     * @return {boolean}
     *   FALSE when Canvas did not offer what is needed.
     */
    function write(uuid, change, opts) {
      const api = canvasApi();
      if (!api) {
        return false;
      }
      const state = api.store.getState();
      const all = components(state);
      const layer = present(state);
      const layout = JSON.parse(JSON.stringify(layer.layout));
      const models = JSON.parse(JSON.stringify(layer.model));
      const node = findNode(layout, uuid);
      if (!node || !node.slots || !node.slots.length || !models[uuid]) {
        return false;
      }
      const slot = node.slots[0];
      const ctx = { all, models, type: preferredType(slot.components, state), like: null };
      if (!ctx.type) {
        return false;
      }
      const like = opts && opts.like ? slot.components[opts.like - 1] : null;
      if (like && isTile(like) && all[typeOf(like)]) {
        ctx.like = like;
      }
      let kids = applyPlan(slot.components, change.plan, ctx);
      if (opts && opts.retype && all[opts.retype.id]) {
        kids = retype(kids, opts.retype.numbers, opts.retype.id, ctx);
      }
      slot.components = kids;
      const areas = Model.serialize(change.model);
      models[uuid].resolved = Object.assign({}, models[uuid].resolved, { areas });
      // Canvas keeps a copy of a plain value on the prop source, and builds
      // the settings form from that copy.
      const source = models[uuid].source;
      if (source && source.areas) {
        source.areas = Object.assign({}, source.areas, { value: areas });
      }
      api.store.dispatch({
        type: 'layoutModel/setLayoutModel',
        payload: { layout, model: models, updatePreview: true },
      });
      // Canvas rebuilds the settings form when the selection changes. Select
      // the grid again so the form holds the values just written.
      const select = api.componentSelectionUtils.setSelectedComponent;
      select(null);
      setTimeout(() => select(uuid), RESELECT_MS);
      return true;
    }

    /* ---- Field ---------------------------------------------------------- */

    function TilesField(props) {
      const api = canvasApi();
      // Hooks must run in the same order on every render, so the store hooks
      // live in a child that is only rendered when the store exists.
      if (!api) {
        return h(Original, props);
      }
      return h(ConnectedField, { inputProps: props, api });
    }

    function ConnectedField({ inputProps, api }) {
      const uuid = React.useRef(selectedUuid(api.store.getState())).current;
      const snap = window.Redux.useSelector((state) => snapshot(state, uuid));
      // Not a grid the store knows about: show the plain input.
      if (!snap) {
        return h(Original, inputProps);
      }
      const parts = JSON.parse(snap);
      return h('div', { className: 'canvas-tiles-editor' },
        h('div', { className: 'canvas-tiles-editor__native' }, h(Original, inputProps)),
        h(GridEditor, { api, uuid, value: parts[0], kids: parts[1], types: parts[2] })
      );
    }

    /* ---- Grid editor ---------------------------------------------------- */

    function areaName(n) {
      return n ? 't' + n : '.';
    }

    function areasOf(model) {
      return model.rows.map((row) => '"' + row.map(areaName).join(' ') + '"').join(' ');
    }

    function Preset({ preset, pressed, onPick }) {
      const model = Model.parse(preset.areas);
      return h('button', {
        type: 'button',
        className: 'canvas-tiles-editor__preset',
        'aria-label': preset.label,
        'aria-pressed': pressed,
        title: preset.label,
        onClick: () => onPick(preset.areas),
        style: {
          gridTemplateAreas: areasOf(model),
          gridTemplateColumns: 'repeat(' + model.rows[0].length + ', 1fr)',
          gridTemplateRows: 'repeat(' + model.rows.length + ', 1fr)',
        },
      }, Model.tiles(model).map((t) => h('span', { key: t.n, style: { gridArea: areaName(t.n) } })));
    }

    function inRect(t, rect) {
      return rect && t.r0 >= rect.r0 && t.r1 <= rect.r1 && t.c0 >= rect.c0 && t.c1 <= rect.c1;
    }

    function union(a, b) {
      return {
        r0: Math.min(a.r0, b.r0), c0: Math.min(a.c0, b.c0),
        r1: Math.max(a.r1, b.r1), c1: Math.max(a.c1, b.c1),
      };
    }

    function GridEditor({ api, uuid, value, kids, types }) {
      const model = Model.parse(value) || Model.parse(Model.DEFAULT);
      const tiles = Model.tiles(model);
      const rowCount = model.rows.length;
      const colCount = model.rows[0].length;
      const lastNumber = tiles.reduce((max, t) => Math.max(max, t.n), 0);
      const missing = tiles.filter((t) => t.n > kids.length).length;
      const extra = Math.max(0, kids.length - lastNumber);

      const [sel, setSel] = React.useState(function () {
        const kept = restore && restore.uuid === uuid ? restore.rect : null;
        restore = null;
        return kept;
      });
      const anchor = React.useRef(null);
      const dragging = React.useRef(false);

      // Drop a selection that no longer fits the grid (e.g. after undo).
      const rect = sel && sel.r1 < rowCount && sel.c1 < colCount ? Model.expandRect(model, sel) : null;
      const selected = rect ? tiles.filter((t) => inRect(t, rect)) : [];

      const modelRef = React.useRef(model);
      modelRef.current = model;

      // A grid that was just placed has a layout but no tiles yet.
      React.useEffect(function () {
        if (kids.length === 0 && !filled.has(uuid)) {
          filled.add(uuid);
          if (!write(uuid, keepLayout(modelRef.current))) {
            filled.delete(uuid);
          }
        }
      }, [uuid, kids]);

      // End a drag wherever the pointer is released.
      React.useEffect(function () {
        const stop = () => { dragging.current = false; };
        window.addEventListener('pointerup', stop);
        window.addEventListener('pointercancel', stop);
        return function () {
          window.removeEventListener('pointerup', stop);
          window.removeEventListener('pointercancel', stop);
        };
      }, []);

      const commit = (change, nextSel, opts) => {
        if (!change) {
          return;
        }
        restore = nextSel ? { uuid, rect: nextSel } : null;
        setSel(nextSel || null);
        write(uuid, change, opts);
      };

      const tileAt = (name) => tiles.find((t) => areaName(t.n) === name);
      const extendTo = (t) => {
        if (anchor.current) {
          setSel(Model.expandRect(modelRef.current, union(anchor.current, t)));
        }
      };
      const pick = (t, e) => {
        if (e.shiftKey && rect) {
          anchor.current = rect;
          extendTo(t);
        }
        else {
          anchor.current = { r0: t.r0, c0: t.c0, r1: t.r1, c1: t.c1 };
          setSel(anchor.current);
        }
      };

      const onPointerDown = (t) => (e) => {
        if (e.button !== undefined && e.button !== 0) {
          return;
        }
        // Touch pointers are captured by the first target, which would stop
        // pointerenter on other tiles; release so the drag can cross tiles.
        if (e.target.hasPointerCapture && e.target.hasPointerCapture(e.pointerId)) {
          e.target.releasePointerCapture(e.pointerId);
        }
        pick(t, e);
        dragging.current = true;
      };

      const onPointerEnter = (t) => () => {
        if (dragging.current) {
          extendTo(t);
        }
      };

      // pointerenter is unreliable while touch input is captured, so resolve
      // the tile under the finger by hand.
      const onPointerMove = (e) => {
        if (!dragging.current || e.pointerType === 'mouse') {
          return;
        }
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const btn = el && el.closest ? el.closest('[data-tile]') : null;
        const t = btn && tileAt(btn.getAttribute('data-tile'));
        if (t) {
          extendTo(t);
        }
      };

      // Keyboard activation fires click without pointerdown (detail === 0).
      const onTileClick = (t) => (e) => {
        if (e.detail === 0) {
          pick(t, e);
        }
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape' && sel) {
          e.stopPropagation();
          setSel(null);
        }
      };

      const addRow = Model.addRow(model);
      const addCol = Model.addColumn(model);
      const addColTitle = addCol ? 'Add column' : 'Maximum of ' + Model.MAX_COLUMNS + ' columns';

      const single = selected.length === 1 ? selected[0] : null;
      const merged = rect ? Model.merge(model, rect) : null;
      const canMerge = !!merged && selected.length >= 2;
      const canSplit = !!single && Model.canSplit(model, single.n);

      // The tile type applies to the selected tiles, or to all without a
      // selection.
      const storeState = api.store.getState();
      const all = components(storeState);
      const declared = tileTypes();
      const offered = offeredTypes(storeState);
      const scope = (selected.length ? selected : tiles).map((t) => t.n).filter((n) => n <= kids.length);
      const scopeTypes = scope.map((n) => types[n - 1]).filter((id, i, list) => list.indexOf(id) === i);
      const currentType = scopeTypes.length === 1 && offered.indexOf(scopeTypes[0]) !== -1 ? scopeTypes[0] : '';
      let typeLabel = 'Type of all tiles';
      if (selected.length === 1) {
        typeLabel = 'Type of tile ' + selected[0].n;
      }
      else if (selected.length > 1) {
        typeLabel = 'Type of ' + selected.length + ' selected tiles';
      }
      const typeId = 'canvas-tiles-type-' + uuid;

      // Tiles with settings of their own open in the Canvas settings panel.
      const anySettings = offered.some((id) => hasSettings(all[id]));
      const canOpen = !!single && single.n <= kids.length && hasSettings(all[types[single.n - 1]]);
      const openTile = () => {
        const grid = findNode(present(api.store.getState()).layout, uuid);
        const kid = grid && grid.slots[0].components[single.n - 1];
        if (kid) {
          api.componentSelectionUtils.setSelectedComponent(kid.uuid);
        }
      };

      const removeBtn = (kind, i, onClick) => h('button', {
        key: kind + i,
        type: 'button',
        className: 'canvas-tiles-editor__remove canvas-tiles-editor__remove--' + kind,
        'aria-label': 'Remove ' + kind + ' ' + (i + 1),
        title: 'Remove ' + kind + ' ' + (i + 1),
        onClick,
      }, '−');

      const repeat = (n) => 'repeat(' + n + ', 1fr)';
      const range = (n) => Array.from({ length: n }, (_, i) => i);

      const notes = [];
      if (missing && kids.length) {
        notes.push(h('p', { key: 'missing', className: 'canvas-tiles-editor__note' },
          missing === 1 ? '1 position has no tile. ' : missing + ' positions have no tile. ',
          h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__link',
            onClick: () => commit(keepLayout(model), null),
          }, missing === 1 ? 'Add the missing tile' : 'Add the missing tiles')
        ));
      }
      if (extra) {
        notes.push(h('p', { key: 'extra', className: 'canvas-tiles-editor__note' },
          (extra === 1 ? '1 item has' : extra + ' items have')
          + ' no position and follow below the grid. Add a row or a column to place them.'));
      }

      return h('div', { className: 'canvas-tiles-editor__grid-editor', onKeyDown },
        h('div', { className: 'canvas-tiles-editor__presets', role: 'group', 'aria-label': 'Layout presets' },
          Model.PRESETS.map((p) => h(Preset, {
            key: p.label,
            preset: p,
            pressed: Model.serialize(model) === p.areas,
            onPick: (areas) => commit(Model.applyPreset(model, areas), null),
          }))
        ),
        h('div', { className: 'canvas-tiles-editor__frame' },
          colCount > 1 && h('div', {
            className: 'canvas-tiles-editor__rail canvas-tiles-editor__rail--cols',
            style: { gridTemplateColumns: repeat(colCount) },
          }, range(colCount).map((c) => removeBtn('column', c, () => commit(Model.removeColumn(model, c), null)))),
          rowCount > 1 && h('div', {
            className: 'canvas-tiles-editor__rail canvas-tiles-editor__rail--rows',
            style: { gridTemplateRows: repeat(rowCount) },
          }, range(rowCount).map((r) => removeBtn('row', r, () => commit(Model.removeRow(model, r), null)))),
          h('div', {
            className: 'canvas-tiles-editor__diagram',
            style: {
              gridTemplateAreas: areasOf(model),
              gridTemplateColumns: repeat(colCount),
              gridTemplateRows: repeat(rowCount),
            },
            onPointerMove,
            // Only the background (the gaps) clears; tile clicks bubble with a
            // different target.
            onClick: (e) => { if (e.target === e.currentTarget) { setSel(null); } },
          }, tiles.map((t) => {
            const isSel = selected.indexOf(t) !== -1;
            const state = t.n > kids.length ? ' is-missing' : (kids[t.n - 1] === '1' ? ' has-content' : '');
            return h('button', {
              key: t.n,
              type: 'button',
              'data-tile': areaName(t.n),
              className: 'canvas-tiles-editor__tile' + (isSel ? ' is-selected' : '') + state,
              'aria-pressed': isSel ? 'true' : 'false',
              'aria-label': 'Tile ' + t.n + (state === ' has-content' ? ', has content' : ''),
              style: { gridArea: areaName(t.n) },
              onPointerDown: onPointerDown(t),
              onPointerEnter: onPointerEnter(t),
              onClick: onTileClick(t),
            }, h('span', { className: 'canvas-tiles-editor__number' }, String(t.n)));
          })),
          h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__add canvas-tiles-editor__add--column',
            'aria-label': 'Add column',
            title: addColTitle,
            disabled: !addCol,
            onClick: () => commit(addCol, null),
          }, '+'),
          h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__add canvas-tiles-editor__add--row',
            'aria-label': 'Add row',
            title: 'Add row',
            onClick: () => commit(addRow, null),
          }, '+')
        ),
        h('div', { className: 'canvas-tiles-editor__actions' },
          h('button', {
            type: 'button', className: 'canvas-tiles-editor__button',
            disabled: !canMerge, onClick: () => commit(merged, rect),
            title: canMerge ? 'Merge selected tiles' : 'Select two or more tiles to merge',
          }, 'Merge'),
          h('button', {
            type: 'button', className: 'canvas-tiles-editor__button',
            disabled: !canSplit, onClick: () => commit(Model.split(model, single.n), null, { like: single.n }),
            title: canSplit ? 'Split into single tiles' : 'Select one merged tile to split',
          }, 'Split'),
          anySettings && h('button', {
            type: 'button', className: 'canvas-tiles-editor__button',
            disabled: !canOpen, onClick: openTile,
            title: canOpen ? 'Open the settings of this tile' : 'Select one tile that has settings',
          }, 'Tile settings'),
          h('span', { className: 'canvas-tiles-editor__count' },
            tiles.length === 1 ? '1 tile' : tiles.length + ' tiles')
        ),
        offered.length > 1 && scope.length > 0 && h('div', { className: 'canvas-tiles-editor__type' },
          h('label', { htmlFor: typeId }, typeLabel),
          h('select', {
            id: typeId,
            value: currentType,
            onChange: (e) => commit(keepLayout(model), rect, { retype: { numbers: scope, id: e.target.value } }),
          },
            currentType === '' && h('option', { value: '', disabled: true },
              scopeTypes.length > 1 ? 'Mixed' : 'None'),
            offered.map((id) => h('option', { key: id, value: id }, declared[id].label))
          )
        ),
        notes
      );
    }

    map['drupal-canvas-input'] = function CanvasTilesInput(props) {
      if (props && props.attributes && props.attributes[ATTR] !== undefined) {
        return h(TilesField, props);
      }
      return h(Original, props);
    };
  }
})();
