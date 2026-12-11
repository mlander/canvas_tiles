<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles;

/**
 * The prop type of a Tiles layout, defined in schema.json of this module.
 *
 * A component prop is a Tiles layout when it refers to the type:
 *
 * @code
 * layout:
 *   type: string
 *   $ref: json-schema-definitions://canvas_tiles.module/layout
 * @endcode
 *
 * The prop may carry settings for its grid under the key in ::SETTINGS. Canvas
 * recognises a type only when a prop is exactly that type, so with settings
 * next to the reference it sees an unknown text prop. This class recognises
 * such a prop by the pattern of the type instead.
 */
final class LayoutType {

  /**
   * The address of the type.
   */
  public const REF = 'json-schema-definitions://canvas_tiles.module/layout';

  /**
   * The key on a layout prop that holds the settings of its grid.
   */
  public const SETTINGS = 'x-canvas-tiles';

  /**
   * The pattern of the type, read once per request.
   */
  private static ?string $pattern = NULL;

  /**
   * Gets the pattern every layout matches, as schema.json defines it.
   */
  public static function pattern(): string {
    if (self::$pattern === NULL) {
      $json = \file_get_contents(\dirname(__DIR__) . '/schema.json');
      $schema = \is_string($json) ? \json_decode($json, TRUE) : NULL;
      self::$pattern = (string) ($schema['$defs']['layout']['pattern'] ?? '');
    }
    return self::$pattern;
  }

  /**
   * Tells whether a prop schema is a Tiles layout.
   *
   * @param array $schema
   *   The schema of one prop: as written in a component file, as a component
   *   plugin definition holds it (reference resolved, address kept as the ID),
   *   or as Canvas normalizes it into a prop shape.
   */
  public static function matches(array $schema): bool {
    foreach (['$ref', '$id', 'id'] as $key) {
      if (($schema[$key] ?? NULL) === self::REF) {
        return TRUE;
      }
    }
    return ($schema['type'] ?? NULL) === 'string'
      && self::pattern() !== ''
      && ($schema['pattern'] ?? NULL) === self::pattern();
  }

  /**
   * Gets the grid settings a layout prop carries.
   *
   * @param array $schema
   *   The schema of one prop.
   *
   * @return array
   *   The settings as written, unchecked; empty when the prop has none.
   */
  public static function settings(array $schema): array {
    $settings = $schema[self::SETTINGS] ?? [];
    return \is_array($settings) ? $settings : [];
  }

}
