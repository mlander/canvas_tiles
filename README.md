# Canvas Tiles

A grid layout for Drupal Canvas. Editors build rows and columns in a diagram,
merge cells into larger tiles and decide what the grid does at each breakpoint.
Every tile is a component with one slot that holds any other components.

Experimental. It needs Drupal 11.3 and Drupal Canvas, and does not patch Canvas.

## What editors get

- **A diagram** of the grid in the component form. Add and remove rows and
  columns, drag across cells to merge them, split, swap, resize columns.
- **Presets**, including layouts saved on the site.
- **A layout per breakpoint**: the default layout, tiles in a number of columns
  (optionally last tile first), as many columns as fit, one row to swipe
  through, or an arrangement of its own.
- **Tiles in as many columns as fit**, at every width, with no breakpoints.
- **Links to the page preview**: pointing at a tile outlines it in the preview
  and the other way round, and the editor follows the preview to the breakpoint
  it shows.
- **Canvas keeps working as usual.** Deleting, duplicating or dropping a
  component in a grid by hand keeps the grid in order, and one Undo reverts it.

- **A height per row**: the same as the grid, as tall as its content, as tall
  as the tallest row, at least short, medium or tall, or a tile shape. Set
  under the diagram, one line per row.

The `Tiles` component also has a gap, a row gap, a tile shape (none, square,
4 by 3 or 16 by 9) and a content position (top,
middle, bottom, top with the last item at the bottom, which lines up buttons
across a row, or stretched to fill the tile).

## Components

| Component | Purpose |
|---|---|
| `canvas_tiles:tiles` | The grid. One layout prop, one slot. |
| `canvas_tiles:tile` | A plain tile. One slot, a switch to stay in view while the page scrolls, and a content position and a gap between its items: each the same as the grid, or its own. |

Every setting of both components has a value: Canvas fills them in for a new
grid or tile, and for one placed before a setting existed. A template that
embeds them directly passes all of them.

The `canvas_tiles_example` submodule shows a tile with settings of its own
(`panel`), a grid with a heading and its own settings (`section`) and a
component with two grids (`split`).

## A tile of your own

Any component with a slot can be a tile. Declare it in its `*.component.yml`:

```yaml
thirdPartySettings:
  canvas_tiles:
    tile: true
    # Optional. The slot that takes the content; the first slot when left out.
    slot: content
    # Optional. Grids that name no tile are made of this component.
    default: true
```

To follow the content position of the grid, lay out the tile with the value
the grid sets, and put the slot in an element with the class
`canvas-tile__content`:

```css
.my-tile {
  display: flex;
  flex-direction: column;
  justify-content: var(--canvas-tiles-align, flex-start);
}
```

```twig
<div{{ attributes.addClass('my-tile') }}>
  <div class="canvas-tile__content">
    {% block content %}{% endblock %}
  </div>
</div>
```

The inner element is only as tall as the content. Without it a component that
asks for the full height of what is around it (`height: 100%`, `flex: 1`, as
many cards do) fills the tile at every position. With it such a component
keeps its own height, and fills the tile only where the position is
"Stretched to fill the tile".

The content position on the grid is the default for all its tiles. The plain
Tile has the same setting to replace it for one tile. A tile of your own can
offer that too: give the tile one of the classes `canvas-tile--align-top`,
`-center`, `-bottom`, `-last-bottom` or `-stretch` from a prop of its own.
The gap between the items of a tile works the same way: the grid sets
`--canvas-tiles-item-gap` for all its tiles, the element with the class
`canvas-tile__content` uses it, and the classes `canvas-tile--gap-none`,
`-small`, `-medium` and `-large` replace it for one tile.

## A grid of your own

A component is a grid when it has a prop of the layout type. It may have
several, one per slot.

```yaml
props:
  type: object
  required: [layout]
  properties:
    layout:
      type: string
      title: Layout
      $ref: json-schema-definitions://canvas_tiles.module/layout
      examples: ['t1 t2 t3']
slots:
  tiles:
    title: Tiles
libraryOverrides:
  dependencies:
    - core/components.canvas_tiles--tiles
```

In the template, `canvas_tiles()` turns the layout into the attributes of the
grid element and a style element:

```twig
{% set grid = canvas_tiles(layout) %}
<div{{ attributes.addClass(grid.container) }}>
  <div{{ grid.attributes.addClass('canvas-tiles') }}>
    {% block tiles %}{% endblock %}
    {{ grid.style }}
  </div>
</div>
```

- `grid.container` goes on an element that is as wide as the grid. Breakpoints
  that only ask for a width are measured on that element, not on the window, so
  a grid in a narrow column responds to the column.
- `grid.attributes` holds the class the generated rules apply to. When the
  layout shows a row to swipe through at some width, the grid scrolls
  sideways, so the attributes also make it reachable with the keyboard
  (`tabindex="0"`) and give it a role and a name. This is one more stop for
  the Tab key, also at widths where the grid does not scroll.
- `grid.class` and `grid.swipes` give the class and the swipe flag on their
  own, for a template that builds the grid element by hand.

### Settings on the layout prop

Everything about a grid that the theme decides goes on the prop, under
`x-canvas-tiles`. All of it is optional.

```yaml
layout:
  type: string
  $ref: json-schema-definitions://canvas_tiles.module/layout
  x-canvas-tiles:
    # The slot that holds the tiles. Without it the layout props take the
    # slots in order.
    slot: tiles
    # The component the tiles are made of. Without it: the tile declared as
    # the default, else the plain Tile.
    tile: 'mytheme:panel'
    # Column widths snap to this many units. 12 when left out.
    units: 12
    # The narrowest a column can be made, in units. A sixth of the units when
    # left out. This also limits how many columns fit.
    # "fixed" lists the fixed widths a column can be given, in place of
    # narrow, medium and wide: a name, a label for editors and a width.
    column_width:
      min: 2
      fixed:
        icons: { label: 'Icons', width: 4rem }
        sidebar: { label: 'Sidebar', width: 20rem }
    # "least" lists the least heights a row can be given, in place of short,
    # medium and tall: a name, a label for editors and a height.
    row_height:
      least:
        banner: { label: 'Banner', height: 12rem }
        hero: { label: 'Hero', height: 70vh }
    # How many columns and rows the default layout may have.
    columns: { min: 2, max: 4 }
    rows: { max: 3 }
    # Presets offered in place of the built-in ones.
    presets:
      - { label: 'Feature', layout: 't1 t1 t2 | t3 t4 t2 / 6 3 3' }
      - { label: 'Pair', layout: 't1 t2 @small: 1 reversed' }
    # Parts of the editor to leave out. Each is on unless set to false.
    editor:
      presets: false
      save_presets: false
      breakpoints: false
      fit: false
      swipe: false
      reversed: false
      own_layout: false
      resize: false
      column_widths: false
      row_heights: false
      merge: false
      swap: false
```

The limits and the `editor` settings change what the editor offers. They do not
change how a stored layout is shown.

### Fixed column widths

An editor can make a column a fixed width instead of a share of the grid.
Without `fixed` the choices are narrow, medium and wide (12rem, 18rem, 24rem).
With `fixed` the grid offers its own list and no others.

- The name is lower case letters, digits and `_`, starting with a letter, up
  to 32 characters. `fit` is taken.
- The width is a number with `rem`, `em`, `px`, `ch` or `%`. An entry with
  anything else is left out.
- A layout stores the name, not the width. Changing a width here changes every
  grid that uses the name. A name that is removed here shows as a share of the
  width until an editor picks another.
- Each width is also the fallback of a CSS variable,
  `--canvas-tiles-column-<name>`, so a theme can still change it in CSS.
- A fixed column is never wider than the grid.

`canvas_tiles(layout)` finds the widths of the prop that holds the layout. In
a component with two layout props that name different widths and may hold the
same layout, pass the name of the prop: `canvas_tiles(main_layout, 'main_layout')`.

### Row heights

An editor can give a row a height of its own. Without `least` the choices are
short, medium and tall (8rem, 16rem, 24rem). With `least` the grid offers its
own list and no others. The rules are those of the fixed column widths:

- The same names are allowed. Five are taken: `equal` (a row as tall as the
  tallest row set to equal), `auto` (a row as tall as its content) and the
  shapes `square`, `landscape` (4 by 3) and `wide` (16 by 9).
- The height is a number with `rem`, `em`, `px`, `vh`, `svh` or `dvh`.
- A layout stores the name. A name that is removed shows as a row that
  follows the grid.
- Each height is the fallback of a CSS variable, `--canvas-tiles-row-<name>`.
- A height is the least a row gets. A row grows when its content is taller.

A row without a height of its own takes `--canvas-tiles-row`, which is
`auto` (as tall as its content) unless a style sheet sets it. A row of empty
tiles then has no height on the published page; in the editor the empty slot
of Canvas gives it one. The tile shape of the
`Tiles` component sets it: the shape on the grid is the default for all rows,
and a height or shape on a row replaces it for that row. The shape on the grid
is also the only one that applies where a layout has no rows to list: tiles in
a number of columns, as many columns as fit, and a row to swipe through.

### Classes for a grid of your own

The `Tiles` component puts these classes on the grid element. A grid of your
own can use the same ones.

| Class | Effect |
|---|---|
| `canvas-tiles--gap-small`, `-medium`, `-large` | The gap. |
| `canvas-tiles--row-gap-none`, `-small`, `-medium`, `-large` | A row gap of its own. |
| `canvas-tiles--rows-equal` | All rows as tall as the tallest. Not offered by `Tiles`: an editor sets row heights in the layout. For a grid of your own. |
| `canvas-tiles--rows-small`, `-medium`, `-large` | A least height for all rows. Also for a grid of your own. |
| `canvas-tiles--rows-square`, `-4-3`, `-16-9` | A tile of one cell has this shape, unless its content is taller. This holds for columns of equal width and the default swipe width; rows are sized from the average column. |
| `canvas-tiles--align-center`, `-bottom` | Where content sits in a tile. |
| `canvas-tiles--align-last-bottom` | Content at the top, the last item of each tile at the bottom. |
| `canvas-tiles--item-gap-small`, `-medium`, `-large` | The space between the items inside each tile. |
| `canvas-tiles--align-stretch` | The items of each tile grow to fill its height. What is inside an item has to fill it in turn, for example with `height: 100%`. |

## Breakpoints

The breakpoints of a grid come from the default theme (then its base themes),
from the group `THEME.canvas_tiles` in `THEME.breakpoints.yml`. Without that
group there is one built-in breakpoint: at most 40rem wide, one column.

```yaml
mytheme.canvas_tiles.medium:
  label: Medium
  mediaQuery: '(max-width: 60rem)'
  weight: 0
  group: mytheme.canvas_tiles
mytheme.canvas_tiles.small:
  label: Small
  mediaQuery: '(max-width: 40rem)'
  weight: 1
  group: mytheme.canvas_tiles
  # Optional. What the breakpoint does until an editor decides otherwise.
  canvas_tiles:
    columns: 1
```

A query made only of `min-width` and `max-width` is measured on the grid. Any
other query is measured on the window. Later breakpoints win. The name
`default` is taken: it stands for every width.

## CSS variables

| Variable | Default | Sets |
|---|---|---|
| `--canvas-tiles-gap-small`, `-medium`, `-large` | grow with the grid, up to 0.5rem, 1.5rem, 3rem | The gaps. |
| `--canvas-tiles-row-small`, `-medium`, `-large` | 8rem, 16rem, 24rem | The least row heights. A grid with heights of its own has one variable per name. |
| `--canvas-tiles-row` | `auto` | The height of a row without one of its own in the layout. |
| `--canvas-tiles-fit-small`, `-medium`, `-large` | 12rem, 16rem, 24rem | The least column width where as many columns as fit are shown. |
| `--canvas-tiles-column-small`, `-medium`, `-large` | 12rem, 18rem, 24rem | The width of a fixed column. A grid with fixed widths of its own has one variable per name. |
| `--canvas-tiles-swipe-width` | 80% | The width of a tile in a row to swipe through. |
| `--canvas-tiles-sticky-top` | 1rem | How far from the top a sticky tile stays. |

## The layout format

The layout prop holds one string.

```
t1 t1 t2 | t3 t4 t2 / 6 3:fit 3 @medium: 2 @small: 1 reversed
```

- **Rows** are separated by ` | `, cells by a space. A cell is `t<number>` or
  `.` for an empty cell. The component in position *k* of the slot is tile *k*.
  A tile must be a rectangle.
- **Column widths** may follow after ` / `, one whole number per column. A
  number may carry `:fit` (as wide as its content) or `:` and the name of a
  fixed width: `small`, `medium`, `large`, or a name the layout prop lists.
- **Row heights** may follow after another ` / `, one per row: `.` for a row
  that follows the grid, `auto` for a row as tall as its content, `equal` for
  a row as tall as the tallest row set to equal, a shape (`square`,
  `landscape`, `wide`), or the name of a least height: `small`, `medium`,
  `large`, or a name the layout prop lists. Widths start with a digit and heights never do, so
  either can be left out: `t1 t2 | t3 t4 / large .`.
- **A part per breakpoint** may follow: ` @<name>: ` (the name in lower case
  letters, digits and `_`, starting with a letter) and then one of
  - another arrangement,
  - a number of columns from 1 to 12, optionally followed by ` reversed`,
  - `auto small`, `auto medium` or `auto large`: as many columns as fit,
  - `swipe`: one row to swipe through,
  - `inherit`: the default layout.
- `@default: auto medium` lets the tiles follow each other at every width.
  Under the name `default` only `auto` means something.
- Tile numbers and column widths go up to 9999, and a layout is at most 4000
  characters long. A part that cannot be read is dropped; a layout whose rows
  cannot be read is shown as two by two.

`reversed` changes the order on screen only. Screen readers and the Tab key
still follow the tile numbers, so use it for tiles without links or buttons, or
where either order reads well.

## Saved presets

Editors with the permission "Save and delete Canvas Tiles layout presets" can
save the layout of a grid as a preset. Presets are stored in the configuration
object `canvas_tiles.presets`, so every editor sees them and they deploy with
the site. Saving one on a live site changes configuration there.

## How it works, and what it depends on

- The diagram replaces the form input of the layout prop. Canvas has no
  supported way yet for a module to register an input of its own, so the module
  wraps the input component Canvas uses.
- An edit changes the layout string and the list of tiles together, in one
  update of the Canvas store, which Canvas publishes for extensions.
- Canvas recognizes a prop type only when a prop is exactly that type. A layout
  prop with settings is therefore recognized by the pattern of the type.

These rest on parts of Canvas that are not a public API yet and may change.

## Tests

```
node tests/js/tiles-model.test.js
vendor/bin/phpunit -c web/core/phpunit.xml.dist web/modules/custom/canvas_tiles/tests/src/Unit
```
