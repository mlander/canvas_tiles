<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles;

/**
 * A parsed Tiles layout: a base arrangement plus per-breakpoint overrides.
 *
 * The string format is described by this grammar:
 * @code
 * layout      := arrangement ( " @" name ": " override )*
 * name        := [a-z][a-z0-9_]*
 * override    := arrangement | columns ( " reversed" )? | "auto " size
 *                | "swipe" | "inherit"
 * columns     := 1 to 12
 * size        := "small" | "medium" | "large"
 * arrangement := rows ( " / " widths )?
 * rows        := row ( " | " row )*
 * row         := cell ( " " cell )*
 * cell        := "t" number | "."
 * widths      := width ( " " width )*
 * width       := number ( ":" ( "fit" | size ) )?
 * number      := 1 to 9999, without leading zeros
 * @endcode
 *
 * Under the name "default", which stands for every width, only "auto" means
 * something; any other override there is dropped. An override that cannot be
 * read is dropped as well, and the rest of the layout stays. The model in
 * js/tiles-model.js reads the same strings the same way; the two share the
 * cases in tests/fixtures/layouts.json.
 *
 * This class has no Drupal dependencies.
 */
final class Layout {

  /**
   * The layout used when a value cannot be parsed.
   */
  public const DEFAULT = 't1 t2 | t3 t4';

  /**
   * The name of the CSS container a grid measures itself against.
   *
   * An element with the class "canvas-tiles-container" around the grid is
   * that container.
   */
  public const CONTAINER = 'canvas-tiles';

  /**
   * The name that stands for "at every width" where breakpoints are named.
   *
   * A layout can say there that its tiles follow each other in order, in
   * place of the arrangement. A breakpoint of a theme cannot have this name.
   */
  public const ALWAYS = 'default';

  /**
   * The least widths of a column where as many columns as fit are shown.
   *
   * Each is the fallback of a CSS variable a theme can set:
   * --canvas-tiles-fit-small, -medium and -large.
   */
  private const FIT = ['small' => '12rem', 'medium' => '16rem', 'large' => '24rem'];

  /**
   * The fixed widths a column can have where a grid names none of its own.
   *
   * Each is the fallback of a CSS variable a theme can set:
   * --canvas-tiles-column-small, -medium and -large.
   */
  public const COLUMN = ['small' => '12rem', 'medium' => '18rem', 'large' => '24rem'];

  /**
   * The pattern of the name of a fixed width or a row height.
   */
  public const KIND = '[a-z][a-z0-9_]{0,31}';

  /**
   * The least heights a row can have where a grid names none of its own.
   *
   * Each is the fallback of a CSS variable a theme can set:
   * --canvas-tiles-row-small, -medium and -large.
   */
  public const ROW = ['small' => '8rem', 'medium' => '16rem', 'large' => '24rem'];

  /**
   * The height of a row that is as tall as the tallest row marked this way.
   */
  public const EQUAL = 'equal';

  /**
   * The height of a row that is as tall as its content.
   *
   * It holds whatever the grid sets for its rows.
   */
  public const CONTENT = 'auto';

  /**
   * The shapes a row can give its tiles: how many times wider than tall.
   *
   * A row of a shape is at least as tall as a column is wide, divided by
   * this number. The style sheet of the Tiles component uses the same
   * numbers for the shape of a whole grid.
   */
  public const SHAPES = ['square' => '1', 'landscape' => '1.3333', 'wide' => '1.7778'];

  /**
   * The row heights with a meaning of their own: a grid cannot name these.
   */
  public const ROW_WORDS = [self::EQUAL, self::CONTENT, 'square', 'landscape', 'wide'];

  /**
   * The height of a row that has none of its own.
   *
   * A style sheet sets --canvas-tiles-row for all such rows of a grid, as the
   * Tiles component does for a tile shape.
   */
  private const PLAIN_ROW = 'var(--canvas-tiles-row,minmax(4rem,auto))';

  /**
   * What undoes a row to swipe through on the grid element.
   */
  private const NO_SWIPE = ';grid-auto-flow:row;grid-auto-columns:auto;overflow-x:visible;scroll-snap-type:none';

  /**
   * The largest number of columns a layout may have.
   */
  public const MAX_COLUMNS = 12;

  /**
   * The longest layout string that is read.
   *
   * Far more than an editor can build by hand; it keeps a string made to be
   * huge from being parsed, stored and sent to every editor.
   */
  public const MAX_LENGTH = 4000;

  /**
   * Constructs a layout.
   *
   * @param array{rows: list<list<string>>, widths: list<int>|null, kinds: list<string>|null, heights: list<string>|null} $base
   *   The base arrangement.
   * @param array<string, array{type: string, columns?: int, reversed?: bool, size?: string, arrangement?: array{rows: list<list<string>>, widths: list<int>|null, kinds: list<string>|null, heights: list<string>|null}}> $overrides
   *   The overrides keyed by breakpoint name, in the order they were parsed.
   *   The type is one of "columns", "auto", "swipe", "inherit" or
   *   "arrangement".
   */
  private function __construct(
    private readonly array $base,
    private readonly array $overrides,
  ) {}

  /**
   * Parses a layout string.
   *
   * @param string $value
   *   The layout string.
   *
   * @return self|null
   *   The layout, or NULL when the string is too long or the base arrangement
   *   is invalid. Invalid overrides are dropped.
   */
  public static function parse(string $value): ?self {
    if (strlen($value) > self::MAX_LENGTH) {
      return NULL;
    }
    $parts = preg_split('/\s+@/', trim($value));
    if ($parts === FALSE) {
      return NULL;
    }
    $base = self::parseArrangement((string) array_shift($parts));
    if ($base === NULL) {
      return NULL;
    }
    $overrides = [];
    foreach ($parts as $part) {
      if (!preg_match('/^([a-z][a-z0-9_]*):\s*(.+)$/s', trim($part), $match)) {
        continue;
      }
      $override = self::parseOverride($match[2]);
      // At every width tiles either keep the arrangement or follow each
      // other in as many columns as fit; nothing else is offered there.
      if ($override === NULL || ($match[1] === self::ALWAYS && $override['type'] !== 'auto')) {
        continue;
      }
      // The last override with a given name wins and keeps the first place.
      $overrides[$match[1]] = $override;
    }
    return new self($base, $overrides);
  }

  /**
   * Returns the layout in canonical spacing.
   *
   * @return string
   *   The base arrangement first, then the overrides in the order parsed.
   */
  public function normalized(): string {
    $parts = [self::serializeArrangement($this->base)];
    foreach ($this->overrides as $name => $override) {
      $text = match ($override['type']) {
        'columns' => $override['columns'] . (empty($override['reversed']) ? '' : ' reversed'),
        'arrangement' => self::serializeArrangement($override['arrangement']),
        'auto' => 'auto ' . $override['size'],
        'swipe' => 'swipe',
        default => 'inherit',
      };
      $parts[] = '@' . $name . ': ' . $text;
    }
    return implode(' ', $parts);
  }

  /**
   * Tells whether the tiles are shown as a row to swipe through anywhere.
   *
   * A grid that scrolls sideways has to be reachable with the keyboard.
   */
  public function swipes(): bool {
    return $this->uses(static fn (array $override): bool => $override['type'] === 'swipe');
  }

  /**
   * Returns the names of the breakpoints this layout overrides.
   *
   * @return list<string>
   *   The breakpoint names, in the order parsed.
   */
  public function overrideNames(): array {
    return array_map('strval', array_keys($this->overrides));
  }

  /**
   * Tells whether a column of this layout has a fixed width.
   *
   * @return bool
   *   TRUE when a column carries the name of a fixed width.
   */
  public function hasFixedColumns(): bool {
    $named = static fn (?array $arrangement): bool => array_diff($arrangement['kinds'] ?? [], ['', 'fit']) !== [];
    if ($named($this->base)) {
      return TRUE;
    }
    foreach ($this->overrides as $override) {
      if ($named($override['arrangement'] ?? NULL)) {
        return TRUE;
      }
    }
    return FALSE;
  }

  /**
   * Tells whether a row of this layout has a height of its own.
   *
   * @param bool $named
   *   TRUE to only count the heights a grid names, not the heights with a
   *   meaning of their own: equal rows, the height of the content, a shape.
   *
   * @return bool
   *   TRUE when a row carries a height.
   */
  public function hasRowHeights(bool $named = FALSE): bool {
    $skip = $named ? ['', ...self::ROW_WORDS] : [''];
    $tall = static fn (?array $arrangement): bool => array_diff($arrangement['heights'] ?? [], $skip) !== [];
    if ($tall($this->base)) {
      return TRUE;
    }
    foreach ($this->overrides as $override) {
      if ($tall($override['arrangement'] ?? NULL)) {
        return TRUE;
      }
    }
    return FALSE;
  }

  /**
   * Returns the number of columns of the base arrangement.
   *
   * @return int
   *   The column count.
   */
  public function columnCount(): int {
    return count($this->base['rows'][0]);
  }

  /**
   * Builds the CSS for this layout.
   *
   * @param string $scope
   *   A CSS class name without the leading dot.
   * @param list<array{name: string, mediaQuery: string, columns: int|null}> $breakpoints
   *   The breakpoints in the order their rules should appear.
   * @param array<string, string> $fixed
   *   The fixed widths a column can have, as CSS lengths keyed by name. A
   *   column with a name that is not among them is a share of the width.
   * @param array<string, string> $heights
   *   The least heights a row can have, as CSS lengths keyed by name. A row
   *   with a name that is not among them is as tall as its content.
   *
   * @return string
   *   The CSS, without whitespace between rules.
   */
  public function toCss(
    string $scope,
    array $breakpoints,
    array $fixed = self::COLUMN,
    array $heights = self::ROW,
  ): string {
    $selector = '.' . $scope;
    // Several breakpoints can apply at once, so what one of them sets on the
    // tiles the others have to undo. Only what this layout uses is undone.
    $uses = [
      'reversed' => $this->uses(static fn (array $override): bool => !empty($override['reversed'])),
      'auto' => $this->uses(static fn (array $override): bool => $override['type'] === 'auto'),
      'swipe' => $this->uses(static fn (array $override): bool => $override['type'] === 'swipe'),
      'rows' => $this->hasRowHeights(),
    ];
    $always = $this->overrides[self::ALWAYS] ?? NULL;
    $flows = $always !== NULL;
    $css = $flows
      ? $this->flowRules($selector, $always, NULL)
      : $selector . '{' . self::gridDeclarations($this->base, $fixed, $heights, FALSE) . '}'
        . self::placements($selector, $this->base);

    foreach ($breakpoints as $breakpoint) {
      $media = self::cleanQuery($breakpoint['mediaQuery']);
      if ($media === '' || $breakpoint['name'] === self::ALWAYS) {
        continue;
      }
      // A condition on a width is measured on the grid, anything else on the
      // window.
      $width = self::widthCondition($breakpoint['mediaQuery']);
      $rule = $width === NULL ? '@media ' . $media : '@container ' . self::CONTAINER . ' ' . $width;
      $override = $this->overrides[$breakpoint['name']] ?? NULL;
      // The number of columns a breakpoint comes with is for arrangements;
      // tiles that follow each other adapt on their own.
      if ($override === NULL && !$flows && is_int($breakpoint['columns'] ?? NULL)) {
        $override = ['type' => 'columns', 'columns' => $breakpoint['columns']];
      }
      if ($override === NULL || $override['type'] === 'inherit') {
        continue;
      }
      if ($override['type'] !== 'arrangement') {
        $css .= $rule . '{' . $this->flowRules($selector, $override, $uses) . '}';
        continue;
      }
      $css .= $rule . '{' . $selector . '{' . self::gridDeclarations($override['arrangement'], $fixed, $heights, $uses['rows'])
        . ($uses['swipe'] ? self::NO_SWIPE : '') . '}'
        . self::itemReset($selector, 'arrangement', $uses)
        . self::placements($selector, $override['arrangement']) . '}';
    }
    return $css;
  }

  /**
   * Tells whether any part of this layout matches.
   *
   * @param callable(array): bool $test
   *   A test for one override.
   */
  private function uses(callable $test): bool {
    return (bool) array_filter($this->overrides, $test);
  }

  /**
   * Builds the rules for tiles that follow each other in order.
   *
   * @param string $selector
   *   The selector of the grid.
   * @param array $override
   *   An override of the type "columns", "auto" or "swipe".
   * @param array<string, bool>|null $uses
   *   What the layout uses and a breakpoint therefore has to undo, or NULL
   *   for rules that apply at every width.
   *
   * @return string
   *   The rules.
   */
  private function flowRules(string $selector, array $override, ?array $uses): string {
    // --canvas-tiles-cols lets a style sheet work out how wide a column is.
    // A row to swipe through shows a tile and a quarter; where as many
    // columns as fit are shown the number is unknown.
    $grid = match ($override['type']) {
      'auto' => 'grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--canvas-tiles-fit-' . $override['size']
        . ',' . self::FIT[$override['size']] . ')),1fr));--canvas-tiles-cols:initial',
      'swipe' => 'grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:var(--canvas-tiles-swipe-width,80%)'
        . ';overflow-x:auto;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;--canvas-tiles-cols:1.25',
      default => 'grid-template-columns:repeat(' . $override['columns'] . ',minmax(0,1fr));--canvas-tiles-cols:'
        . $override['columns'],
    };
    if ($uses !== NULL && $uses['swipe'] && $override['type'] !== 'swipe') {
      $grid .= self::NO_SWIPE;
    }
    // Tiles that follow each other fill rows nobody gave a height.
    $css = $selector . '{grid-template-areas:none;' . (!empty($uses['rows']) ? 'grid-template-rows:none;' : '')
      . $grid . '}';
    if ($uses !== NULL) {
      $css .= self::itemReset($selector, $override['type'], $uses);
    }
    elseif ($override['type'] === 'auto') {
      $css .= $selector . '>*{aspect-ratio:var(--canvas-tiles-ratio,auto)}';
    }
    elseif ($override['type'] === 'swipe') {
      $css .= $selector . '>*{scroll-snap-align:start}';
    }
    if (!empty($override['reversed'])) {
      foreach (self::tileNumbers($this->base) as $number) {
        $css .= $selector . '>:nth-child(' . $number . '){order:-' . $number . '}';
      }
    }
    return $css;
  }

  /**
   * Builds the rule that takes every tile out of its place at a breakpoint.
   *
   * @param string $selector
   *   The selector of the grid.
   * @param string $type
   *   The type of the override the rule belongs to.
   * @param array<string, bool> $uses
   *   What the layout uses.
   *
   * @return string
   *   The rule.
   */
  private static function itemReset(string $selector, string $type, array $uses): string {
    $css = 'grid-area:auto';
    if ($uses['reversed']) {
      $css .= ';order:0';
    }
    if ($uses['auto']) {
      $css .= ';aspect-ratio:' . ($type === 'auto' ? 'var(--canvas-tiles-ratio,auto)' : 'auto');
    }
    if ($uses['swipe']) {
      $css .= ';scroll-snap-align:' . ($type === 'swipe' ? 'start' : 'none');
    }
    return $selector . '>:nth-child(n){' . $css . '}';
  }

  /**
   * Removes the characters that could end a rule or open markup.
   *
   * @param string $media_query
   *   A media query as written in a breakpoints file.
   *
   * @return string
   *   The query, safe to print inside a style element.
   */
  private static function cleanQuery(string $media_query): string {
    return trim(str_replace(['{', '}', '<', '>', ';'], '', $media_query));
  }

  /**
   * Reads a media query as a condition on the width of the grid.
   *
   * A grid inside a narrow space has to respond to that space, not to the
   * window. CSS container queries measure an element, but only its size, so
   * this only accepts queries made of min-width and max-width.
   *
   * @param string $media_query
   *   A media query as written in a breakpoints file. A leading "all and" or
   *   "screen and" is ignored.
   *
   * @return string|null
   *   The condition for a container query, or NULL when the query asks for
   *   something other than a width and has to stay a media query.
   */
  public static function widthCondition(string $media_query): ?string {
    $query = (string) preg_replace('/^(only\s+)?(all|screen)\s+and\s+/i', '', self::cleanQuery($media_query));
    $feature = '\(\s*(min-|max-)?width\s*:\s*[0-9.]+[a-z]*\s*\)';
    return preg_match('/^' . $feature . '(\s+and\s+' . $feature . ')*$/i', $query) === 1 ? $query : NULL;
  }

  /**
   * Parses an override value.
   *
   * @param string $text
   *   The text after the breakpoint name.
   *
   * @return array{type: string, columns?: int, arrangement?: array{rows: list<list<string>>, widths: list<int>|null, kinds: list<string>|null, heights: list<string>|null}}|null
   *   The override, or NULL when it is invalid.
   */
  private static function parseOverride(string $text): ?array {
    $text = trim($text);
    if ($text === 'inherit') {
      return ['type' => 'inherit'];
    }
    if ($text === 'swipe') {
      return ['type' => 'swipe'];
    }
    if (preg_match('/^auto (small|medium|large)$/', $text, $match)) {
      return ['type' => 'auto', 'size' => $match[1]];
    }
    if (preg_match('/^([1-9]|1[0-2])( reversed)?$/', $text, $match)) {
      return ['type' => 'columns', 'columns' => (int) $match[1], 'reversed' => isset($match[2])];
    }
    $arrangement = self::parseArrangement($text);
    return $arrangement === NULL ? NULL : ['type' => 'arrangement', 'arrangement' => $arrangement];
  }

  /**
   * Parses an arrangement: rows with optional column widths and kinds.
   *
   * @param string $text
   *   The arrangement text.
   *
   * @return array{rows: list<list<string>>, widths: list<int>|null, kinds: list<string>|null, heights: list<string>|null}|null
   *   The arrangement, or NULL when it is invalid.
   */
  private static function parseArrangement(string $text): ?array {
    $sections = array_map('trim', explode('/', $text));
    // After the rows: the column widths, which start with a digit, then the
    // row heights, which never do. Either may be left out.
    $width_text = NULL;
    $height_text = NULL;
    foreach (array_slice($sections, 1) as $section) {
      $is_widths = preg_match('/^[0-9]/', $section) === 1;
      if ($height_text !== NULL || ($is_widths && $width_text !== NULL)) {
        return NULL;
      }
      if ($is_widths) {
        $width_text = $section;
      }
      else {
        $height_text = $section;
      }
    }
    $rows = [];
    foreach (preg_split('/\s*\|\s*/', trim($sections[0])) ?: [] as $row_text) {
      $cells = preg_split('/\s+/', trim($row_text)) ?: [];
      foreach ($cells as $cell) {
        if (!preg_match('/^(t[1-9][0-9]{0,3}|\.)$/', $cell)) {
          return NULL;
        }
      }
      $rows[] = $cells;
    }
    $columns = count($rows[0]);
    if ($columns < 1 || $columns > self::MAX_COLUMNS) {
      return NULL;
    }
    foreach ($rows as $row) {
      if (count($row) !== $columns) {
        return NULL;
      }
    }
    if (!self::tilesAreRectangles($rows)) {
      return NULL;
    }

    $widths = NULL;
    $kinds = [];
    if ($width_text !== NULL) {
      $widths = [];
      foreach (preg_split('/\s+/', $width_text) ?: [] as $width) {
        if (!preg_match('/^([1-9][0-9]{0,3})(?::(' . self::KIND . '))?$/', $width, $match)) {
          return NULL;
        }
        $widths[] = (int) $match[1];
        $kinds[] = $match[2] ?? '';
      }
      if (count($widths) !== $columns) {
        return NULL;
      }
    }
    // Kinds are only there when at least one column is not a share. Shares
    // that are all equal say nothing, so they are left out.
    $kinds = array_filter($kinds) === [] ? NULL : $kinds;
    if ($kinds === NULL && $widths !== NULL && count(array_unique($widths)) === 1) {
      $widths = NULL;
    }
    // A row is as tall as its content (a dot), as tall as the tallest row
    // marked "equal", or at least a height with a name.
    $heights = NULL;
    if ($height_text !== NULL) {
      $heights = [];
      foreach (preg_split('/\s+/', $height_text) ?: [] as $height) {
        if (!preg_match('/^(\.|' . self::KIND . ')$/', $height)) {
          return NULL;
        }
        $heights[] = $height === '.' ? '' : $height;
      }
      if (count($heights) !== count($rows)) {
        return NULL;
      }
      $heights = array_filter($heights) === [] ? NULL : $heights;
    }
    return ['rows' => $rows, 'widths' => $widths, 'kinds' => $kinds, 'heights' => $heights];
  }

  /**
   * Checks that there is a tile and each tile fills a rectangle.
   *
   * @param list<list<string>> $rows
   *   The rows of cells.
   *
   * @return bool
   *   TRUE when valid.
   */
  private static function tilesAreRectangles(array $rows): bool {
    $bounds = [];
    foreach ($rows as $y => $row) {
      foreach ($row as $x => $cell) {
        if ($cell === '.') {
          continue;
        }
        if (!isset($bounds[$cell])) {
          $bounds[$cell] = ['minX' => $x, 'maxX' => $x, 'minY' => $y, 'maxY' => $y, 'count' => 0];
        }
        $bounds[$cell]['minX'] = min($bounds[$cell]['minX'], $x);
        $bounds[$cell]['maxX'] = max($bounds[$cell]['maxX'], $x);
        $bounds[$cell]['minY'] = min($bounds[$cell]['minY'], $y);
        $bounds[$cell]['maxY'] = max($bounds[$cell]['maxY'], $y);
        $bounds[$cell]['count']++;
      }
    }
    if ($bounds === []) {
      return FALSE;
    }
    foreach ($bounds as $box) {
      $area = ($box['maxX'] - $box['minX'] + 1) * ($box['maxY'] - $box['minY'] + 1);
      if ($area !== $box['count']) {
        return FALSE;
      }
    }
    return TRUE;
  }

  /**
   * Serializes an arrangement in canonical spacing.
   *
   * @param array{rows: list<list<string>>, widths: list<int>|null, kinds: list<string>|null, heights: list<string>|null} $arrangement
   *   The arrangement.
   *
   * @return string
   *   The text.
   */
  private static function serializeArrangement(array $arrangement): string {
    $text = implode(' | ', array_map(static fn(array $row): string => implode(' ', $row), $arrangement['rows']));
    if ($arrangement['widths'] !== NULL) {
      $tokens = [];
      foreach ($arrangement['widths'] as $i => $width) {
        $kind = $arrangement['kinds'][$i] ?? '';
        $tokens[] = $kind === '' ? (string) $width : $width . ':' . $kind;
      }
      $text .= ' / ' . implode(' ', $tokens);
    }
    if (($arrangement['heights'] ?? NULL) !== NULL) {
      $text .= ' / ' . implode(' ', array_map(
        static fn (string $height): string => $height === '' ? '.' : $height,
        $arrangement['heights'],
      ));
    }
    return $text;
  }

  /**
   * Builds the area and column declarations of an arrangement.
   *
   * @param array{rows: list<list<string>>, widths: list<int>|null, kinds: list<string>|null, heights: list<string>|null} $arrangement
   *   The arrangement.
   * @param array<string, string> $fixed
   *   The fixed widths a column can have, as CSS lengths keyed by name.
   * @param array<string, string> $heights
   *   The least heights a row can have, as CSS lengths keyed by name.
   * @param bool $undo_rows
   *   TRUE when an arrangement without row heights has to undo those of
   *   another arrangement of the layout.
   *
   * @return string
   *   The declarations.
   */
  private static function gridDeclarations(array $arrangement, array $fixed, array $heights, bool $undo_rows): string {
    $areas = implode(' ', array_map(static fn(array $row): string => '"' . implode(' ', $row) . '"', $arrangement['rows']));
    if ($arrangement['widths'] === NULL) {
      $columns = 'repeat(' . count($arrangement['rows'][0]) . ',minmax(0,1fr))';
    }
    else {
      $tracks = [];
      foreach ($arrangement['widths'] as $i => $width) {
        $kind = $arrangement['kinds'][$i] ?? '';
        $tracks[] = match (TRUE) {
          $kind === 'fit' => 'auto',
          // A name the grid does not know (any more) is a share of the width.
          $kind === '' || !isset($fixed[$kind]) => 'minmax(0,' . $width . 'fr)',
          default => 'min(100%,var(--canvas-tiles-column-' . $kind . ',' . $fixed[$kind] . '))',
        };
      }
      $columns = implode(' ', $tracks);
    }
    $rows = $undo_rows ? ';grid-template-rows:none' : '';
    if (($arrangement['heights'] ?? NULL) !== NULL) {
      $tracks = [];
      foreach ($arrangement['heights'] as $height) {
        $tracks[] = match (TRUE) {
          $height === self::EQUAL => 'minmax(4rem,1fr)',
          $height === self::CONTENT => 'minmax(4rem,auto)',
          isset(self::SHAPES[$height]) => 'minmax(calc(var(--canvas-tiles-col-width) / '
            . self::SHAPES[$height] . '),auto)',
          // A name the grid does not know (any more) is a row like any other.
          $height === '' || !isset($heights[$height]) => self::PLAIN_ROW,
          default => 'minmax(var(--canvas-tiles-row-' . $height . ',' . $heights[$height] . '),auto)',
        };
      }
      $rows = ';grid-template-rows:' . implode(' ', $tracks);
    }
    return 'grid-template-areas:' . $areas . ';grid-template-columns:' . $columns . $rows
      . ';--canvas-tiles-cols:' . count($arrangement['rows'][0]);
  }

  /**
   * Builds one grid-area rule per tile number in an arrangement.
   *
   * @param string $selector
   *   The scope selector, with the leading dot.
   * @param array{rows: list<list<string>>, widths: list<int>|null, kinds: list<string>|null, heights: list<string>|null} $arrangement
   *   The arrangement.
   *
   * @return string
   *   The rules, in ascending tile order.
   */
  private static function placements(string $selector, array $arrangement): string {
    $css = '';
    foreach (self::tileNumbers($arrangement) as $number) {
      $css .= $selector . '>:nth-child(' . $number . '){grid-area:t' . $number . '}';
    }
    return $css;
  }

  /**
   * Lists the tiles of an arrangement.
   *
   * @param array $arrangement
   *   An arrangement as parsed.
   *
   * @return list<int>
   *   The tile numbers, lowest first.
   */
  private static function tileNumbers(array $arrangement): array {
    $numbers = [];
    foreach ($arrangement['rows'] as $row) {
      foreach ($row as $cell) {
        if ($cell !== '.') {
          $numbers[(int) substr($cell, 1)] = TRUE;
        }
      }
    }
    ksort($numbers);
    return array_keys($numbers);
  }

}
