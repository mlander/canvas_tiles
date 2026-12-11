<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles;

/**
 * A parsed Tiles layout: a base arrangement plus per-breakpoint overrides.
 *
 * The string format is described by this grammar:
 * @code
 * layout      := arrangement ( " @" name ": " override )*
 * override    := arrangement | columns | "inherit"
 * arrangement := rows ( " / " widths )?
 * rows        := row ( " | " row )*
 * row         := cell ( " " cell )*
 * cell        := "t" [1-9][0-9]* | "."
 * widths      := integer ( " " integer )*
 * @endcode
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
   * The largest number of columns a layout may have.
   */
  private const MAX_COLUMNS = 12;

  /**
   * Constructs a layout.
   *
   * @param array{rows: list<list<string>>, widths: list<int>|null} $base
   *   The base arrangement.
   * @param array<string, array{type: string, columns?: int, arrangement?: array{rows: list<list<string>>, widths: list<int>|null}}> $overrides
   *   The overrides keyed by breakpoint name, in the order they were parsed.
   *   The type is one of "columns", "inherit" or "arrangement".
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
   *   The layout, or NULL when the base arrangement is invalid. Invalid
   *   overrides are dropped.
   */
  public static function parse(string $value): ?self {
    $parts = preg_split('/\s+@([a-z0-9_]+):\s*/', trim($value), -1, PREG_SPLIT_DELIM_CAPTURE);
    if ($parts === FALSE) {
      return NULL;
    }
    $base = self::parseArrangement((string) array_shift($parts));
    if ($base === NULL) {
      return NULL;
    }
    $overrides = [];
    for ($i = 0; $i + 1 < count($parts); $i += 2) {
      $name = $parts[$i];
      $override = self::parseOverride($parts[$i + 1]);
      if ($override === NULL) {
        continue;
      }
      // The last override with a given name wins.
      unset($overrides[$name]);
      $overrides[$name] = $override;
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
        default => 'inherit',
      };
      $parts[] = '@' . $name . ': ' . $text;
    }
    return implode(' ', $parts);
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
   *
   * @return string
   *   The CSS, without whitespace between rules.
   */
  public function toCss(string $scope, array $breakpoints): string {
    $selector = '.' . $scope;
    $css = $selector . '{' . self::gridDeclarations($this->base) . '}';
    $css .= self::placements($selector, $this->base);
    $reverses = (bool) array_filter($this->overrides, static fn (array $override): bool => !empty($override['reversed']));

    foreach ($breakpoints as $breakpoint) {
      $media = self::cleanQuery($breakpoint['mediaQuery']);
      if ($media === '') {
        continue;
      }
      // A condition on a width is measured on the grid, anything else on the
      // window.
      $width = self::widthCondition($breakpoint['mediaQuery']);
      $rule = $width === NULL ? '@media ' . $media : '@container ' . self::CONTAINER . ' ' . $width;
      $override = $this->overrides[$breakpoint['name']] ?? NULL;
      if ($override === NULL && is_int($breakpoint['columns'] ?? NULL)) {
        $override = ['type' => 'columns', 'columns' => $breakpoint['columns']];
      }
      if ($override === NULL || $override['type'] === 'inherit') {
        continue;
      }
      // Where one breakpoint reverses the order, the others have to undo it:
      // several breakpoints can apply at once.
      $reset = $selector . '>:nth-child(n){grid-area:auto' . ($reverses ? ';order:0' : '') . '}';
      if ($override['type'] === 'columns') {
        $order = '';
        if (!empty($override['reversed'])) {
          foreach (self::tileNumbers($this->base) as $number) {
            $order .= $selector . '>:nth-child(' . $number . '){order:-' . $number . '}';
          }
        }
        $css .= $rule . '{' . $selector
          . '{grid-template-areas:none;grid-template-columns:repeat(' . $override['columns'] . ',minmax(0,1fr))}'
          . $reset . $order . '}';
        continue;
      }
      $css .= $rule . '{' . $selector . '{' . self::gridDeclarations($override['arrangement']) . '}'
        . $reset . self::placements($selector, $override['arrangement']) . '}';
    }
    return $css;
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
   * @return array{type: string, columns?: int, arrangement?: array{rows: list<list<string>>, widths: list<int>|null}}|null
   *   The override, or NULL when it is invalid.
   */
  private static function parseOverride(string $text): ?array {
    $text = trim($text);
    if ($text === 'inherit') {
      return ['type' => 'inherit'];
    }
    if (preg_match('/^([0-9]{1,2})( reversed)?$/', $text, $match)) {
      $columns = (int) $match[1];
      if ($columns < 1 || $columns > self::MAX_COLUMNS) {
        return NULL;
      }
      return ['type' => 'columns', 'columns' => $columns, 'reversed' => isset($match[2])];
    }
    $arrangement = self::parseArrangement($text);
    return $arrangement === NULL ? NULL : ['type' => 'arrangement', 'arrangement' => $arrangement];
  }

  /**
   * Parses an arrangement: rows with optional column widths.
   *
   * @param string $text
   *   The arrangement text.
   *
   * @return array{rows: list<list<string>>, widths: list<int>|null}|null
   *   The arrangement, or NULL when it is invalid.
   */
  private static function parseArrangement(string $text): ?array {
    $sections = explode('/', $text);
    if (count($sections) > 2) {
      return NULL;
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
    if (isset($sections[1])) {
      $widths = [];
      foreach (preg_split('/\s+/', trim($sections[1])) ?: [] as $width) {
        if (!preg_match('/^[0-9]{1,4}$/', $width) || (int) $width < 1) {
          return NULL;
        }
        $widths[] = (int) $width;
      }
      if (count($widths) !== $columns) {
        return NULL;
      }
    }
    return ['rows' => $rows, 'widths' => $widths];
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
   * @param array{rows: list<list<string>>, widths: list<int>|null} $arrangement
   *   The arrangement.
   *
   * @return string
   *   The text.
   */
  private static function serializeArrangement(array $arrangement): string {
    $text = implode(' | ', array_map(static fn(array $row): string => implode(' ', $row), $arrangement['rows']));
    if ($arrangement['widths'] !== NULL) {
      $text .= ' / ' . implode(' ', $arrangement['widths']);
    }
    return $text;
  }

  /**
   * Builds the area and column declarations of an arrangement.
   *
   * @param array{rows: list<list<string>>, widths: list<int>|null} $arrangement
   *   The arrangement.
   *
   * @return string
   *   The declarations.
   */
  private static function gridDeclarations(array $arrangement): string {
    $areas = implode(' ', array_map(static fn(array $row): string => '"' . implode(' ', $row) . '"', $arrangement['rows']));
    if ($arrangement['widths'] === NULL) {
      $columns = 'repeat(' . count($arrangement['rows'][0]) . ',minmax(0,1fr))';
    }
    else {
      $columns = implode(' ', array_map(static fn(int $width): string => 'minmax(0,' . $width . 'fr)', $arrangement['widths']));
    }
    return 'grid-template-areas:' . $areas . ';grid-template-columns:' . $columns;
  }

  /**
   * Builds one grid-area rule per tile number in an arrangement.
   *
   * @param string $selector
   *   The scope selector, with the leading dot.
   * @param array{rows: list<list<string>>, widths: list<int>|null} $arrangement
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
