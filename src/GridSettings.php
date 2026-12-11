<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles;

/**
 * The settings of the grids of a component, as the grid editor needs them.
 *
 * A theme writes them on a layout prop, under LayoutType::SETTINGS. This class
 * fills in what is left out and keeps every number within bounds. It has no
 * Drupal dependencies.
 */
final class GridSettings {

  /**
   * The parts of the grid editor a layout prop can leave out.
   */
  public const EDITOR_PARTS = [
    'presets',
    'save_presets',
    'breakpoints',
    'fit',
    'swipe',
    'reversed',
    'own_layout',
    'resize',
    'column_widths',
    'merge',
    'swap',
  ];

  /**
   * Reads the settings of every grid of a component.
   *
   * Each grid needs a slot of its own: two grids on one slot would both
   * rearrange the same tiles. A layout prop that names a slot gets it, unless
   * an earlier prop named it first. The other props take the slots nobody
   * named, in order. A prop left without a slot is not a grid.
   *
   * @param array<string, array> $props
   *   The settings each layout prop carries, keyed by prop name, in the order
   *   the component declares the props.
   * @param list<string> $slots
   *   The slot names of the component.
   *
   * @return list<array{prop: string, slot: string, units: int, tile: string|null, columns: array{min: int, max: int}, rows: array{min: int, max: int|null}, column_width: array{min: int}, presets: list<array{label: string, layout: string}>|null, editor: array<string, bool>}>
   *   The settings per grid, complete and within bounds. "tile" is the
   *   component as the theme wrote it.
   */
  public static function forComponent(array $props, array $slots): array {
    $named = [];
    foreach ($props as $prop => $config) {
      $slot = $config['slot'] ?? NULL;
      if (\is_string($slot) && \in_array($slot, $slots, TRUE) && !\in_array($slot, $named, TRUE)) {
        $named[$prop] = $slot;
      }
    }
    $free = \array_values(\array_diff($slots, $named));
    $grids = [];
    foreach ($props as $prop => $config) {
      // A slot that is named twice, or not known, falls back to a free one.
      $slot = $named[$prop] ?? \array_shift($free);
      if ($slot !== NULL) {
        $grids[] = self::grid((string) $prop, $slot, $config);
      }
    }
    return $grids;
  }

  /**
   * Reads the settings of one grid.
   *
   * @param string $prop
   *   The name of the layout prop.
   * @param string $slot
   *   The slot that holds the tiles.
   * @param array $config
   *   The settings the layout prop carries.
   *
   * @return array
   *   The settings, complete and within bounds.
   */
  private static function grid(string $prop, string $slot, array $config): array {
    $number = static fn (mixed $value, int $low, int $high): ?int => \is_int($value) && $value >= $low && $value <= $high ? $value : NULL;
    $tile = $config['tile'] ?? NULL;
    $units = $number($config['units'] ?? NULL, 2, 24) ?? 12;
    $min_columns = $number($config['columns']['min'] ?? NULL, 1, \min(Layout::MAX_COLUMNS, $units)) ?? 1;
    $min_rows = $number($config['rows']['min'] ?? NULL, 1, 1000) ?? 1;
    // The fewest columns the grid may have must still fit at the least width.
    $widest_least = \intdiv($units, $min_columns);
    $least = $number($config['column_width']['min'] ?? NULL, 1, $widest_least)
      ?? \max(1, \min($widest_least, \intdiv($units, 6)));
    // No more columns than fit at the least width.
    $most_columns = \min(Layout::MAX_COLUMNS, \intdiv($units, $least));
    $max_columns = $number($config['columns']['max'] ?? NULL, $min_columns, Layout::MAX_COLUMNS) ?? Layout::MAX_COLUMNS;
    // Presets of its own replace the built-in ones; invalid ones are left out.
    $presets = NULL;
    if (\is_array($config['presets'] ?? NULL)) {
      $presets = [];
      foreach ($config['presets'] as $preset) {
        $label = \is_array($preset) ? ($preset['label'] ?? NULL) : NULL;
        $layout = \is_array($preset) && \is_string($preset['layout'] ?? NULL) ? Layout::parse($preset['layout']) : NULL;
        if (\is_string($label) && $label !== '' && $layout !== NULL) {
          $presets[] = ['label' => $label, 'layout' => $layout->normalized()];
        }
      }
    }
    return [
      'prop' => $prop,
      'slot' => $slot,
      'units' => $units,
      'tile' => \is_string($tile) && $tile !== '' ? $tile : NULL,
      'columns' => ['min' => $min_columns, 'max' => \min($most_columns, $max_columns)],
      'rows' => ['min' => $min_rows, 'max' => $number($config['rows']['max'] ?? NULL, $min_rows, 1000)],
      'column_width' => ['min' => $least],
      'presets' => $presets,
      'editor' => \array_combine(self::EDITOR_PARTS, \array_map(
        static fn (string $part): bool => ($config['editor'][$part] ?? TRUE) !== FALSE,
        self::EDITOR_PARTS,
      )),
    ];
  }

}
