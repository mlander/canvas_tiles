<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\GridSettings;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests how the settings of a layout prop are completed and bounded.
 */
#[CoversClass(GridSettings::class)]
#[Group('canvas_tiles')]
final class GridSettingsTest extends UnitTestCase {

  /**
   * Reads the settings of one prop that sits on the slot "tiles".
   *
   * @param array<string, mixed> $config
   *   The settings the prop carries.
   *
   * @return array<string, mixed>
   *   The settings of the grid.
   */
  private static function one(array $config): array {
    $grids = GridSettings::forComponent(['layout' => $config], ['tiles']);
    return $grids[0];
  }

  /**
   * An empty configuration gets the defaults.
   */
  public function testDefaults(): void {
    $editor = array_fill_keys(GridSettings::EDITOR_PARTS, TRUE);
    $expected = [
      'prop' => 'layout',
      'slot' => 'tiles',
      'units' => 12,
      'tile' => NULL,
      'columns' => ['min' => 1, 'max' => 6],
      'rows' => ['min' => 1, 'max' => NULL],
      'column_width' => ['min' => 2],
      'presets' => NULL,
      'editor' => $editor,
    ];
    $this->assertSame($expected, self::one([]));
  }

  /**
   * A number of units outside 2 to 24, or not an integer, falls back to 12.
   */
  #[DataProvider('unitsProvider')]
  public function testUnits(mixed $units, int $expected): void {
    $this->assertSame($expected, self::one(['units' => $units])['units']);
  }

  /**
   * Provides units and the value that is used.
   *
   * @return array<string, array{mixed, int}>
   *   The configured value and the unit count in the result.
   */
  public static function unitsProvider(): array {
    return [
      'one' => [1, 12],
      'thirty' => [30, 12],
      'lowest' => [2, 2],
      'highest' => [24, 24],
      'string' => ['8', 12],
      'float' => [8.0, 12],
      'boolean' => [TRUE, 12],
      'null' => [NULL, 12],
    ];
  }

  /**
   * The least width defaults to a sixth of the units, and so bounds columns.
   */
  public function testColumnsFollowTheUnits(): void {
    $this->assertSame(['min' => 1, 'max' => 6], self::one(['units' => 24])['columns']);
    $this->assertSame(['min' => 4], self::one(['units' => 24])['column_width']);
    $this->assertSame(['min' => 1], self::one(['units' => 2])['column_width']);
    $this->assertSame(['min' => 1, 'max' => 2], self::one(['units' => 2])['columns']);
  }

  /**
   * A fewest number of columns out of range falls back to 1.
   */
  public function testColumnsMinOutOfRange(): void {
    $this->assertSame(1, self::one(['columns' => ['min' => 20]])['columns']['min']);
    $this->assertSame(1, self::one(['columns' => ['min' => 0]])['columns']['min']);
    // It cannot exceed the units either.
    $this->assertSame(1, self::one(['units' => 4, 'columns' => ['min' => 5]])['columns']['min']);
    $this->assertSame(12, self::one(['columns' => ['min' => 12]])['columns']['min']);
    $this->assertSame(1, self::one(['columns' => ['min' => '3']])['columns']['min']);
  }

  /**
   * A least width that the fewest columns could not keep falls back.
   */
  public function testColumnWidthMinTooLarge(): void {
    // Four columns of at least 4 units need 16 units; 12 are there.
    $settings = self::one(['columns' => ['min' => 4], 'column_width' => ['min' => 4]]);
    $this->assertSame(['min' => 2], $settings['column_width']);
    // At the bound itself it is kept.
    $settings = self::one(['columns' => ['min' => 4], 'column_width' => ['min' => 3]]);
    $this->assertSame(['min' => 3], $settings['column_width']);
    $this->assertSame(['min' => 2], self::one(['column_width' => ['min' => 0]])['column_width']);
    $this->assertSame(['min' => 2], self::one(['column_width' => ['min' => '5']])['column_width']);
  }

  /**
   * A most number of columns below the fewest falls back to the bound.
   */
  public function testColumnsMaxBelowMin(): void {
    $settings = self::one(['columns' => ['min' => 3, 'max' => 2]]);
    $this->assertSame(['min' => 3, 'max' => 6], $settings['columns']);
  }

  /**
   * The most columns never exceed what fits at the least width.
   */
  public function testColumnsMaxIsCapped(): void {
    $this->assertSame(6, self::one(['columns' => ['max' => 10]])['columns']['max']);
    $this->assertSame(4, self::one(['columns' => ['max' => 10], 'column_width' => ['min' => 3]])['columns']['max']);
    $this->assertSame(10, self::one(['columns' => ['max' => 10], 'column_width' => ['min' => 1]])['columns']['max']);
    $this->assertSame(3, self::one(['columns' => ['max' => 3]])['columns']['max']);
    $this->assertSame(12, self::one(['units' => 24, 'columns' => ['max' => 20], 'column_width' => ['min' => 1]])['columns']['max']);
  }

  /**
   * Rows are bounded between 1 and 1000, the most never below the fewest.
   */
  public function testRows(): void {
    $this->assertSame(['min' => 2, 'max' => 5], self::one(['rows' => ['min' => 2, 'max' => 5]])['rows']);
    $this->assertSame(['min' => 2, 'max' => NULL], self::one(['rows' => ['min' => 2, 'max' => 1]])['rows']);
    $this->assertSame(['min' => 1, 'max' => NULL], self::one(['rows' => ['min' => 0, 'max' => 1001]])['rows']);
    $this->assertSame(['min' => 1, 'max' => 1000], self::one(['rows' => ['max' => 1000]])['rows']);
    $this->assertSame(['min' => 1, 'max' => NULL], self::one(['rows' => ['min' => 1.5, 'max' => '3']])['rows']);
  }

  /**
   * The tile is kept as a non-empty string.
   */
  public function testTile(): void {
    $this->assertSame('card', self::one(['tile' => 'card'])['tile']);
    $this->assertNull(self::one(['tile' => ''])['tile']);
    $this->assertNull(self::one(['tile' => 5])['tile']);
  }

  /**
   * Slots that are named are kept, the other props take the free ones.
   */
  public function testSlots(): void {
    $grids = GridSettings::forComponent(
      ['a' => ['slot' => 'two'], 'b' => [], 'c' => []],
      ['one', 'two', 'three'],
    );
    $this->assertSame(['a', 'b', 'c'], array_column($grids, 'prop'));
    $this->assertSame(['two', 'one', 'three'], array_column($grids, 'slot'));
  }

  /**
   * A slot named twice goes to the first prop; the second takes a free one.
   */
  public function testSlotNamedTwice(): void {
    $props = ['a' => ['slot' => 'one'], 'b' => ['slot' => 'one']];
    $grids = GridSettings::forComponent($props, ['one', 'two']);
    $this->assertSame(['one', 'two'], array_column($grids, 'slot'));
    // With no slot left the second prop is not a grid.
    $grids = GridSettings::forComponent($props, ['one']);
    $this->assertSame(['a'], array_column($grids, 'prop'));
    $this->assertSame(['one'], array_column($grids, 'slot'));
  }

  /**
   * Props beyond the number of slots are dropped.
   */
  public function testMorePropsThanSlots(): void {
    $grids = GridSettings::forComponent(['a' => [], 'b' => [], 'c' => []], ['x', 'y']);
    $this->assertSame(['a', 'b'], array_column($grids, 'prop'));
    $this->assertSame(['x', 'y'], array_column($grids, 'slot'));
    $this->assertSame([], GridSettings::forComponent(['a' => []], []));
  }

  /**
   * A slot that the component does not have is replaced by a positional one.
   */
  public function testUnknownSlotIsPositional(): void {
    $grids = GridSettings::forComponent(['a' => ['slot' => 'nope'], 'b' => ['slot' => 'y']], ['x', 'y']);
    $this->assertSame(['x', 'y'], array_column($grids, 'slot'));
    // A slot that is not a string is no name either.
    $grids = GridSettings::forComponent(['a' => ['slot' => 5]], ['x']);
    $this->assertSame(['x'], array_column($grids, 'slot'));
  }

  /**
   * Own presets are checked and normalized; invalid ones are left out.
   */
  public function testPresets(): void {
    $settings = self::one([
      'presets' => [
      ['label' => 'Two', 'layout' => 't1   t2 | t3 t4 @small:  1'],
        'not an array',
      ['label' => '', 'layout' => 't1'],
      ['label' => 'Broken', 'layout' => 't1 t2 |'],
      ['label' => 5, 'layout' => 't1'],
      ['label' => 'Number', 'layout' => 5],
      ['label' => 'No layout'],
      ['layout' => 't1'],
      ['label' => 'Equal', 'layout' => 't1 t2 / 3 3'],
      ],
    ]);
    $this->assertSame([
      ['label' => 'Two', 'layout' => 't1 t2 | t3 t4 @small: 1'],
      ['label' => 'Equal', 'layout' => 't1 t2'],
    ], $settings['presets']);
  }

  /**
   * An empty list of presets stays an empty list, a missing one is NULL.
   */
  public function testEmptyPresets(): void {
    $this->assertSame([], self::one(['presets' => []])['presets']);
    $this->assertNull(self::one([])['presets']);
    $this->assertNull(self::one(['presets' => 'none'])['presets']);
    $this->assertSame([], self::one(['presets' => [['label' => 'x', 'layout' => '']]])['presets']);
  }

  /**
   * Only a part set to FALSE is switched off.
   */
  public function testEditorParts(): void {
    $editor = self::one(['editor' => ['swipe' => FALSE]])['editor'];
    foreach (GridSettings::EDITOR_PARTS as $part) {
      $this->assertSame($part !== 'swipe', $editor[$part], $part);
    }
    // Anything else than FALSE leaves the part on.
    $editor = self::one(['editor' => ['swipe' => 0, 'merge' => NULL, 'swap' => 'no', 'fit' => TRUE]])['editor'];
    $this->assertSame(array_fill_keys(GridSettings::EDITOR_PARTS, TRUE), $editor);
  }

}
