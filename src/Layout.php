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
        'columns' => (string) $override['columns'],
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

    foreach ($breakpoints as $breakpoint) {
      $media = trim(str_replace(['{', '}', '<', '>', ';'], '', $breakpoint['mediaQuery']));
      if ($media === '') {
        continue;
      }
      $override = $this->overrides[$breakpoint['name']] ?? NULL;
      if ($override === NULL && is_int($breakpoint['columns'] ?? NULL)) {
        $override = ['type' => 'columns', 'columns' => $breakpoint['columns']];
      }
      if ($override === NULL || $override['type'] === 'inherit') {
        continue;
      }
      $reset = $selector . '>:nth-child(n){grid-area:auto}';
      if ($override['type'] === 'columns') {
        $css .= '@media ' . $media . '{' . $selector
          . '{grid-template-areas:none;grid-template-columns:repeat(' . $override['columns'] . ',minmax(0,1fr))}'
          . $reset . '}';
        continue;
      }
      $css .= '@media ' . $media . '{' . $selector . '{' . self::gridDeclarations($override['arrangement']) . '}'
        . $reset . self::placements($selector, $override['arrangement']) . '}';
    }
    return $css;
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
    if (preg_match('/^[0-9]{1,2}$/', $text)) {
      $columns = (int) $text;
      return $columns >= 1 && $columns <= self::MAX_COLUMNS ? ['type' => 'columns', 'columns' => $columns] : NULL;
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
    $numbers = [];
    foreach ($arrangement['rows'] as $row) {
      foreach ($row as $cell) {
        if ($cell !== '.') {
          $numbers[(int) substr($cell, 1)] = TRUE;
        }
      }
    }
    ksort($numbers);
    $css = '';
    foreach (array_keys($numbers) as $number) {
      $css .= $selector . '>:nth-child(' . $number . '){grid-area:t' . $number . '}';
    }
    return $css;
  }

}
