<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Hook;

use Drupal\canvas\PropShape\CandidateStorablePropShape;
use Drupal\Core\Hook\Attribute\Hook;

/**
 * Wires the Tiles layout prop to its grid editor in the Canvas UI.
 */
final class CanvasTilesHooks {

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

}
