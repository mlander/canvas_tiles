<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Hook;

use Drupal\canvas\Plugin\Canvas\ComponentSource\SingleDirectoryComponent;
use Drupal\canvas\PropExpressions\StructuredData\FieldTypePropExpression;
use Drupal\canvas\PropShape\CandidateStorablePropShape;
use Drupal\canvas_tiles\Breakpoints;
use Drupal\canvas_tiles\Layout;
use Drupal\canvas_tiles\LayoutType;
use Drupal\canvas_tiles\Presets;
use Drupal\Core\Hook\Attribute\Hook;
use Drupal\Core\Session\AccountInterface;
use Drupal\Core\Theme\ComponentPluginManager;

/**
 * Wires the Tiles layout prop to its grid editor in the Canvas UI.
 */
final class CanvasTilesHooks {

  /**
   * The parts of the grid editor a layout prop can leave out.
   */
  private const EDITOR_PARTS = [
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

  public function __construct(
    private readonly ComponentPluginManager $componentPluginManager,
    private readonly Breakpoints $breakpoints,
    private readonly Presets $presets,
    private readonly AccountInterface $currentUser,
  ) {}

  /**
   * Implements hook_canvas_storable_prop_shape_alter().
   *
   * A prop of the Tiles layout type is stored as plain text of any length and
   * edited with the grid editor widget. Canvas has no storage of its own for
   * a string with a pattern, so without this the prop could not be used.
   *
   * A layout prop that carries grid settings reaches this hook as its own
   * shape, settings included, without the reference to the type. It is
   * recognised by the pattern of the type.
   */
  #[Hook('canvas_storable_prop_shape_alter')]
  public function storablePropShapeAlter(CandidateStorablePropShape $storable_prop_shape): void {
    if (LayoutType::matches($storable_prop_shape->shape->schema)) {
      $storable_prop_shape->fieldTypeProp = new FieldTypePropExpression('string_long', 'value');
      $storable_prop_shape->fieldWidget = 'canvas_tiles_areas';
    }
  }

  /**
   * Implements hook_field_widget_info_alter().
   *
   * Canvas only accepts widgets that declare how their form value maps to the
   * prop value; this one maps like a plain text field.
   */
  #[Hook('field_widget_info_alter')]
  public function fieldWidgetInfoAlter(array &$info): void {
    if (isset($info['canvas_tiles_areas'])) {
      $info['canvas_tiles_areas']['canvas']['transforms'] = ['mainProperty' => []];
    }
  }

  /**
   * Implements hook_library_info_alter().
   *
   * The grid editor has to be on the page before Canvas renders a component
   * form, so it rides along with the Canvas UI library.
   */
  #[Hook('library_info_alter')]
  public function libraryInfoAlter(array &$libraries, string $extension): void {
    if ($extension === 'canvas' && isset($libraries['canvas-ui'])) {
      $libraries['canvas-ui']['dependencies'][] = 'canvas_tiles/editor';
    }
  }

  /**
   * Implements hook_js_settings_alter().
   *
   * Tells the grid editor which components are grids, which can be used as a
   * tile, at which breakpoints a layout can change and which layouts were
   * saved as presets.
   *
   * A grid is any component with a prop of the Tiles layout type:
   *
   * @code
   * props:
   *   properties:
   *     layout:
   *       type: string
   *       $ref: json-schema-definitions://canvas_tiles.module/layout
   *       examples: ['t1 t2 t3']
   * @endcode
   *
   * A component may have several such props, one per slot. Everything else
   * about a grid is optional and set on its layout prop:
   *
   * @code
   * props:
   *   properties:
   *     layout:
   *       type: string
   *       $ref: json-schema-definitions://canvas_tiles.module/layout
   *       examples: ['t1 t2 t3']
   *       x-canvas-tiles:
   *         # The slot that holds the tiles. Without it the layout props take
   *         # the slots in order.
   *         slot: tiles
   *         # The component the tiles of this grid are made of. Editors do
   *         # not choose it. Without it: the tile declared as the default,
   *         # else the plain Tile of this module.
   *         tile: 'mytheme:panel'
   *         # Column widths snap to this many units; 12 when left out.
   *         units: 12
   *         # The narrowest a column can be made, in units; a sixth of the
   *         # units when left out. This also limits how many columns fit.
   *         column_width: { min: 2 }
   *         # The layouts offered as presets, in place of the ones of this
   *         # module. A layout may say what the breakpoints do.
   *         presets:
   *           - { label: 'Feature', layout: 't1 t1 t2 | t3 t4 t2 / 6 3 3' }
   *           - { label: 'Pair', layout: 't1 t2 @small: 1 reversed' }
   *         # Parts of the grid editor to leave out for this grid. Each part
   *         # is on unless it is set to false here:
   *         # - presets: the presets, built-in, listed above and saved.
   *         # - save_presets: saving the layout as a preset.
   *         # - breakpoints: a layout per breakpoint.
   *         # - fit: tiles in as many columns as fit.
   *         # - swipe: one row to swipe through, at a breakpoint.
   *         # - reversed: the last tile first, at a breakpoint.
   *         # - own_layout: an arrangement of its own, at a breakpoint.
   *         # - resize: dragging the border between two columns.
   *         # - column_widths: a column as wide as its content, or fixed.
   *         # - merge: merging tiles and splitting them again.
   *         # - swap: letting two tiles change places.
   *         # A layout that already uses a part keeps it; the editor only
   *         # stops offering it.
   *         editor: { swipe: false, column_widths: false }
   *         # How many columns and rows the default layout may have.
   *         columns: { min: 2, max: 4 }
   *         rows: { max: 3 }
   * @endcode
   *
   * A theme or module marks a component as a tile in its *.component.yml:
   *
   * @code
   * thirdPartySettings:
   *   canvas_tiles:
   *     tile: true
   *     # Optional. The slot that holds the tile content; the first slot when
   *     # left out.
   *     slot: content
   *     # Optional. Grids that name no tile are made of this component.
   *     default: true
   * @endcode
   *
   * The lists are not filtered by theme here: the editor only offers the
   * components Canvas itself makes available.
   */
  #[Hook('js_settings_alter')]
  public function jsSettingsAlter(array &$settings): void {
    // Only the Canvas editor page carries Canvas settings.
    if (!isset($settings['canvas'])) {
      return;
    }
    $tiles = [];
    $grids = [];
    foreach ($this->componentPluginManager->getDefinitions() as $plugin_id => $definition) {
      $config = $definition['thirdPartySettings']['canvas_tiles'] ?? [];
      $slots = \array_keys($definition['slots'] ?? []);
      if (!$slots) {
        continue;
      }
      $component_id = SingleDirectoryComponent::convertMachineNameToId($plugin_id);
      $taken = 0;
      foreach ($definition['props']['properties'] ?? [] as $prop_name => $prop) {
        if (\is_array($prop) && LayoutType::matches($prop)) {
          $grids[$component_id][] = $this->gridSettings((string) $prop_name, LayoutType::settings($prop), $slots, $taken);
          $taken++;
        }
      }
      if (!empty($config['tile'])) {
        $slot = $config['slot'] ?? NULL;
        $tiles[$component_id] = [
          'label' => (string) ($definition['name'] ?? $plugin_id),
          'slot' => \in_array($slot, $slots, TRUE) ? $slot : $slots[0],
          'default' => !empty($config['default']),
        ];
      }
    }
    \ksort($tiles);
    $settings['canvasTiles']['tiles'] = $tiles;
    $settings['canvasTiles']['grids'] = $grids;
    $settings['canvasTiles']['breakpoints'] = $this->breakpoints->all();
    // Layouts saved from the editor, and whether this person may save more.
    $settings['canvasTiles']['presets'] = $this->presets->all();
    $settings['canvasTiles']['canSavePresets'] = $this->currentUser->hasPermission('save canvas tiles presets');
  }

  /**
   * Reads the settings of one grid of a component.
   *
   * @param string $prop
   *   The name of the layout prop.
   * @param array $config
   *   The settings the layout prop carries.
   * @param list<string> $slots
   *   The slot names of the component.
   * @param int $position
   *   How many layout props of the component come before this one.
   *
   * @return array{prop: string, slot: string, units: int, tile: string|null, columns: array{min: int, max: int}, rows: array{min: int, max: int|null}, column_width: array{min: int}, presets: list<array{label: string, layout: string}>|null, editor: array<string, bool>}
   *   The settings, complete and within bounds.
   */
  private function gridSettings(string $prop, array $config, array $slots, int $position): array {
    $slot = $config['slot'] ?? NULL;
    $units = $config['units'] ?? NULL;
    $tile = $config['tile'] ?? NULL;
    $number = static fn (mixed $value, int $low, int $high): ?int => \is_int($value) && $value >= $low && $value <= $high ? $value : NULL;
    $units = $number($units, 2, 24) ?? 12;
    $min_columns = $number($config['columns']['min'] ?? NULL, 1, \min(12, $units)) ?? 1;
    $min_rows = $number($config['rows']['min'] ?? NULL, 1, 1000) ?? 1;
    // The fewest columns the grid may have must still fit at the least width.
    $widest_least = \intdiv($units, $min_columns);
    $least = $number($config['column_width']['min'] ?? NULL, 1, $widest_least)
      ?? \max(1, \min($widest_least, \intdiv($units, 6)));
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
    // No more columns than fit at the least width.
    $most_columns = \min(12, \intdiv($units, $least));
    return [
      'prop' => $prop,
      'slot' => \in_array($slot, $slots, TRUE) ? $slot : ($slots[$position] ?? $slots[0]),
      'units' => $units,
      'tile' => \is_string($tile) && $tile !== '' ? SingleDirectoryComponent::convertMachineNameToId($tile) : NULL,
      'columns' => [
        'min' => $min_columns,
        'max' => \min($most_columns, $number($config['columns']['max'] ?? NULL, $min_columns, 12) ?? 12),
      ],
      'rows' => [
        'min' => $min_rows,
        'max' => $number($config['rows']['max'] ?? NULL, $min_rows, 1000),
      ],
      'column_width' => ['min' => $least],
      'presets' => $presets,
      'editor' => \array_combine(self::EDITOR_PARTS, \array_map(
        static fn (string $part): bool => ($config['editor'][$part] ?? TRUE) !== FALSE,
        self::EDITOR_PARTS,
      )),
    ];
  }

}
