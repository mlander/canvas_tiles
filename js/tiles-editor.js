/**
 * @file
 * Visual grid editor for the Canvas Tiles layout input.
 *
 * Wraps Canvas' 'drupal-canvas-input' React component. Inputs carrying the
 * data-canvas-tiles-areas attribute get a hidden native input plus a grid
 * editor; every other input renders unchanged. Edits are written to the native
 * input through its prototype setter plus bubbling events, which is what makes
 * Canvas update its state, preview and undo history.
 */
(function () {
  'use strict';

  const ATTR = 'data-canvas-tiles-areas';
  const WRAPPED_FLAG = '__canvasTilesWrapped';
  const POLL_MS = 50;
  const GIVE_UP_MS = 60000;
  const SYNC_MS = 200;

  function ready() {
    return window.React && window.Drupal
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

    function setNativeValue(input, value) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function TilesField(props) {
      const ref = React.useRef(null);
      const [value, setValue] = React.useState('');

      const getInput = () => (ref.current ? ref.current.querySelector('input') : null);

      // Re-read the native input so undo/redo and external edits reach the
      // editor. State only changes when the value really differs.
      React.useEffect(function () {
        const read = function () {
          const input = getInput();
          if (input) {
            setValue((prev) => (prev === input.value ? prev : input.value));
          }
        };
        read();
        const id = setInterval(read, SYNC_MS);
        return () => clearInterval(id);
      }, []);

      const onChange = React.useCallback(function (next) {
        const input = getInput();
        if (input) {
          setNativeValue(input, next);
        }
        setValue(next);
      }, []);

      return h('div', { className: 'canvas-tiles-editor', ref },
        h('div', { className: 'canvas-tiles-editor__native' }, h(Original, props)),
        h(GridEditor, { value, onChange })
      );
    }

    /** Renders one miniature or full grid of tiles. */
    function tileStyle(name) {
      return { gridArea: name };
    }

    function areasOf(model) {
      return model.rows.map((row) => '"' + row.join(' ') + '"').join(' ');
    }

    function cellNumber(name) {
      return String(parseInt(name.slice(1), 10));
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
      }, Model.tiles(model).map((t) => h('span', { key: t.name, style: tileStyle(t.name) })));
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

    function GridEditor({ value, onChange }) {
      const model = Model.parse(value);
      const tiles = Model.tiles(model);
      const rowCount = model.rows.length;
      const colCount = model.rows[0].length;

      const [sel, setSel] = React.useState(null);
      const anchor = React.useRef(null);
      const dragging = React.useRef(false);

      // Drop a selection that no longer fits the grid (e.g. after undo).
      const rect = sel && sel.r1 < rowCount && sel.c1 < colCount ? Model.expandRect(model, sel) : null;
      const selected = rect ? tiles.filter((t) => inRect(t, rect)) : [];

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

      const commit = (next, nextSel) => {
        if (!next) {
          return;
        }
        setSel(nextSel || null);
        onChange(Model.serialize(next));
      };

      const tileAt = (name) => tiles.find((t) => t.name === name);
      const extendTo = (t) => {
        if (anchor.current) {
          setSel(Model.expandRect(modelRef.current, union(anchor.current, t)));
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
        if (e.shiftKey && rect) {
          anchor.current = rect;
          extendTo(t);
        }
        else {
          anchor.current = { r0: t.r0, c0: t.c0, r1: t.r1, c1: t.c1 };
          setSel(anchor.current);
        }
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
        if (e.detail !== 0) {
          return;
        }
        if (e.shiftKey && rect) {
          anchor.current = rect;
          extendTo(t);
        }
        else {
          anchor.current = { r0: t.r0, c0: t.c0, r1: t.r1, c1: t.c1 };
          setSel(anchor.current);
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
      const freeReason = 'No free tiles left (' + Model.MAX_CELLS + ' maximum)';
      const addRowTitle = addRow ? 'Add row' : freeReason;
      const addColTitle = addCol ? 'Add column'
        : (colCount >= Model.MAX_COLUMNS ? 'Maximum of ' + Model.MAX_COLUMNS + ' columns' : freeReason);

      const single = selected.length === 1 ? selected[0] : null;
      const canMerge = selected.length >= 2;
      const canSplit = !!single && Model.canSplit(model, single.name);

      const doMerge = () => {
        commit(Model.merge(model, rect), rect);
      };
      const doSplit = () => {
        commit(Model.split(model, single.name), null);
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

      return h('div', { className: 'canvas-tiles-editor__grid-editor', onKeyDown },
        h('div', { className: 'canvas-tiles-editor__presets', role: 'group', 'aria-label': 'Layout presets' },
          Model.PRESETS.map((p) => h(Preset, {
            key: p.id,
            preset: p,
            pressed: Model.serialize(model) === p.areas,
            onPick: (areas) => { setSel(null); onChange(areas); },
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
            return h('button', {
              key: t.name,
              type: 'button',
              'data-tile': t.name,
              className: 'canvas-tiles-editor__tile' + (isSel ? ' is-selected' : ''),
              'aria-pressed': isSel ? 'true' : 'false',
              'aria-label': "Tile " + cellNumber(t.name),
              style: tileStyle(t.name),
              onPointerDown: onPointerDown(t),
              onPointerEnter: onPointerEnter(t),
              onClick: onTileClick(t),
            }, h('span', { className: 'canvas-tiles-editor__number' }, cellNumber(t.name)));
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
            title: addRowTitle,
            disabled: !addRow,
            onClick: () => commit(addRow, null),
          }, '+')
        ),
        h('div', { className: 'canvas-tiles-editor__actions' },
          h('button', {
            type: 'button', className: 'canvas-tiles-editor__button',
            disabled: !canMerge, onClick: doMerge,
            title: canMerge ? 'Merge selected tiles' : 'Select two or more tiles to merge',
          }, 'Merge'),
          h('button', {
            type: 'button', className: 'canvas-tiles-editor__button',
            disabled: !canSplit, onClick: doSplit,
            title: canSplit ? 'Split into single tiles' : 'Select one merged tile to split',
          }, 'Split'),
          h('span', { className: 'canvas-tiles-editor__count' }, tiles.length + ' of ' + Model.MAX_CELLS + ' tiles')
        )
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
