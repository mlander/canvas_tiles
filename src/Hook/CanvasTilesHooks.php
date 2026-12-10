<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Hook;

use Drupal\canvas\Plugin\Canvas\ComponentSource\SingleDirectoryComponent;
use Drupal\canvas\PropShape\CandidateStorablePropShape;
use Drupal\canvas_tiles\Breakpoints;
use Drupal\Core\Hook\Attribute\Hook;
use Drupal\Core\Theme\ComponentPluginManager;

/**
 * Wires the Tiles layout prop to its grid editor in the Canvas UI.
 */
final class CanvasTilesHooks {

  public function __construct(
    private readonly ComponentPluginManager $componentPluginManager,
    private readonly Breakpoints $breakpoints,
  ) {}

  /**
   * Implements hook_canvas_storable_prop_shape_alter().
   *
   * A string prop annotated with "x-canvas-tiles: areas" keeps its plain
   * string storage and swaps the text field for the grid editor widget.
   */
  #[Hook('canvas_storable_prop_shape_alter')]
  public function storablePropShapeAlter(CandidateStorablePropShape $storable_prop_shape): void {
    if (($storable_prop_shape->shape->schema['x-canvas-tiles'] ?? NULL) === 'areas') {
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
   * tile, and at which breakpoints a layout can change.
   *
   * A grid is any component with a string prop annotated
   * "x-canvas-tiles: areas"; its first slot holds the tiles. Column widths
   * snap to a number of units, 12 unless the component says otherwise:
   *
   * @code
   * thirdPartySettings:
   *   canvas_tiles:
   *     units: 16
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
   *     # Optional. New grids start with this component as their tiles.
   *     default: true
   * @endcode
   *
   * The list is not filtered by theme here: the editor only offers the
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
      foreach ($definition['props']['properties'] ?? [] as $prop_name => $prop) {
        if (\is_array($prop) && ($prop['x-canvas-tiles'] ?? NULL) === 'areas' && !empty($definition['slots'])) {
          $units = $config['units'] ?? NULL;
          $grids[SingleDirectoryComponent::convertMachineNameToId($plugin_id)] = [
            'prop' => (string) $prop_name,
            'units' => \is_int($units) && $units >= 2 && $units <= 24 ? $units : 12,
          ];
          break;
        }
      }
      $slots = \array_keys($definition['slots'] ?? []);
      if (empty($config['tile']) || !$slots) {
        continue;
      }
      $slot = $config['slot'] ?? NULL;
      $tiles[SingleDirectoryComponent::convertMachineNameToId($plugin_id)] = [
        'label' => (string) ($definition['name'] ?? $plugin_id),
        'slot' => \in_array($slot, $slots, TRUE) ? $slot : $slots[0],
        'default' => !empty($config['default']),
      ];
    }
    \ksort($tiles);
    $settings['canvasTiles']['tiles'] = $tiles;
    $settings['canvasTiles']['grids'] = $grids;
    $settings['canvasTiles']['breakpoints'] = $this->breakpoints->all();
  }

}
