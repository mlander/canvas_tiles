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
   * The fixed widths a grid has without its own.
   */
  private const BUILT_IN = [
    ['name' => 'small', 'label' => 'narrow', 'width' => '12rem'],
    ['name' => 'medium', 'label' => 'medium', 'width' => '18rem'],
    ['name' => 'large', 'label' => 'wide', 'width' => '24rem'],
  ];

  /**
   * The least row heights a grid has without its own.
   */
  private const BUILT_IN_ROWS = [
    ['name' => 'small', 'label' => 'short', 'height' => '8rem'],
    ['name' => 'medium', 'label' => 'medium', 'height' => '16rem'],
    ['name' => 'large', 'label' => 'tall', 'height' => '24rem'],
  ];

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
      'column_width' => ['min' => 2, 'fixed' => self::BUILT_IN],
      'row_height' => ['least' => self::BUILT_IN_ROWS],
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
    $this->assertSame(4, self::one(['units' => 24])['column_width']['min']);
    $this->assertSame(1, self::one(['units' => 2])['column_width']['min']);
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
    $this->assertSame(2, $settings['column_width']['min']);
    // At the bound itself it is kept.
    $settings = self::one(['columns' => ['min' => 4], 'column_width' => ['min' => 3]]);
    $this->assertSame(3, $settings['column_width']['min']);
    $this->assertSame(2, self::one(['column_width' => ['min' => 0]])['column_width']['min']);
    $this->assertSame(2, self::one(['column_width' => ['min' => '5']])['column_width']['min']);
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

  /**
   * Without its own list a grid has the built-in widths.
   */
  public function testFixedWidthsDefaults(): void {
    $this->assertSame(self::BUILT_IN, GridSettings::fixedWidths([]));
    $this->assertSame(self::BUILT_IN, GridSettings::fixedWidths(['column_width' => ['min' => 3]]));
  }

  /**
   * A list that is not an array gives the built-in widths.
   */
  #[DataProvider('notArrayProvider')]
  public function testFixedWidthsNotArray(mixed $fixed): void {
    $this->assertSame(self::BUILT_IN, GridSettings::fixedWidths(['column_width' => ['fixed' => $fixed]]));
  }

  /**
   * Provides values that are not a list of widths.
   *
   * @return array<string, array{mixed}>
   *   One value per case.
   */
  public static function notArrayProvider(): array {
    return [
      'false' => [FALSE],
      'true' => [TRUE],
      'null' => [NULL],
      'string' => ['20rem'],
      'number' => [20],
    ];
  }

  /**
   * An own list replaces the built-in widths and keeps its order.
   */
  public function testFixedWidthsOwnListReplacesBuiltIns(): void {
    $fixed = GridSettings::fixedWidths([
      'column_width' => [
        'fixed' => [
          'sidebar' => ['label' => 'Sidebar', 'width' => '20rem'],
          'rail' => ['label' => 'Rail', 'width' => '4.5rem'],
          'content' => ['label' => 'Content', 'width' => '60ch'],
        ],
      ],
    ]);
    $this->assertSame([
      ['name' => 'sidebar', 'label' => 'Sidebar', 'width' => '20rem'],
      ['name' => 'rail', 'label' => 'Rail', 'width' => '4.5rem'],
      ['name' => 'content', 'label' => 'Content', 'width' => '60ch'],
    ], $fixed);
  }

  /**
   * A name with a width as text is the short form of an entry.
   */
  public function testFixedWidthsStringShorthand(): void {
    $fixed = GridSettings::fixedWidths(['column_width' => ['fixed' => ['sidebar' => '20rem', 'rail' => '50%']]]);
    $this->assertSame([
      ['name' => 'sidebar', 'label' => 'sidebar', 'width' => '20rem'],
      ['name' => 'rail', 'label' => 'rail', 'width' => '50%'],
    ], $fixed);
  }

  /**
   * A label that is missing, empty or not text falls back to the name.
   */
  public function testFixedWidthsLabelFallback(): void {
    $fixed = GridSettings::fixedWidths([
      'column_width' => [
        'fixed' => [
          'a' => ['width' => '1rem'],
          'b' => ['label' => '', 'width' => '2rem'],
          'c' => ['label' => 5, 'width' => '3rem'],
          'd' => ['label' => NULL, 'width' => '4rem'],
        ],
      ],
    ]);
    $this->assertSame(['a', 'b', 'c', 'd'], array_column($fixed, 'label'));
    $this->assertSame(['1rem', '2rem', '3rem', '4rem'], array_column($fixed, 'width'));
  }

  /**
   * Entries with an invalid name or width are left out.
   */
  #[DataProvider('invalidFixedProvider')]
  public function testFixedWidthsDropsInvalidEntries(mixed $name, mixed $entry): void {
    $fixed = GridSettings::fixedWidths([
      'column_width' => [
        'fixed' => [
          'before' => '1rem',
          $name => $entry,
          'after' => '2rem',
        ],
      ],
    ]);
    $this->assertSame(['before', 'after'], array_column($fixed, 'name'));
  }

  /**
   * Provides invalid entries of a fixed width list.
   *
   * @return array<string, array{mixed, mixed}>
   *   The name and the entry of one case.
   */
  public static function invalidFixedProvider(): array {
    return [
      'uppercase name' => ['Wide', '20rem'],
      'name with a hyphen' => ['wide-1', '20rem'],
      'name starting with a digit' => ['9x', '20rem'],
      'name that is too long' => [str_repeat('a', 33), '20rem'],
      'numeric name' => [5, '20rem'],
      'name fit' => ['fit', '20rem'],
      'zero width' => ['zero', '0rem'],
      'zero width with decimals' => ['zero', '0.00px'],
      'no unit' => ['bare', '20'],
      'space before the unit' => ['spaced', '20 rem'],
      'function' => ['fn', 'calc(1px)'],
      'injected declaration' => ['inject', '1rem;color:red'],
      'negative' => ['neg', '-1rem'],
      'unknown unit' => ['vw', '20vw'],
      'too many digits' => ['big', '12345rem'],
      'too many decimals' => ['fine', '1.2345rem'],
      'width not text' => ['num', 20],
      'width NULL' => ['none', NULL],
      'width array' => ['arr', ['width' => ['20rem']]],
      'entry without a width' => ['nowidth', ['label' => 'No width']],
    ];
  }

  /**
   * An empty list gives no fixed widths at all.
   */
  public function testFixedWidthsEmptyList(): void {
    $this->assertSame([], GridSettings::fixedWidths(['column_width' => ['fixed' => []]]));
    $this->assertSame([], self::one(['column_width' => ['fixed' => []]])['column_width']['fixed']);
  }

  /**
   * The fixed widths are part of the settings of a grid.
   */
  public function testFixedWidthsInSettings(): void {
    $settings = self::one(['column_width' => ['fixed' => ['sidebar' => '20rem']]]);
    $this->assertSame([['name' => 'sidebar', 'label' => 'sidebar', 'width' => '20rem']], $settings['column_width']['fixed']);
  }

  /**
   * The editor part for row heights is on unless it is set to FALSE.
   */
  public function testRowHeightsEditorPart(): void {
    $this->assertContains('row_heights', GridSettings::EDITOR_PARTS);
    $this->assertTrue(self::one([])['editor']['row_heights']);
    $off = self::one(['editor' => ['row_heights' => FALSE]])['editor'];
    $this->assertFalse($off['row_heights']);
    // The other parts stay on.
    $this->assertSame(
      array_fill_keys(array_diff(GridSettings::EDITOR_PARTS, ['row_heights']), TRUE),
      array_diff_key($off, ['row_heights' => TRUE]),
    );
    $this->assertTrue(self::one(['editor' => ['row_heights' => 0]])['editor']['row_heights']);
  }

  /**
   * Without its own list a grid has the built-in row heights.
   */
  public function testRowHeightsDefaults(): void {
    $this->assertSame(self::BUILT_IN_ROWS, GridSettings::rowHeights([]));
    $this->assertSame(self::BUILT_IN_ROWS, GridSettings::rowHeights(['row_height' => ['other' => 1]]));
    $this->assertSame(self::BUILT_IN_ROWS, self::one([])['row_height']['least']);
  }

  /**
   * A list that is not an array gives the built-in row heights.
   */
  #[DataProvider('notArrayProvider')]
  public function testRowHeightsNotArray(mixed $least): void {
    $this->assertSame(self::BUILT_IN_ROWS, GridSettings::rowHeights(['row_height' => ['least' => $least]]));
  }

  /**
   * An own list replaces the built-in row heights and keeps its order.
   */
  public function testRowHeightsOwnListReplacesBuiltIns(): void {
    $least = GridSettings::rowHeights([
      'row_height' => [
        'least' => [
          'banner' => ['label' => 'Banner', 'height' => '70vh'],
          'strip' => ['label' => 'Strip', 'height' => '4.5rem'],
          'hero' => ['label' => 'Hero', 'height' => '50dvh'],
          'full' => ['label' => 'Full', 'height' => '100svh'],
          'line' => ['label' => 'Line', 'height' => '20px'],
          'text' => ['label' => 'Text', 'height' => '10em'],
        ],
      ],
    ]);
    $this->assertSame([
      ['name' => 'banner', 'label' => 'Banner', 'height' => '70vh'],
      ['name' => 'strip', 'label' => 'Strip', 'height' => '4.5rem'],
      ['name' => 'hero', 'label' => 'Hero', 'height' => '50dvh'],
      ['name' => 'full', 'label' => 'Full', 'height' => '100svh'],
      ['name' => 'line', 'label' => 'Line', 'height' => '20px'],
      ['name' => 'text', 'label' => 'Text', 'height' => '10em'],
    ], $least);
  }

  /**
   * A name with a height as text is the short form of an entry.
   */
  public function testRowHeightsStringShorthand(): void {
    $least = GridSettings::rowHeights(['row_height' => ['least' => ['banner' => '70vh', 'strip' => '4rem']]]);
    $this->assertSame([
      ['name' => 'banner', 'label' => 'banner', 'height' => '70vh'],
      ['name' => 'strip', 'label' => 'strip', 'height' => '4rem'],
    ], $least);
  }

  /**
   * A label that is missing, empty or not text falls back to the name.
   */
  public function testRowHeightsLabelFallback(): void {
    $least = GridSettings::rowHeights([
      'row_height' => [
        'least' => [
          'a' => ['height' => '1rem'],
          'b' => ['label' => '', 'height' => '2rem'],
          'c' => ['label' => 5, 'height' => '3rem'],
          'd' => ['label' => NULL, 'height' => '4rem'],
        ],
      ],
    ]);
    $this->assertSame(['a', 'b', 'c', 'd'], array_column($least, 'label'));
    $this->assertSame(['1rem', '2rem', '3rem', '4rem'], array_column($least, 'height'));
  }

  /**
   * Entries with an invalid name or height are left out.
   */
  #[DataProvider('invalidRowHeightProvider')]
  public function testRowHeightsDropsInvalidEntries(mixed $name, mixed $entry): void {
    $least = GridSettings::rowHeights([
      'row_height' => [
        'least' => [
          'before' => '1rem',
          $name => $entry,
          'after' => '2rem',
        ],
      ],
    ]);
    $this->assertSame(['before', 'after'], array_column($least, 'name'));
  }

  /**
   * Provides invalid entries of a row height list.
   *
   * @return array<string, array{mixed, mixed}>
   *   The name and the entry of one case.
   */
  public static function invalidRowHeightProvider(): array {
    return [
      'name equal' => ['equal', '20rem'],
      'name auto' => ['auto', '20rem'],
      'name square' => ['square', '20rem'],
      'name landscape' => ['landscape', '20rem'],
      'name wide' => ['wide', '20rem'],
      'uppercase name' => ['Tall', '20rem'],
      'name with a hyphen' => ['tall-1', '20rem'],
      'name starting with a digit' => ['9x', '20rem'],
      'name that is too long' => [str_repeat('a', 33), '20rem'],
      'numeric name' => [5, '20rem'],
      'zero height' => ['zero', '0rem'],
      'no unit' => ['bare', '20'],
      'percentage' => ['pct', '50%'],
      'ch unit' => ['chars', '10ch'],
      'function' => ['fn', 'calc(1px)'],
      'injected declaration' => ['inject', '1rem;color:red'],
      'negative' => ['neg', '-1rem'],
      'unknown unit' => ['vw', '20vw'],
      'height not text' => ['num', 20],
      'height NULL' => ['none', NULL],
      'height array' => ['arr', ['height' => ['20rem']]],
      'entry without a height' => ['noheight', ['label' => 'No height']],
      'entry with a width only' => ['widthonly', ['label' => 'Width', 'width' => '20rem']],
    ];
  }

  /**
   * An empty list gives no row heights at all.
   */
  public function testRowHeightsEmptyList(): void {
    $this->assertSame([], GridSettings::rowHeights(['row_height' => ['least' => []]]));
    $this->assertSame([], self::one(['row_height' => ['least' => []]])['row_height']['least']);
  }

  /**
   * The row heights are part of the settings of a grid.
   */
  public function testRowHeightsInSettings(): void {
    $settings = self::one(['row_height' => ['least' => ['banner' => '70vh']]]);
    $this->assertSame(['least' => [['name' => 'banner', 'label' => 'banner', 'height' => '70vh']]], $settings['row_height']);
    // The column widths are not touched.
    $this->assertSame(self::BUILT_IN, $settings['column_width']['fixed']);
  }

}
