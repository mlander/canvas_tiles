/**
 * @file
 * Visual grid editor for the Canvas Tiles layout input.
 *
 * Wraps Canvas' 'drupal-canvas-input' React component. Inputs carrying the
 * data-canvas-tiles-areas attribute get a grid editor; every other input
 * renders unchanged.
 *
 * Each layout prop of a component controls one grid, and one slot of the
 * component holds the tiles of that grid. The component in position k of that
 * slot is tile k. An edit therefore changes two things together: the layout
 * string of the grid and its list of child tiles. Both are written in one update of the
 * Canvas store, which Canvas publishes on drupalSettings.canvas for
 * extensions. One update means one preview refresh and one undo step.
 *
 * A tile is any component declared as one (see CanvasTilesHooks). The module
 * ships a plain Tile; a theme can add tiles with settings of their own, such
 * as a background or padding. A grid is any component with a layout prop, so
 * a theme can ship grids with settings of their own as well.
 *
 * The layout holds a default arrangement and, per breakpoint of the theme,
 * what changes there. Tiles are only created and deleted in the default
 * arrangement; a breakpoint moves the same tiles around.
 */
(function () {
  'use strict';

  const ATTR = 'data-canvas-tiles-areas';
  const WRAPPED_FLAG = '__canvasTilesWrapped';
  const BUILT_IN = 'sdc.canvas_tiles.tile';
  const BUILT_IN_GRID = 'sdc.canvas_tiles.tiles';
  const POLL_MS = 50;
  const GIVE_UP_MS = 60000;
  const RESELECT_MS = 50;
  const PREVIEW_MS = 400;
  // How often the grid is looked for in a preview that does not hold it yet.
  const LOOKUPS = 10;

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

    // States of a grid known to be in order, and the layout that repairs a
    // state that is not. A state is the layout string and the list of tiles.
    const inOrder = new Set();
    const repairs = new Map();
    // Selection to show again after Canvas rebuilds the form.
    let restore = null;
    // The breakpoint each grid shows, kept while Canvas rebuilds the form.
    const tabs = new Map();

    function settings() {
      return (window.drupalSettings && window.drupalSettings.canvasTiles) || {};
    }

    /**
     * The breakpoints at which a layout can change, in the order they apply.
     *
     * @return {Array<{name: string, label: string, mediaQuery: string, columns: ?number, measure: string}>}
     */
    function breakpoints() {
      // One name is taken: it stands for every width.
      return (settings().breakpoints || []).filter((point) => point.name !== Model.ALWAYS);
    }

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
      const declared = settings().tiles || {};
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

    /**
     * The grids of a component: one per layout prop.
     *
     * @return {Array<{prop: string, slot: string, units: number, tile: ?string,
     *   columns: {min: number, max: number}, rows: {min: number, max: ?number},
     *   column_width: {min: number, fixed: ?Array<{name: string, label: string, width: string}>},
     *   row_height: {least: ?Array<{name: string, label: string, height: string}>},
     *   presets: ?Array<{label: string, layout: string}>,
     *   editor: ?Object<string, boolean>}>}
     *   Per grid: its layout prop, the slot holding its tiles, the units its
     *   column widths snap to, the type of its tiles, how many columns and
     *   rows its default layout may have, how narrow a column may get, in
     *   units, the presets it offers in place of the built-in ones, and the
     *   parts of the editor it leaves out (those set to false).
     */
    function gridsOf(node) {
      const declared = (settings().grids || {})[typeOf(node)];
      if (declared) {
        return declared;
      }
      // Without settings from the server only the grid of this module is known.
      return typeOf(node) !== BUILT_IN_GRID ? [] : [{
        prop: 'areas',
        slot: '',
        units: 12,
        tile: null,
        columns: { min: 1, max: 6 },
        rows: { min: 1, max: null },
        column_width: { min: 2 },
        presets: null,
        editor: null,
      }];
    }

    /** The grid of a component that a layout prop controls, or null. */
    function gridInfo(node, prop) {
      const grids = node && node.slots && node.slots.length ? gridsOf(node) : [];
      return grids.find((grid) => grid.prop === prop) || null;
    }

    /** The slot holding the tiles of a grid. */
    function gridSlot(node, info) {
      return node.slots.find((slot) => slot.name === info.slot) || node.slots[0];
    }

    /** A name for one grid: a component may have several. */
    function gridKey(uuid, prop) {
      return uuid + '|' + prop;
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

    /** Tile types the editor can create: declared as a tile and offered by Canvas. */
    function offeredTypes(state) {
      const all = components(state);
      return Object.keys(tileTypes()).filter((id) => all[id]);
    }

    function hasSettings(component) {
      return !!component && Object.keys(component.propSources || {}).length > 0;
    }

    /**
     * The type of the tiles the editor creates in a grid.
     *
     * The layout prop names it; editors do not choose. Without a name it is
     * the tile declared as the default of the site, else the plain Tile.
     */
    function defaultType(state, info) {
      const types = tileTypes();
      const ids = offeredTypes(state);
      if (info.tile && ids.indexOf(info.tile) !== -1) {
        return info.tile;
      }
      return ids.find((id) => id !== BUILT_IN && types[id].default)
        || (ids.indexOf(BUILT_IN) !== -1 ? BUILT_IN : ids[0])
        || null;
    }

    /** What the editor needs to know about one grid, as a comparable string. */
    function snapshot(state, uuid, prop) {
      const layer = present(state);
      const node = uuid && findNode(layer.layout, uuid);
      const data = uuid && layer.model[uuid];
      const info = gridInfo(node, prop);
      if (!info || !data) {
        return '';
      }
      const kids = gridSlot(node, info).components;
      return JSON.stringify([
        data.resolved[info.prop] || '',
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

    function stateKey(uuid, value, ids) {
      return uuid + '\n' + value + '\n' + ids.join(',');
    }

    /** A plan that keeps every tile of an arrangement as it is. */
    function identity(model) {
      return { tiles: Model.tiles(model).map((t) => ({ from: t.n, absorb: [] })), removed: [] };
    }

    /**
     * Writes a change to the Canvas store.
     *
     * @param {string} uuid
     *   The component.
     * @param {string} prop
     *   The layout prop of the grid.
     * @param {{layout: string, plan: Object}} change
     *   The new layout string and how its tiles follow from the old ones.
     * @param {{like: ?number, quiet: ?boolean}} [opts]
     *   like: number of the tile that new tiles copy. quiet: the settings
     *   form is only rebuilt when it is the form of this grid.
     *
     * @return {boolean}
     *   FALSE when Canvas did not offer what is needed.
     */
    function write(uuid, prop, change, opts) {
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
      const info = gridInfo(node, prop);
      if (!info || !models[uuid]) {
        return false;
      }
      const slot = gridSlot(node, info);
      const ctx = { all, models, type: defaultType(state, info), like: null };
      if (!ctx.type) {
        return false;
      }
      const like = opts && opts.like ? slot.components[opts.like - 1] : null;
      if (like && isTile(like) && all[typeOf(like)]) {
        ctx.like = like;
      }
      const kids = applyPlan(slot.components, change.plan, ctx);
      slot.components = kids;
      models[uuid].resolved = Object.assign({}, models[uuid].resolved);
      models[uuid].resolved[prop] = change.layout;
      // Canvas keeps a copy of a plain value on the prop source, and builds
      // the settings form from that copy.
      const source = models[uuid].source;
      if (source && source[prop]) {
        source[prop] = Object.assign({}, source[prop], { value: change.layout });
      }
      inOrder.add(stateKey(gridKey(uuid, prop), change.layout, kids.map((kid) => kid.uuid)));
      api.store.dispatch({
        type: 'layoutModel/setLayoutModel',
        payload: { layout, model: models, updatePreview: true },
      });
      if (opts && opts.quiet && selectedUuid(state) !== uuid) {
        return true;
      }
      // Canvas rebuilds the settings form when the selection changes. Select
      // the grid again so the form holds the values just written.
      const select = api.componentSelectionUtils.setSelectedComponent;
      select(null);
      setTimeout(() => select(uuid), RESELECT_MS);
      return true;
    }

    /* ---- Changes made outside the grid editor --------------------------- */

    /** Every grid of a layout: its layout string and its tiles, by grid key. */
    function gridsIn(layer) {
      const found = new Map();
      const visit = function (nodes) {
        (nodes || []).forEach(function (node) {
          const data = node.nodeType === 'component' && node.slots && node.slots.length
            ? layer.model[node.uuid] : null;
          if (data && data.resolved) {
            gridsOf(node).forEach(function (info) {
              found.set(gridKey(node.uuid, info.prop), {
                uuid: node.uuid,
                prop: info.prop,
                value: data.resolved[info.prop] || '',
                ids: gridSlot(node, info).components.map((kid) => kid.uuid),
              });
            });
          }
          visit(node.components);
          visit(node.slots);
        });
      };
      visit(layer.layout);
      return found;
    }

    /**
     * The layout a grid needs after a change made outside the grid editor.
     *
     * @param {string} key
     *   The grid key.
     * @param {{value: string, ids: string[]}} grid
     *   Its layout string and tiles now.
     * @param {?{value: string, ids: string[]}} old
     *   The same before the change; null when the grid is new.
     * @param {boolean} wasReady
     *   Whether the page had been loaded before the change.
     *
     * @return {?string}
     *   The layout string, or null when the grid is fine as it is.
     */
    function repairFor(key, grid, old, wasReady) {
      const parsed = Model.parseLayout(grid.value);
      if (!parsed) {
        return null;
      }
      // A grid that was just added: same layout, now with tiles.
      if (!old) {
        return wasReady && !grid.ids.length ? grid.value : null;
      }
      if (old.value !== grid.value || !inOrder.has(stateKey(key, old.value, old.ids))) {
        return null;
      }
      const gone = old.ids.some((id) => grid.ids.indexOf(id) === -1);
      const fresh = grid.ids.some((id) => old.ids.indexOf(id) === -1);
      // Tiles that only changed their order trade places.
      if (!gone && !fresh) {
        return null;
      }
      const followed = Model.follow(parsed, Model.fromsOf(old.ids, grid.ids));
      return followed ? Model.serializeLayout(followed) : null;
    }

    /**
     * Keeps every grid in order when its tiles change outside the grid editor.
     *
     * Deleting a tile in Canvas leaves its cells empty, and a component
     * dropped into a grid gets a place, so no other tile moves. A grid that
     * was just added gets its tiles.
     *
     * Such a repair is an undo step of its own, right after the step of the
     * user. To the user the two are one: when Undo or Redo stops at the state
     * between them, the watcher takes the next step in the same direction.
     */
    function watch(api) {
      const history = () => api.store.getState().layoutModel;
      let lastLayer = null;
      let lastGrids = new Map();
      let lastPast = history().past.length;
      let lastFuture = history().future.length;
      let busy = false;
      let stepping = false;

      const step = function (type) {
        if (stepping) {
          return;
        }
        stepping = true;
        // After the dispatch that is running now.
        setTimeout(function () {
          stepping = false;
          api.store.dispatch({ type: '@@redux-undo/layoutModel_' + type });
        }, 0);
      };

      const check = function () {
        const layer = present(api.store.getState());
        if (busy || layer === lastLayer) {
          return;
        }
        const past = history().past.length;
        const future = history().future.length;
        const undone = past === lastPast - 1 && future === lastFuture + 1;
        const redone = past === lastPast + 1 && future === lastFuture - 1;
        const wasReady = !!lastLayer && lastLayer.isInitialized;
        const before = lastGrids;
        const now = gridsIn(layer);
        lastLayer = layer;
        lastGrids = now;
        lastPast = past;
        lastFuture = future;
        busy = true;
        try {
          now.forEach(function (grid, name) {
            const key = stateKey(name, grid.value, grid.ids);
            if (inOrder.has(key)) {
              return;
            }
            const known = repairs.get(key) || null;
            if (known && undone && past > 0) {
              step('UNDO');
              return;
            }
            if (known && redone && future > 0) {
              step('REDO');
              return;
            }
            // Undo and Redo only lead to states that were seen before, so
            // nothing new is worked out for them.
            const next = known
              || (undone || redone ? null : repairFor(name, grid, before.get(name), wasReady));
            if (!next) {
              inOrder.add(key);
              return;
            }
            const base = Model.parseLayout(next).base;
            if (write(grid.uuid, grid.prop, { layout: next, plan: identity(base) }, { quiet: true })) {
              repairs.set(key, next);
            }
          });
        }
        finally {
          busy = false;
        }
        // Writes made above changed the store; take that as the new start.
        const after = present(api.store.getState());
        if (after !== lastLayer) {
          lastLayer = after;
          lastGrids = gridsIn(after);
          lastPast = history().past.length;
          lastFuture = history().future.length;
        }
      };
      api.store.subscribe(check);
      check();
    }

    const watchStarted = Date.now();
    const watchTimer = setInterval(function () {
      const api = canvasApi();
      if (api) {
        clearInterval(watchTimer);
        watch(api);
      }
      else if (Date.now() - watchStarted > GIVE_UP_MS) {
        clearInterval(watchTimer);
      }
    }, POLL_MS);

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

    /**
     * The layout prop an input belongs to.
     *
     * Canvas names the inputs of a component form after the component and
     * the prop: canvas_component_props[<uuid>][<prop>]...
     */
    function propOf(inputProps, node) {
      const name = String((inputProps.attributes && inputProps.attributes.name) || '');
      const match = /^[^[]+\[[^\]]+\]\[([^\]]+)\]/.exec(name);
      const grids = node ? gridsOf(node) : [];
      if (match && grids.some((grid) => grid.prop === match[1])) {
        return match[1];
      }
      return grids.length === 1 ? grids[0].prop : '';
    }

    function ConnectedField({ inputProps, api }) {
      const start = React.useRef(null);
      if (!start.current) {
        const state = api.store.getState();
        const uuid = selectedUuid(state);
        const node = uuid && findNode(present(state).layout, uuid);
        start.current = { uuid, prop: propOf(inputProps, node), info: null };
        start.current.info = gridInfo(node, start.current.prop);
      }
      const { uuid, prop, info } = start.current;
      const snap = window.Redux.useSelector((state) => snapshot(state, uuid, prop));
      // Not a grid the store knows about: show the plain input.
      if (!snap || !info) {
        return h(Original, inputProps);
      }
      const parts = JSON.parse(snap);
      return h('div', { className: 'canvas-tiles-editor' },
        h('div', { className: 'canvas-tiles-editor__native' }, h(Original, inputProps)),
        h(GridEditor, {
          api, uuid, prop, info, value: parts[0], kids: parts[1], types: parts[2],
        })
      );
    }

    /* ---- Grid editor ---------------------------------------------------- */

    const GAP = 4;

    function areaName(n) {
      return n ? 't' + n : '.';
    }

    function areasOf(model) {
      return model.rows.map((row) => '"' + row.map(areaName).join(' ') + '"').join(' ');
    }

    /** A stable name for a tile or an empty cell of the diagram. */
    function cellKey(t) {
      return t.n ? 't' + t.n : 'e' + t.r0 + '-' + t.c0;
    }

    /** Grid lines from track a to track b, both counted from zero. */
    function lines(a, b) {
      return (a + 1) + ' / ' + (b + 2);
    }

    function Preset({ preset, pressed, onPick, picture }) {
      const model = Model.parse(preset.areas);
      // Next to a button with the name of the preset the picture is only a
      // picture: one stop for the keyboard and one name for a screen reader.
      return h('button', {
        type: 'button',
        className: 'canvas-tiles-editor__preset',
        'aria-label': picture ? undefined : preset.label,
        'aria-hidden': picture ? 'true' : undefined,
        tabIndex: picture ? -1 : undefined,
        'aria-pressed': picture ? undefined : pressed,
        title: preset.label,
        onClick: () => onPick(preset.areas),
        style: {
          gridTemplateAreas: areasOf(model),
          gridTemplateColumns: Model.shares(model).map((w) => 'minmax(0, ' + w + 'fr)').join(' '),
          gridTemplateRows: 'repeat(' + model.rows.length + ', 1fr)',
        },
      }, Model.tiles(model).map((t) => h('span', { key: t.n, style: { gridArea: areaName(t.n) } })));
    }

    /* ---- Saved presets -------------------------------------------------- */

    // The presets as the server sent them last; the page settings before that.
    let savedPresets = null;
    let token = null;

    /**
     * Layouts saved as a preset, shared by everyone who edits pages.
     *
     * @return {Array<{id: string, label: string, layout: string}>}
     */
    function saved() {
      return savedPresets || settings().presets || [];
    }

    /**
     * Saves or deletes a preset on the server.
     *
     * @param {string} method
     *   POST to save, DELETE to delete.
     * @param {string} path
     *   The path below the presets address, '' for the list itself.
     * @param {?Object} body
     *   What to save.
     *
     * @return {Promise<void>}
     *   Rejects with a message for the editor when the server refuses.
     */
    function sendPreset(method, path, body) {
      const base = window.Drupal.url('canvas-tiles/presets');
      const sessionToken = token
        ? Promise.resolve(token)
        : window.fetch(window.Drupal.url('session/token'), { credentials: 'same-origin' })
          .then((response) => response.text())
          .then(function (text) {
            token = text;
            return text;
          });
      return sessionToken
        .then((value) => window.fetch(base + path, {
          method,
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': value },
          body: body ? JSON.stringify(body) : undefined,
        }))
        .then((response) => response.json().catch(() => ({})).then(function (data) {
          if (!response.ok || !Array.isArray(data.presets)) {
            throw new Error(data.message
              || (method === 'DELETE' ? 'The preset could not be deleted.' : 'The preset could not be saved.'));
          }
          savedPresets = data.presets;
        }));
    }

    /**
     * Says in plain words when a breakpoint applies.
     *
     * @param {{mediaQuery: string, measure: string}} point
     *   A breakpoint. A condition on a width is measured on the grid itself.
     */
    function describe(point) {
      const query = String(point.mediaQuery || '').replace(/^(only\s+)?(all|screen)\s+and\s+/i, '').trim();
      if (point.measure !== 'grid') {
        return 'When the window matches ' + query + ', show';
      }
      const max = /\(\s*max-width\s*:\s*([^)]+?)\s*\)/i.exec(query);
      const min = /\(\s*min-width\s*:\s*([^)]+?)\s*\)/i.exec(query);
      if (min && max) {
        return 'When the grid is between ' + min[1] + ' and ' + max[1] + ' wide, show';
      }
      if (max) {
        return 'When the grid is at most ' + max[1] + ' wide, show';
      }
      if (min) {
        return 'When the grid is at least ' + min[1] + ' wide, show';
      }
      return 'When the grid matches ' + query + ', show';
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

    /* ---- Page preview --------------------------------------------------- */

    // The breakpoint the preview showed a grid at last, kept while Canvas
    // rebuilds the form.
    const shownInPreview = new Map();
    // Whether the presets of a grid are on show, once someone chose.
    const presetsShown = new Map();
    // Whether the width of each column is on show per grid, once someone
    // chose; kept while Canvas rebuilds the form.
    const columnShown = new Map();
    // The same for the height of each row.
    const rowShown = new Map();

    /** The document of the page preview on show, or null. */
    function previewDocument() {
      // Canvas keeps two preview frames and swaps them after an update.
      const frames = Array.from(document.querySelectorAll('iframe[data-canvas-preview]'));
      const frame = frames.find((f) => f.getAttribute('data-canvas-swap-active') === 'true') || frames[0];
      try {
        const doc = frame && frame.contentDocument;
        return doc && doc.body ? doc : null;
      }
      catch (e) {
        return null;
      }
    }

    /**
     * The element in the preview whose width decides the layout of a grid.
     *
     * Canvas marks where a slot starts with a comment, and the tiles of a
     * grid are rendered right inside the grid element.
     */
    function previewContainer(doc, uuid, slot) {
      const wanted = 'canvas-slot-start-' + uuid + '/' + slot;
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
      let node = walker.nextNode();
      while (node) {
        if (node.data.trim() === wanted) {
          return node.parentElement ? node.parentElement.closest('.canvas-tiles-container') : null;
        }
        node = walker.nextNode();
      }
      return null;
    }

    /** A CSS length in pixels, for the units a breakpoint is written in. */
    function pixels(text, element) {
      const match = /^([0-9]*\.?[0-9]+)(px|rem|em)$/.exec(String(text).trim().toLowerCase());
      if (!match) {
        return null;
      }
      if (match[2] === 'px') {
        return Number(match[1]);
      }
      const base = match[2] === 'rem' ? element.ownerDocument.documentElement : element;
      return Number(match[1]) * parseFloat(element.ownerDocument.defaultView.getComputedStyle(base).fontSize);
    }

    /** Whether a breakpoint applies to a grid in the preview; null if unknown. */
    function applies(point, container) {
      const view = container.ownerDocument.defaultView;
      if (point.measure !== 'grid') {
        return view.matchMedia(point.mediaQuery).matches;
      }
      const style = view.getComputedStyle(container);
      const width = container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const features = String(point.mediaQuery).match(/\(\s*(?:min|max)-width\s*:[^)]+\)/gi) || [];
      let result = features.length ? true : null;
      for (const feature of features) {
        const parts = /\(\s*(min|max)-width\s*:\s*([^)]+?)\s*\)/i.exec(feature);
        const limit = pixels(parts[2], container);
        if (limit === null) {
          return null;
        }
        if (parts[1].toLowerCase() === 'max' ? width > limit : width < limit) {
          result = false;
        }
      }
      return result;
    }

    /**
     * The breakpoint the preview shows a grid at.
     *
     * @param {string} uuid
     *   The grid component.
     * @param {string} slot
     *   The slot holding its tiles.
     * @param {{el: ?Element, doc: ?Document, misses: number}} cache
     *   The element found last time, the preview it was looked for in and how
     *   often it was not found there.
     *
     * @return {?string}
     *   The name of the breakpoint, '' for the default layout, or null when
     *   it cannot be told.
     */
    function previewPoint(uuid, slot, cache) {
      const doc = previewDocument();
      if (!doc) {
        return null;
      }
      // The element is looked up again once it is gone. A lookup that found
      // nothing is tried again only a few times per preview document, so a
      // page without the grid is not walked over and over.
      const found = cache.el && cache.el.isConnected && cache.el.ownerDocument === doc;
      if (!found) {
        cache.misses = cache.doc === doc ? cache.misses : 0;
        cache.doc = doc;
        cache.el = cache.misses < LOOKUPS ? previewContainer(doc, uuid, slot) : null;
        cache.misses += cache.el ? 0 : 1;
      }
      if (!cache.el || !cache.el.getClientRects().length) {
        return null;
      }
      // Later breakpoints win, as in the style sheet.
      let name = '';
      for (const point of breakpoints()) {
        const match = applies(point, cache.el);
        if (match === null) {
          return null;
        }
        if (match) {
          name = point.name;
        }
      }
      return name;
    }

    function GridEditor({ api, uuid, prop, info, value, kids, types }) {
      const name = gridKey(uuid, prop);
      const units = info.units;
      // The narrowest a column may be dragged, in units.
      const least = (info.column_width && info.column_width.min) || 1;
      const layout = Model.parseLayout(value) || Model.parseLayout(Model.DEFAULT);
      const base = layout.base;
      const total = Model.tiles(base).reduce((max, t) => Math.max(max, t.n), 0);

      // A grid can leave parts of this editor out.
      const offers = (part) => !info.editor || info.editor[part] !== false;

      // The arrangement on show: the default one, or what a breakpoint does.
      const points = offers('breakpoints') ? breakpoints() : [];
      const [tab, setTabState] = React.useState(() => tabs.get(name) || '');
      const point = points.find((p) => p.name === tab) || null;
      // In place of the arrangement the tiles can follow each other at every
      // width, in as many columns as fit. A breakpoint that comes with a
      // number of columns then has nothing to correct.
      const always = layout.overrides[Model.ALWAYS];
      const flowing = !!always && always.kind === 'auto';
      // What a breakpoint does: what is stored for it, else the number of
      // columns it comes with, else nothing.
      const overrideAt = (p) => layout.overrides[p.name]
        || (p.columns && !flowing ? { kind: 'columns', columns: p.columns } : null);
      let override = null;
      if (point) {
        override = overrideAt(point) || { kind: 'inherit' };
      }
      else if (flowing) {
        override = always;
      }
      const custom = !!point && override.kind === 'custom';
      const editable = point ? custom : !flowing;
      // Tiles that simply follow each other need no picture.
      const pictured = !override || override.kind === 'custom' || override.kind === 'columns'
        || (override.kind === 'inherit' && !flowing);
      let model = base;
      if (custom) {
        model = override.model;
      }
      else if (override && override.kind === 'columns') {
        model = Model.flow(total, override.columns, override.reversed);
      }

      // A column border being dragged shows its result before it is saved.
      const [drag, setDrag] = React.useState(null);
      const shown = (drag && Model.resizeColumn(model, drag.index, drag.delta, units, least)) || model;
      const shares = Model.shares(shown);
      const shareSum = shares.reduce((sum, w) => sum + w, 0);

      const tiles = Model.tiles(model);
      const cells = editable ? tiles.concat(Model.emptyCells(model)) : tiles;
      const rowCount = model.rows.length;
      const colCount = model.rows[0].length;
      const missing = point ? 0 : tiles.filter((t) => t.n > kids.length).length;
      const extra = point ? 0 : Math.max(0, kids.length - total);
      const loose = custom ? Model.unplaced(model, total) : [];

      const [sel, setSel] = React.useState(function () {
        const kept = restore && restore.name === name ? restore.rect : null;
        restore = null;
        return kept;
      });
      const anchor = React.useRef(null);
      const dragging = React.useRef(false);
      // Where the last press started: a click on the gaps only clears the
      // selection when the press started there too.
      const pressedGap = React.useRef(false);
      const diagramRef = React.useRef(null);
      // The tile waiting for a partner to change places with.
      const [swapFrom, setSwapFrom] = React.useState(0);
      // The row or column a remove button is about to take away.
      const [doomed, setDoomed] = React.useState(null);
      // Presets are for starting out: shown until a tile holds content.
      const [showPresets, setShowPresets] = React.useState(
        () => (presetsShown.has(name) ? presetsShown.get(name) : kids.indexOf('1') === -1)
      );

      // The width of each column is one line per column, folded away until a
      // column is something else than a share of the width.
      const [showWidths, setShowWidths] = React.useState(
        () => (columnShown.has(name) ? columnShown.get(name) : Model.kinds(model).some(Boolean))
      );
      // The height of each row works the same way.
      const [showHeights, setShowHeights] = React.useState(
        () => (rowShown.has(name) ? rowShown.get(name) : Model.rowHeights(model).some(Boolean))
      );
      // The column or row a line below the diagram is about, to show it in
      // the diagram: { kind: 'column' | 'row', index }.
      const [lit, setLit] = React.useState(null);

      // Saving the layout as a preset, or deleting one: the step it is at.
      const [presetStep, setPresetStep] = React.useState(null);
      const [presetName, setPresetName] = React.useState('');
      const [presetError, setPresetError] = React.useState('');
      const presetsToggle = React.useRef(null);

      // The tiles of this grid on the page, to link the diagram to the preview.
      const gridNode = findNode(present(api.store.getState()).layout, uuid);
      const slotNode = gridNode ? gridSlot(gridNode, info) : null;
      const slotName = slotNode ? slotNode.name : '';
      const kidIds = slotNode ? slotNode.components.map((kid) => kid.uuid) : [];

      // The tile the pointer is over in the preview, or in the layers panel.
      const pointed = window.Redux.useSelector(function (state) {
        const hovered = state.ui && state.ui.hoveredComponent;
        const grid = hovered ? findNode(present(state).layout, uuid) : null;
        const list = grid ? gridSlot(grid, info).components : [];
        for (let i = 0; i < list.length; i++) {
          if (findNode([list[i]], hovered)) {
            return i + 1;
          }
        }
        return 0;
      });
      // Pointing at a tile of the diagram outlines it in the preview, the way
      // Canvas outlines a component under the pointer.
      const pointing = React.useRef(false);
      const pointTo = (t) => {
        const id = t && t.n ? kidIds[t.n - 1] : null;
        if (id) {
          pointing.current = true;
          api.store.dispatch({ type: 'ui/setHoveredComponent', payload: id });
        }
        else if (pointing.current) {
          pointing.current = false;
          api.store.dispatch({ type: 'ui/unsetHoveredComponent' });
        }
      };
      React.useEffect(() => () => pointTo(null), []);

      // The breakpoint the preview shows this grid at, checked as the preview
      // is resized or redrawn.
      const [live, setLive] = React.useState(null);
      React.useEffect(function () {
        if (!points.length || !slotName) {
          return undefined;
        }
        const cache = { el: null, doc: null, misses: 0 };
        const check = () => setLive(previewPoint(uuid, slotName, cache));
        check();
        const id = setInterval(check, PREVIEW_MS);
        return () => clearInterval(id);
      }, [uuid, prop, slotName]);
      // Follow the preview when it moves to another breakpoint. A tab picked
      // by hand stays until then.
      React.useEffect(function () {
        if (live === null) {
          return;
        }
        const before = shownInPreview.get(name);
        shownInPreview.set(name, live);
        if (before !== live && (before !== undefined || !tabs.has(name)) && live !== tab) {
          setTab(live);
        }
      }, [live]);

      // Drop a selection that no longer fits the grid (e.g. after undo).
      const rect = editable && sel && sel.r1 < rowCount && sel.c1 < colCount ? Model.expandRect(model, sel) : null;
      const selected = rect ? cells.filter((t) => inRect(t, rect)) : [];
      const picked = selected.filter((t) => t.n);

      const modelRef = React.useRef(model);
      modelRef.current = model;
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

      const setTab = (next) => {
        tabs.set(name, next);
        setTabState(next);
        setSel(null);
        setSwapFrom(0);
      };

      /* -- Saving -- */

      const save = (next, plan, nextSel, opts) => {
        restore = nextSel ? { name, rect: nextSel } : null;
        setSel(nextSel || null);
        write(uuid, prop, { layout: Model.serializeLayout(next), plan }, opts);
      };

      /** Sets or clears what the breakpoint on show does. */
      const setOverrideAt = (key, next, nextSel) => {
        const overrides = Object.assign(Object.create(null), layout.overrides);
        if (next) {
          overrides[key] = next;
        }
        else {
          delete overrides[key];
        }
        save({ base, overrides }, identity(base), nextSel);
      };
      const setOverride = (next, nextSel) => setOverrideAt(point.name, next, nextSel);

      /**
       * Applies a change to the arrangement on show.
       *
       * In the default arrangement tiles are created, merged and deleted,
       * and every override follows. An override only moves existing tiles.
       */
      const commit = (change, nextSel, opts) => {
        if (!change) {
          return;
        }
        if (!point) {
          save(Model.applyBase(layout, change), change.plan, nextSel, opts);
          return;
        }
        const placed = Model.place(change, total);
        if (placed) {
          setOverride({ kind: 'custom', model: placed }, nextSel);
        }
      };

      /** Saves the arrangement on show with the same tiles in the same places. */
      const setModel = (next) => {
        if (!next) {
          return;
        }
        if (point) {
          setOverride({ kind: 'custom', model: next }, rect);
        }
        else {
          const plan = identity(next);
          save(Model.applyBase(layout, { model: next, plan }), plan, rect);
        }
      };

      /** Lets the tiles follow each other at every width, or arranges them. */
      const setAlways = (next) => setOverrideAt(Model.ALWAYS, next, null);

      /** Adds a tile at the end, or takes the last one away. */
      const changeTiles = (delta) => {
        const froms = [];
        for (let n = 1; n <= total + Math.min(delta, 0); n++) {
          froms.push(n);
        }
        if (delta > 0) {
          froms.push(0);
        }
        const next = Model.follow(layout, froms);
        if (next) {
          save(next, {
            tiles: froms.map((from) => ({ from, absorb: [] })),
            removed: delta < 0 ? [total] : [],
          }, null);
        }
      };

      const setMode = (kind) => {
        if (kind === override.kind) {
          return;
        }
        if (kind === 'inherit') {
          // A breakpoint with a layout of its own needs to be told to stay
          // with the default.
          setOverride(point.columns && !flowing ? { kind: 'inherit' } : null, null);
        }
        else if (kind === 'auto') {
          setOverride({ kind: 'auto', size: 'medium' }, null);
        }
        else if (kind === 'swipe') {
          setOverride({ kind: 'swipe' }, null);
        }
        else if (kind === 'columns') {
          setOverride({ kind: 'columns', columns: point.columns || 1 }, null);
        }
        else {
          const start = override.kind === 'columns' ? Model.flow(total, override.columns, override.reversed) : base;
          setOverride({ kind: 'custom', model: start }, null);
        }
      };

      /* -- Selecting -- */

      const cellAt = (name) => cells.find((t) => cellKey(t) === name);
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
        if (swapFrom) {
          swapWith(t);
          return;
        }
        pick(t, e);
        dragging.current = true;
      };

      const onPointerEnter = (t) => () => {
        pointTo(t);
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
        const t = btn && cellAt(btn.getAttribute('data-tile'));
        if (t) {
          extendTo(t);
        }
      };

      // Keyboard activation fires click without pointerdown (detail === 0).
      const onTileClick = (t) => (e) => {
        if (e.detail !== 0) {
          return;
        }
        if (swapFrom) {
          swapWith(t);
        }
        else {
          pick(t, e);
        }
      };

      /**
       * Arrow keys move from tile to tile; with Shift they widen the selection.
       */
      const onTileKeyDown = (t) => (e) => {
        const step = {
          ArrowLeft: [t.r0, t.c0 - 1],
          ArrowRight: [t.r0, t.c1 + 1],
          ArrowUp: [t.r0 - 1, t.c0],
          ArrowDown: [t.r1 + 1, t.c0],
        }[e.key];
        if (!step || swapFrom) {
          return;
        }
        const next = cells.find((cell) => cell.r0 <= step[0] && cell.r1 >= step[0]
          && cell.c0 <= step[1] && cell.c1 >= step[1]);
        if (!next) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const button = diagramRef.current && diagramRef.current.querySelector('[data-tile="' + cellKey(next) + '"]');
        if (button) {
          button.focus();
        }
        pick(next, e);
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape' && (sel || swapFrom)) {
          e.stopPropagation();
          setSel(null);
          setSwapFrom(0);
        }
      };

      /** Lets the waiting tile change places with the one picked next. */
      const swapWith = (t) => {
        const from = swapFrom;
        setSwapFrom(0);
        if (t.n && t.n !== from) {
          commit(Model.swap(model, from, t.n), null);
        }
      };

      /* -- Column widths -- */

      const unitTotal = model.cols ? model.cols.reduce((sum, w) => sum + w, 0) : units;

      const startResize = (index) => (e) => {
        if (e.button !== undefined && e.button !== 0) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const width = diagramRef.current.getBoundingClientRect().width || 1;
        const startX = e.clientX;
        let delta = 0;
        const move = (ev) => {
          const next = Math.round(((ev.clientX - startX) / width) * unitTotal);
          if (next !== delta) {
            delta = next;
            setDrag({ index, delta });
          }
        };
        const finish = (keep) => () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', done);
          window.removeEventListener('pointercancel', cancel);
          setDrag(null);
          if (keep) {
            setModel(Model.resizeColumn(model, index, delta, units, least));
          }
        };
        const done = finish(true);
        const cancel = finish(false);
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', done);
        window.addEventListener('pointercancel', cancel);
      };

      const nudge = (index) => (e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (step) {
          e.preventDefault();
          e.stopPropagation();
          setModel(Model.resizeColumn(model, index, step, units, least));
        }
      };

      /* -- What the buttons can do -- */

      // The limits of the grid hold for its default layout. A breakpoint is
      // there to make things smaller, so only the most columns applies to it.
      const maxCols = Math.min(Model.MAX_COLUMNS, info.columns.max, Math.floor(units / least));
      const minCols = point ? 1 : info.columns.min;
      const maxRows = point ? null : info.rows.max;
      const minRows = point ? 1 : info.rows.min;
      const fits = (cols, rows) => cols >= minCols && cols <= maxCols
        && rows >= minRows && (!maxRows || rows <= maxRows);
      const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
      const withContent = kids.split('1').length - 1;

      const addRow = !maxRows || rowCount < maxRows ? Model.addRow(model) : null;
      const addCol = colCount < maxCols ? Model.addColumn(model, least) : null;
      const addColTitle = addCol ? 'Add column' : 'This grid has at most ' + plural(maxCols, 'column');
      const addRowTitle = addRow ? 'Add row' : 'This grid has at most ' + plural(maxRows, 'row');
      // A preset is a whole layout. The grid offers the ones its layout prop
      // lists, else the ones of this module, as far as they are within its
      // limits.
      const asPreset = function (id, label, text) {
        const parsed = Model.parseLayout(text);
        return parsed && { id, label, parsed, areas: Model.serialize(parsed.base) };
      };
      const fitting = (preset) => !!preset
        && fits(preset.parsed.base.rows[0].length, preset.parsed.base.rows.length);
      const presets = (info.presets
        ? info.presets.map((preset, i) => asPreset('own-' + i, preset.label, preset.layout))
        : Model.PRESETS.map((preset) => asPreset(preset.id, preset.label, preset.areas))
      ).filter(fitting);

      const single = picked.length === 1 && selected.length === 1 ? picked[0] : null;
      const merged = rect ? Model.merge(model, rect) : null;
      const canMerge = offers('merge') && !!merged && selected.length >= 2;
      const canSplit = offers('merge') && !!single && Model.canSplit(model, single.n);
      // Two selected tiles swap at once; one waits for the next tile picked.
      const swapPair = picked.length === 2 && selected.length === 2;
      const canSwap = offers('swap') && (swapPair || (!!single && tiles.length > 1));
      const onSwap = () => {
        if (swapPair) {
          commit(Model.swap(model, picked[0].n, picked[1].n), rect);
        }
        else {
          setSwapFrom(single.n);
        }
      };

      // Tiles with settings of their own open in the Canvas settings panel.
      const all = components(api.store.getState());
      const opens = (t) => !!t && !!t.n && t.n <= kids.length && hasSettings(all[types[t.n - 1]]);
      const open = (t) => {
        if (opens(t) && kidIds[t.n - 1]) {
          api.componentSelectionUtils.setSelectedComponent(kidIds[t.n - 1]);
        }
      };
      const canOpen = opens(single);
      const openTile = () => open(single);

      // What a remove button takes away: tiles that lie wholly in the row or
      // column go, in the default layout for good.
      const inLine = (t, line) => (line.kind === 'row'
        ? t.r0 <= line.index && t.r1 >= line.index
        : t.c0 <= line.index && t.c1 >= line.index);
      const onlyInLine = (t, line) => (line.kind === 'row' ? t.r0 === t.r1 : t.c0 === t.c1) && inLine(t, line);
      const listed = (numbers) => (numbers.length === 1
        ? 'tile ' + numbers[0]
        : 'tiles ' + numbers.slice(0, -1).join(', ') + ' and ' + numbers[numbers.length - 1]);
      const removeLabel = (kind, index) => {
        const gone = point ? [] : tiles.filter((t) => onlyInLine(t, { kind, index })).map((t) => t.n);
        return 'Remove ' + kind + ' ' + (index + 1) + (gone.length ? ' and delete ' + listed(gone) : '');
      };

      const togglePresets = () => {
        presetsShown.set(name, !showPresets);
        setShowPresets(!showPresets);
      };

      // Saved presets hold a whole layout: the default arrangement and what
      // the breakpoints do. Only those within the limits of this grid show.
      const canSave = !!settings().canSavePresets && offers('save_presets');
      const savedHere = saved().map((preset) => asPreset(preset.id, preset.label, preset.layout)).filter(fitting);
      const currentLayout = Model.serializeLayout(layout);
      const setsBreakpoints = (preset) => Object.keys(preset.parsed.overrides).length > 0;
      const isCurrent = (preset) => (setsBreakpoints(preset) && !point
        ? Model.serializeLayout(preset.parsed) === currentLayout
        : Model.serialize(model) === preset.areas);
      const applyPreset = (preset) => {
        const change = Model.applyPreset(model, preset.areas);
        if (point || !setsBreakpoints(preset)) {
          // A breakpoint takes the arrangement only. A preset that says
          // nothing about breakpoints leaves them as they are.
          commit(change, null);
        }
        else if (change) {
          save({ base: change.model, overrides: preset.parsed.overrides }, change.plan, null);
        }
      };
      const closePresetStep = () => {
        setPresetStep(null);
        setPresetName('');
        setPresetError('');
        // The form or the deleted preset had the focus; hand it to a control
        // that stays.
        setTimeout(function () {
          if (presetsToggle.current) {
            presetsToggle.current.focus();
          }
        }, 0);
      };
      const sendStep = (method, path, body) => {
        setPresetStep(Object.assign({}, presetStep, { busy: true }));
        sendPreset(method, path, body).then(closePresetStep, function (error) {
          setPresetStep(Object.assign({}, presetStep, { busy: false }));
          setPresetError(error.message);
        });
      };
      const savePreset = () => {
        if (presetName.trim()) {
          sendStep('POST', '', { label: presetName, layout: currentLayout });
        }
      };

      // Selected tiles are outlined in the preview as well. Canvas lays a box
      // over every component of the page; a style rule marks those of the
      // selected tiles.
      const marked = (swapFrom ? [swapFrom] : picked.map((t) => t.n))
        .map((n) => kidIds[n - 1])
        .filter((id) => /^[0-9a-f-]+$/i.test(id || ''));
      const outline = marked.length > 0 && marked
        .map((id) => '.componentOverlay:has(> [data-canvas-overlay][data-canvas-uuid="' + id + '"])')
        .join(',') + '{outline:2px solid var(--accent-9,#3e63dd);outline-offset:-2px;'
        + 'background:var(--accent-a3,rgba(62,99,221,.12))}';

      /* -- Rendering -- */

      const removeBtn = (kind, i, onClick) => h('button', {
        key: kind + i,
        type: 'button',
        className: 'canvas-tiles-editor__remove canvas-tiles-editor__remove--' + kind,
        'aria-label': removeLabel(kind, i),
        title: removeLabel(kind, i),
        onPointerEnter: () => setDoomed({ kind, index: i }),
        onPointerLeave: () => setDoomed(null),
        onFocus: () => setDoomed({ kind, index: i }),
        onBlur: () => setDoomed(null),
        onClick,
      }, '−');

      const repeat = (n) => 'repeat(' + n + ', 1fr)';
      const range = (n) => Array.from({ length: Math.max(0, n) }, (_, i) => i);
      const tracks = shares.map((w) => 'minmax(0, ' + w + 'fr)').join(' ');
      const button = (label, onClick, title) => h('button', {
        key: label, type: 'button', className: 'canvas-tiles-editor__button', onClick, title,
      }, label);

      // Presets start a layout, so they belong to layouts that can change.
      const hasPresets = editable && offers('presets')
        && (presets.length > 0 || savedHere.length > 0 || (canSave && !point));
      // A column is a share of the width, as wide as its content, or fixed.
      const columnKinds = Model.kinds(shown);
      const sizeWords = { small: 'narrow', medium: 'medium', large: 'wide' };
      // The fixed widths this grid offers: its own, or narrow, medium and wide.
      const fixedWidths = (info.column_width && info.column_width.fixed)
        || Object.keys(sizeWords).map((size) => ({ name: size, label: sizeWords[size] }));
      const kindWords = { fit: 'content' };
      const kindLabels = { fit: 'As wide as its content' };
      const kindOptions = ['fit'];
      fixedWidths.forEach((size) => {
        kindWords[size.name] = size.label;
        kindLabels[size.name] = 'Fixed: ' + size.label;
        kindOptions.push(size.name);
      });
      // A width the grid offered once: the page shows such a column as a
      // share of the width, so say so until another width is chosen.
      columnKinds.forEach((kind) => {
        if (kind && !kindLabels[kind]) {
          kindWords[kind] = kind;
          kindLabels[kind] = kind + ' (no longer offered, shown as a share)';
          kindOptions.push(kind);
        }
      });
      const canSetWidths = editable && colCount > 1 && (offers('column_widths') || columnKinds.some(Boolean));
      const unequal = !!shown.cols || columnKinds.some(Boolean);
      const toggleWidths = () => {
        columnShown.set(name, !showWidths);
        setShowWidths(!showWidths);
      };
      const light = (kind, index) => ({
        onPointerEnter: () => setLit({ kind, index }),
        onPointerLeave: () => setLit(null),
        onFocus: () => setLit({ kind, index }),
        onBlur: () => setLit(null),
      });
      // One line per column says what its width is; the numbers next to the
      // heading are the shares, which change by dragging a border.
      const widthControls = editable && colCount > 1 && (canSetWidths || unequal)
        && h('div', { className: 'canvas-tiles-editor__widths' },
        h('div', { className: 'canvas-tiles-editor__widths-head' },
          canSetWidths
            ? h('button', {
              type: 'button',
              className: 'canvas-tiles-editor__toggle',
              'aria-expanded': showWidths ? 'true' : 'false',
              onClick: toggleWidths,
            }, 'Column widths')
            : h('span', null, 'Column widths'),
          unequal && h('span', { className: 'canvas-tiles-editor__widths-summary' },
            shares.map((w, i) => kindWords[columnKinds[i]] || w).join(' \u00b7 ')),
          unequal && !drag && h('button', {
            type: 'button', className: 'canvas-tiles-editor__link', onClick: () => setModel(Model.equalColumns(model)),
          }, 'Make equal')
        ),
        canSetWidths && showWidths && range(colCount).map((i) => h('label', Object.assign({
          key: i, className: 'canvas-tiles-editor__width',
        }, light('column', i)),
          h('span', null, 'Column ' + (i + 1)),
          h('select', {
            className: 'canvas-tiles-editor__select',
            value: columnKinds[i] || '',
            onChange: (e) => setModel(Model.setColumnKind(model, i, e.target.value, units)),
          },
            [h('option', { key: 'share', value: '' }, 'Shares the width')].concat(
              kindOptions.map((kind) => h('option', { key: kind, value: kind }, kindLabels[kind]))
            )
          )
        )),
        // Only where there is a border to drag: two sharing columns in a row.
        canSetWidths && showWidths && offers('resize')
          && columnKinds.some((kind, i) => i > 0 && !kind && !columnKinds[i - 1])
          && h('p', { className: 'canvas-tiles-editor__note' },
          'Columns that share the width split what the others leave. Drag the border between two of them in the diagram to change the split.')
      );
      // A row is as tall as its content, as tall as the tallest row set to
      // equal, or at least a height with a name. It has no drag: a page has
      // no height to split, as a grid has a width.
      const rowKinds = Model.rowHeights(shown);
      const tallWords = { small: 'short', medium: 'medium', large: 'tall' };
      // The least heights this grid offers: its own, or short, medium, tall.
      const leastHeights = (info.row_height && info.row_height.least)
        || Object.keys(tallWords).map((size) => ({ name: size, label: tallWords[size] }));
      // A row without a height of its own follows the grid: as tall as its
      // content, or the tile shape set on the grid.
      const heightWords = { '': 'same as grid' };
      const heightLabels = {};
      heightWords[Model.CONTENT] = 'content';
      heightLabels[Model.CONTENT] = 'As tall as its content';
      heightWords[Model.EQUAL] = 'equal';
      heightLabels[Model.EQUAL] = 'As tall as the tallest equal row';
      const heightOptions = [Model.CONTENT, Model.EQUAL];
      const shapeWords = { square: 'Square', landscape: 'Landscape (4 by 3)', wide: 'Wide (16 by 9)' };
      leastHeights.forEach((size) => {
        heightWords[size.name] = size.label;
        heightLabels[size.name] = 'At least: ' + size.label;
        heightOptions.push(size.name);
      });
      Model.ROW_SHAPES.forEach((shape) => {
        heightWords[shape] = shape;
        heightLabels[shape] = 'Shape: ' + shapeWords[shape];
        heightOptions.push(shape);
      });
      // A height the grid offered once: the page shows such a row like one
      // without a height, so say so until another height is chosen.
      rowKinds.forEach((kind) => {
        if (kind && !heightLabels[kind]) {
          heightWords[kind] = kind;
          heightLabels[kind] = kind + ' (no longer offered, same as the grid)';
          heightOptions.push(kind);
        }
      });
      const tall = rowKinds.some(Boolean);
      const canSetHeights = editable && (offers('row_heights') || tall);
      const toggleHeights = () => {
        rowShown.set(name, !showHeights);
        setShowHeights(!showHeights);
      };
      const heightControls = canSetHeights && h('div', { className: 'canvas-tiles-editor__widths' },
        h('div', { className: 'canvas-tiles-editor__widths-head' },
          h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__toggle',
            'aria-expanded': showHeights ? 'true' : 'false',
            onClick: toggleHeights,
          }, 'Row heights'),
          tall && h('span', { className: 'canvas-tiles-editor__widths-summary' },
            rowKinds.map((kind) => heightWords[kind]).join(' · ')),
          rowCount > 1 && !rowKinds.every((kind) => kind === Model.EQUAL) && h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__link',
            title: 'Every row as tall as the tallest',
            onClick: () => setModel(Model.setRowHeights(model, Model.EQUAL)),
          }, 'Make equal'),
          tall && h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__link',
            title: 'Every row the same as the grid',
            onClick: () => setModel(Model.setRowHeights(model, '')),
          }, 'Reset')
        ),
        showHeights && range(rowCount).map((i) => h('label', Object.assign({
          key: i, className: 'canvas-tiles-editor__width',
        }, light('row', i)),
          h('span', null, 'Row ' + (i + 1)),
          h('select', {
            className: 'canvas-tiles-editor__select',
            value: rowKinds[i] || '',
            onChange: (e) => setModel(Model.setRowHeight(model, i, e.target.value)),
          },
            [h('option', { key: 'grid', value: '' }, 'Same as the grid')].concat(
              heightOptions.map((kind) => h('option', { key: kind, value: kind }, heightLabels[kind]))
            )
          )
        )),
        showHeights && h('p', { className: 'canvas-tiles-editor__note' },
          'The grid sets the tile shape of all rows. A height or shape is the least a row gets: '
          + 'a row still grows when its content is taller.')
      );

      const notes = [];
      const note = (key) => function () {
        notes.push(h.apply(null, ['p', { key, className: 'canvas-tiles-editor__note' }].concat(Array.from(arguments))));
      };
      const link = (label, onClick) => h('button', {
        type: 'button', className: 'canvas-tiles-editor__link', onClick,
      }, label);

      if (editable && shown.cols && shares.some((w) => w < least)) {
        note('widths')('A column is meant to be at least ' + least + ' wide.');
      }
      if (missing) {
        note('missing')(
          missing === 1 ? '1 position has no tile. ' : missing + ' positions have no tile. ',
          link(missing === 1 ? 'Add the missing tile' : 'Add the missing tiles',
            () => save(layout, identity(base), null))
        );
      }
      if (editable && !fits(colCount, rowCount)) {
        // Reached by deleting tiles or dropping components in by hand.
        const allowed = function (low, high, word) {
          if (!high) {
            return 'at least ' + plural(low, word);
          }
          return low === high ? plural(low, word) : low + ' to ' + plural(high, word);
        };
        note('limits')('This grid is meant to have ' + allowed(minCols, maxCols, 'column') + ' and '
          + allowed(minRows, maxRows, 'row') + '. It has ' + plural(colCount, 'column') + ' and '
          + plural(rowCount, 'row') + '.');
      }
      if (extra) {
        note('extra')(extra === 1
          ? '1 item has no position and follows below the grid. Add a row or a column to place it.'
          : extra + ' items have no position and follow below the grid. Add a row or a column to place them.');
      }
      if (loose.length) {
        note('loose')(loose.length === 1
          ? 'Tile ' + loose[0] + ' has no place here and goes into the first free cell.'
          : 'Tiles ' + loose.join(', ') + ' have no place here and go into the first free cells, in order.');
      }
      if (live !== null && live !== (point ? point.name : '')) {
        const shows = points.find((p) => p.name === live);
        note('preview')('The preview shows the ' + (shows ? shows.label : 'Default')
          + ' layout now. Change the width of the preview to see this one.');
      }
      if ((custom && Model.orderDiffers(model)) || (override && override.kind === 'columns' && override.reversed)) {
        note('order')('The order on screen differs from the tile numbers. Screen readers and the Tab key'
          + ' follow the tile numbers.');
      }

      // Only what the selection can do is on offer. Without a selection, or
      // with one nothing applies to, a line says what to select instead.
      const actions = [];
      let hint = null;
      if (swapFrom) {
        hint = ['Select the tile that changes places with tile ' + swapFrom + '. ',
          link('Cancel', () => setSwapFrom(0))];
      }
      else {
        if (canMerge) {
          actions.push(button('Merge', () => commit(merged, rect), 'Merge the selection into one tile'));
        }
        if (canSplit) {
          actions.push(button('Split', () => commit(Model.split(model, single.n), null, { like: single.n }),
            'Split into single tiles'));
        }
        if (canSwap) {
          actions.push(button('Swap', onSwap, swapPair
            ? 'Let the two tiles change places'
            : 'Let this tile change places with another'));
        }
        if (!point && canOpen) {
          actions.push(button('Open tile', openTile, 'Show the settings of this tile'));
        }
        if (!selected.length) {
          if (cells.length <= 1) {
            hint = 'Add a row or a column to get more tiles.';
          }
          else {
            hint = offers('merge')
              ? 'Select a tile to change it. Drag across tiles to merge them.'
              : 'Select a tile to change it.';
          }
        }
        else if (!actions.length) {
          hint = picked.length || !offers('merge')
            ? 'Nothing to change here.'
            : 'An empty cell. Drag across it and its neighbours to merge them into a tile.';
        }
      }

      // Left edge of the border after each column, between the gaps.
      let before = 0;
      const borders = shares.slice(0, -1).map(function (w, i) {
        before += w;
        return 'calc((100% - ' + ((colCount - 1) * GAP) + 'px) * ' + (before / shareSum)
          + ' + ' + (i * GAP + GAP / 2) + 'px)';
      });

      const tabBar = points.length > 0 && h('div', {
        className: 'canvas-tiles-editor__tabs', role: 'tablist', 'aria-label': 'Screen size',
      }, [{ name: '', label: 'Default' }].concat(points).map(function (p) {
        const o = p.name ? overrideAt(p) : (flowing ? always : null);
        const active = (point ? point.name : '') === p.name;
        // What the breakpoint does, in a word or two after its name.
        let does = '';
        if (o && o.kind === 'columns') {
          does = plural(o.columns, 'column') + (o.reversed ? ', reversed' : '');
        }
        else if (o && o.kind === 'custom') {
          does = 'layout of its own';
        }
        else if (o && o.kind === 'auto') {
          does = 'as many columns as fit';
        }
        else if (o && o.kind === 'swipe') {
          does = 'row to swipe through';
        }
        return h('button', {
          key: p.name || 'default',
          type: 'button',
          role: 'tab',
          'aria-selected': active ? 'true' : 'false',
          className: 'canvas-tiles-editor__tab' + (active ? ' is-active' : ''),
          title: p.mediaQuery || 'Used where no other layout applies',
          onClick: () => setTab(p.name),
        }, p.label, does && h('span', { className: 'canvas-tiles-editor__tab-note' }, does));
      }));

      // What a breakpoint does, as a sentence with three ways to finish it.
      const inColumns = (columns, reversed) => {
        const next = { kind: 'columns', columns };
        if (reversed) {
          next.reversed = true;
        }
        setOverride(next, null);
      };
      const stepper = override && override.kind === 'columns' && h('span', { className: 'canvas-tiles-editor__stepper' },
        h('button', {
          type: 'button', className: 'canvas-tiles-editor__button', 'aria-label': 'Fewer columns',
          disabled: override.columns <= 1,
          onClick: () => inColumns(override.columns - 1, override.reversed),
        }, '−'),
        h('span', { 'aria-live': 'polite' }, override.columns === 1 ? '1 column' : override.columns + ' columns'),
        h('button', {
          type: 'button', className: 'canvas-tiles-editor__button', 'aria-label': 'More columns',
          disabled: override.columns >= maxCols,
          onClick: () => inColumns(override.columns + 1, override.reversed),
        }, '+'),
        // The last tile first: for a picture that should come before its text.
        (offers('reversed') || override.reversed) && h('button', {
          type: 'button',
          role: 'switch',
          'aria-checked': override.reversed ? 'true' : 'false',
          className: 'canvas-tiles-editor__button canvas-tiles-editor__switch',
          title: 'Show the last tile first',
          onClick: () => inColumns(override.columns, !override.reversed),
        }, 'Reversed')
      );
      const menu = (label, chosen, options, onChange) => h('select', {
        className: 'canvas-tiles-editor__select',
        'aria-label': label,
        value: chosen,
        onChange: (e) => onChange(e.target.value),
      }, options.map((option) => h('option', { key: option[0], value: option[0] }, option[1])));
      const sizes = ['small', 'medium', 'large'].map((size) => [size, sizeWords[size]]);
      const fitControls = (size, onChange) => h('div', { className: 'canvas-tiles-editor__controls' },
        h('span', null, 'Each column at least'),
        menu('Least width of a column', size, sizes, onChange)
      );
      const flowNote = 'The tiles follow each other in order. The preview shows how many fit side by side.';
      const sentence = point ? describe(point) : '';
      const choices = point ? h('div', { className: 'canvas-tiles-editor__when' },
        h('p', { className: 'canvas-tiles-editor__sentence' }, sentence),
        menu(sentence, override.kind, [
          ['inherit', flowing ? 'the default: as many columns as fit' : 'the default layout'],
          ['columns', 'tiles in columns'],
          ['auto', 'as many columns as fit', 'fit'],
          ['swipe', 'one row to swipe through', 'swipe'],
          ['custom', 'a layout of its own', 'own_layout'],
        ].filter((option) => !option[2] || offers(option[2]) || option[0] === override.kind), setMode),
        override.kind === 'columns' && h('div', { className: 'canvas-tiles-editor__controls' }, stepper),
        override.kind === 'auto' && fitControls(override.size, (size) => setOverride({ kind: 'auto', size }, null)),
        override.kind === 'auto' && h('p', { className: 'canvas-tiles-editor__note' }, flowNote),
        override.kind === 'swipe' && h('p', { className: 'canvas-tiles-editor__note' },
          'The tiles sit side by side and scroll sideways. One tile and the start of the next are in view.')
      ) : (offers('fit') || flowing) && h('div', { className: 'canvas-tiles-editor__when' },
        menu('How the tiles are laid out', flowing ? 'auto' : 'grid', [
          ['grid', 'Tiles arranged in a grid'],
          ['auto', 'Tiles in as many columns as fit'],
        ], (kind) => setAlways(kind === 'auto' ? { kind: 'auto', size: 'medium' } : null)),
        flowing && fitControls(always.size, (size) => setAlways({ kind: 'auto', size })),
        flowing && h('div', { className: 'canvas-tiles-editor__controls' },
          h('span', { className: 'canvas-tiles-editor__stepper' },
            h('button', {
              type: 'button', className: 'canvas-tiles-editor__button', 'aria-label': 'Remove the last tile',
              disabled: total <= 1 || kids[total - 1] === '1',
              title: kids[total - 1] === '1'
                ? 'Tile ' + total + ' has content. Empty it first, or delete it on the page.'
                : 'Remove the last tile',
              onClick: () => changeTiles(-1),
            }, '−'),
            h('span', { 'aria-live': 'polite' }, plural(total, 'tile')),
            h('button', {
              type: 'button', className: 'canvas-tiles-editor__button', 'aria-label': 'Add a tile',
              title: 'Add a tile', onClick: () => changeTiles(1),
            }, '+')
          )
        ),
        flowing && h('p', { className: 'canvas-tiles-editor__note' }, flowNote)
      );

      // The rows where the border after a column runs between tiles; a merged
      // tile lies across it in the other rows. A border that can be dragged
      // shows a short line there, so it can be found without pointing at it.
      const openRuns = (i) => {
        const runs = [];
        range(rowCount).forEach((r) => {
          if (cells.some((t) => t.c0 <= i && t.c1 > i && t.r0 <= r && t.r1 >= r)) {
            return;
          }
          const last = runs[runs.length - 1];
          if (last && last.to === r - 1) {
            last.to = r;
          }
          else {
            runs.push({ from: r, to: r });
          }
        });
        return runs;
      };

      const diagram = h('div', {
        ref: diagramRef,
        className: 'canvas-tiles-editor__diagram' + (editable ? '' : ' is-fixed'),
        style: { gridTemplateColumns: tracks, gridTemplateRows: repeat(rowCount) },
        onPointerMove,
        onPointerDown: (e) => { pressedGap.current = e.target === e.currentTarget; },
        // Only a click on the background (the gaps) clears. A drag from one
        // tile to another also ends in a click on this element, because the
        // browser sends it to what both tiles share; that one must not clear.
        onClick: (e) => {
          if (e.target === e.currentTarget && pressedGap.current) {
            setSel(null);
          }
        },
      },
        cells.map((t) => {
          const isSel = selected.indexOf(t) !== -1;
          let state = '';
          if (!t.n) {
            state = ' is-empty';
          }
          else if (t.n > kids.length) {
            state = ' is-missing';
          }
          else if (kids[t.n - 1] === '1') {
            state = ' has-content';
          }
          if (doomed && inLine(t, doomed)) {
            // Tiles in a breakpoint layout are moved, never deleted.
            state += !point && t.n && onlyInLine(t, doomed) ? ' is-doomed' : ' is-shrinking';
          }
          if (t.n && t.n === pointed) {
            state += ' is-pointed';
          }
          if (lit && inLine(t, lit)) {
            state += ' is-lit';
          }
          const label = t.n ? 'Tile ' + t.n + (kids[t.n - 1] === '1' ? ', has content' : '') : 'Empty cell';
          return h('button', {
            key: cellKey(t),
            type: 'button',
            'data-tile': cellKey(t),
            disabled: !editable,
            className: 'canvas-tiles-editor__tile' + (isSel ? ' is-selected' : '') + state,
            'aria-pressed': isSel ? 'true' : 'false',
            'aria-label': label,
            title: label + (opens(t) ? '. Double-click to open its settings.' : ''),
            style: { gridRow: lines(t.r0, t.r1), gridColumn: lines(t.c0, t.c1) },
            onPointerDown: onPointerDown(t),
            onPointerEnter: onPointerEnter(t),
            onPointerLeave: () => pointTo(null),
            onFocus: () => pointTo(t),
            onBlur: () => pointTo(null),
            onClick: onTileClick(t),
            onKeyDown: onTileKeyDown(t),
            onDoubleClick: () => { if (!swapFrom) { open(t); } },
          }, t.n ? h('span', { className: 'canvas-tiles-editor__number' }, String(t.n)) : null);
        }),
        // Only the border between two shares of the width can be dragged.
        editable && offers('resize') && borders.map((left, i) => !columnKinds[i] && !columnKinds[i + 1] && h('div', {
          key: 'resize' + i,
          className: 'canvas-tiles-editor__resize' + (drag && drag.index === i ? ' is-active' : ''),
          role: 'separator',
          tabIndex: 0,
          'aria-orientation': 'vertical',
          'aria-label': 'Border between columns ' + (i + 1) + ' and ' + (i + 2),
          'aria-valuenow': shares[i],
          'aria-valuemin': least,
          'aria-valuemax': shares[i] + shares[i + 1] - least,
          title: 'Drag to resize the columns',
          style: { left },
          onPointerDown: startResize(i),
          onKeyDown: nudge(i),
        }, openRuns(i).map((run) => h('span', {
          key: run.from,
          className: 'canvas-tiles-editor__resize-mark',
          'aria-hidden': 'true',
          // Rows are equally tall with a gap of 4px between them.
          style: {
            top: 'calc(' + run.from + ' * (100% + 4px) / ' + rowCount + ' + 6px)',
            height: 'calc(' + (run.to - run.from + 1) + ' * (100% + 4px) / ' + rowCount + ' - 16px)',
          },
        }))))
      );

      return h('div', { className: 'canvas-tiles-editor__grid-editor', onKeyDown },
        tabBar,
        choices,
        hasPresets && h('button', {
          type: 'button',
          className: 'canvas-tiles-editor__toggle',
          ref: presetsToggle,
          'aria-expanded': showPresets ? 'true' : 'false',
          onClick: togglePresets,
        }, 'Presets'),
        hasPresets && showPresets && presets.length > 0 && h('div', {
          className: 'canvas-tiles-editor__presets', role: 'group', 'aria-label': 'Layout presets',
        },
          presets.map((p) => h(Preset, {
            key: p.id,
            preset: p,
            pressed: isCurrent(p),
            onPick: () => applyPreset(p),
          }))
        ),
        hasPresets && showPresets && savedHere.length > 0 && h('ul', {
          className: 'canvas-tiles-editor__saved', 'aria-label': 'Saved presets',
        },
          savedHere.map((p) => h('li', { key: p.id, className: 'canvas-tiles-editor__saved-item' },
            h(Preset, { preset: p, pressed: isCurrent(p), onPick: () => applyPreset(p), picture: true }),
            h('button', {
              type: 'button',
              className: 'canvas-tiles-editor__saved-name',
              'aria-pressed': isCurrent(p) ? 'true' : 'false',
              onClick: () => applyPreset(p),
            }, p.label),
            canSave && h('button', {
              type: 'button',
              className: 'canvas-tiles-editor__saved-delete',
              'aria-label': 'Delete preset ' + p.label,
              title: 'Delete preset',
              onClick: () => { closePresetStep(); setPresetStep({ kind: 'delete', id: p.id, label: p.label }); },
            }, '×')
          ))
        ),
        hasPresets && showPresets && canSave && !point && !presetStep && h('button', {
          type: 'button',
          className: 'canvas-tiles-editor__link canvas-tiles-editor__save-preset',
          onClick: () => setPresetStep({ kind: 'save' }),
        }, 'Save this layout as a preset'),
        presetStep && presetStep.kind === 'save' && h('div', { className: 'canvas-tiles-editor__preset-form' },
          h('input', {
            type: 'text',
            value: presetName,
            maxLength: settings().presetNameLength || 60,
            autoFocus: true,
            placeholder: 'Name of the preset',
            'aria-label': 'Name of the preset',
            onChange: (e) => setPresetName(e.target.value),
            onKeyDown: (e) => {
              // Keep Enter from submitting the settings form of Canvas.
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                savePreset();
              }
            },
          }),
          button('Save', savePreset, 'Save for everyone who edits pages'),
          link('Cancel', closePresetStep)
        ),
        presetStep && presetStep.kind === 'delete' && h('p', { className: 'canvas-tiles-editor__note' },
          'Delete the preset "' + presetStep.label + '" for everyone? ',
          link('Delete', () => sendStep('DELETE', '/' + encodeURIComponent(presetStep.id), null)),
          ' ',
          link('Cancel', closePresetStep)
        ),
        presetError && h('p', { className: 'canvas-tiles-editor__note canvas-tiles-editor__note--error', role: 'alert' },
          presetError),
        pictured && h('div', { className: 'canvas-tiles-editor__frame' },
          editable && colCount > minCols && h('div', {
            className: 'canvas-tiles-editor__rail canvas-tiles-editor__rail--cols',
            style: { gridTemplateColumns: tracks },
          }, range(colCount).map((c) => removeBtn('column', c, () => commit(Model.removeColumn(model, c), null)))),
          editable && rowCount > minRows && h('div', {
            className: 'canvas-tiles-editor__rail canvas-tiles-editor__rail--rows',
            style: { gridTemplateRows: repeat(rowCount) },
          }, range(rowCount).map((r) => removeBtn('row', r, () => commit(Model.removeRow(model, r), null)))),
          diagram,
          editable && h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__add canvas-tiles-editor__add--column',
            'aria-label': 'Add column',
            title: addColTitle,
            disabled: !addCol,
            onClick: () => commit(addCol, null),
          }, '+'),
          editable && h('button', {
            type: 'button',
            className: 'canvas-tiles-editor__add canvas-tiles-editor__add--row',
            'aria-label': 'Add row',
            title: addRowTitle,
            disabled: !addRow,
            onClick: () => commit(addRow, null),
          }, '+')
        ),
        // What the selection can do sits right under the diagram; the
        // quieter controls follow.
        editable && h('div', { className: 'canvas-tiles-editor__actions' },
          actions,
          // Always there, so a screen reader announces the hint when it changes.
          h('p', { className: 'canvas-tiles-editor__hint', 'aria-live': 'polite' }, hint || null)
        ),
        pictured && widthControls,
        pictured && heightControls,
        notes,
        !(flowing && !point) && h('p', { className: 'canvas-tiles-editor__count' },
          plural(total, 'tile'),
          withContent > 0 && h('span', { className: 'canvas-tiles-editor__legend' },
            h('span', { className: 'canvas-tiles-editor__dot', 'aria-hidden': 'true' }),
            withContent + ' with content')
        ),
        outline && h('style', null, outline)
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
