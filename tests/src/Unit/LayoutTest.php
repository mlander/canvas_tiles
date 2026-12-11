<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\Layout;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests parsing and CSS generation of Tiles layouts.
 *
 * @group canvas_tiles
 */
#[Group('canvas_tiles')]
final class LayoutTest extends UnitTestCase {

  /**
   * The CSS of the base arrangement "t1 t2" under the scope "g".
   */
  private const BASE = '.g{grid-template-areas:"t1 t2";grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}'
    . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}';

  /**
   * The built-in breakpoint list.
   *
   * @return list<array{name: string, mediaQuery: string, columns: int|null}>
   *   The breakpoints.
   */
  private static function small(): array {
    return [['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => 1]];
  }

  /**
   * Tests that valid layouts parse and normalize to canonical spacing.
   */
  #[DataProvider('validProvider')]
  public function testValidLayouts(string $input, string $normalized): void {
    $layout = Layout::parse($input);
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertSame($normalized, $layout->normalized());
    // Normalizing twice gives the same result.
    $again = Layout::parse($layout->normalized());
    $this->assertInstanceOf(Layout::class, $again);
    $this->assertSame($normalized, $again->normalized());
  }

  /**
   * Provides valid layouts.
   *
   * @return array<string, array{string, string}>
   *   Input and normalized output.
   */
  public static function validProvider(): array {
    return [
      'plain' => ['t1 t2 | t3 t4', 't1 t2 | t3 t4'],
      'widths' => ['t1 t1 t2 | t3 t4 t2 / 6 3 3', 't1 t1 t2 | t3 t4 t2 / 6 3 3'],
      'overrides' => [
        't1 t1 t2 | t3 t4 t2 / 6 3 3 @medium: 2 @small: t2 | t1 | t3 | t4',
        't1 t1 t2 | t3 t4 t2 / 6 3 3 @medium: 2 @small: t2 | t1 | t3 | t4',
      ],
      'inherit' => ['t1 t2 @small: inherit', 't1 t2 @small: inherit'],
      'extra whitespace' => ["  t1   t2|t3  t4  /  1  2 \n@small:   2 ", 't1 t2 | t3 t4 / 1 2 @small: 2'],
      'empty cell' => ['t1 . | t2 t3', 't1 . | t2 t3'],
      'kinds' => ['t1 t2 t3 / 3:medium 6 3:fit', 't1 t2 t3 / 3:medium 6 3:fit'],
      'kinds with equal widths' => ['t1 t2 /  6:small   6', 't1 t2 / 6:small 6'],
      'kinds in an override' => ['t1 t2 @small: t2 t1 / 4:large 8', 't1 t2 @small: t2 t1 / 4:large 8'],
      'custom kind' => ['t1 t2 / 6:sidebar 6', 't1 t2 / 6:sidebar 6'],
      'custom kind in an override' => ['t1 t2 @small: t2 t1 / 4:sidebar 8', 't1 t2 @small: t2 t1 / 4:sidebar 8'],
      'custom kind with digits and underscore' => ['t1 t2 / 6:wide_2 6:fit', 't1 t2 / 6:wide_2 6:fit'],
      'longest custom kind' => [
        't1 t2 / 6:' . str_repeat('a', 32) . ' 6',
        't1 t2 / 6:' . str_repeat('a', 32) . ' 6',
      ],
      'heights' => ['t1 t2 | t3 t4 / large .', 't1 t2 | t3 t4 / large .'],
      'widths and heights' => ['t1 t2 | t3 t4 / 6 3 / large .', 't1 t2 | t3 t4 / 6 3 / large .'],
      'kinds and heights' => [
        't1 t2 | t3 t4 / 6:small 3:fit / small medium',
        't1 t2 | t3 t4 / 6:small 3:fit / small medium',
      ],
      'equal heights' => ['t1 t2 | t3 t4 / equal equal', 't1 t2 | t3 t4 / equal equal'],
      'custom height' => ['t1 t2 / tall_2', 't1 t2 / tall_2'],
      'heights in an override' => ['t1 t2 @small: t2 t1 / large', 't1 t2 @small: t2 t1 / large'],
      'widths and heights in an override' => [
        't1 t2 | t3 t4 @small: t3 t4 | t1 t2 / 4 8 / equal large',
        't1 t2 | t3 t4 @small: t3 t4 | t1 t2 / 4 8 / equal large',
      ],
      'extra whitespace in heights' => ['t1 t2|t3 t4 /large   .  @small: 1', 't1 t2 | t3 t4 / large . @small: 1'],
      'only dots are dropped' => ['t1 t2 | t3 t4 / . .', 't1 t2 | t3 t4'],
      'equal widths are dropped, heights stay' => ['t1 t2 | t3 t4 / 6 6 / equal equal', 't1 t2 | t3 t4 / equal equal'],
      'uneven widths stay, dots are dropped' => ['t1 t2 | t3 t4 / 6 3 / . .', 't1 t2 | t3 t4 / 6 3'],
      'twelve columns' => ['t1 t2 t3 t4 t5 t6 t7 t8 t9 t10 t11 t12', 't1 t2 t3 t4 t5 t6 t7 t8 t9 t10 t11 t12'],
    ];
  }

  /**
   * Tests that invalid base arrangements fail to parse.
   */
  #[DataProvider('invalidProvider')]
  public function testInvalidLayouts(string $input): void {
    $this->assertNull(Layout::parse($input));
  }

  /**
   * Provides invalid layouts.
   *
   * @return array<string, array{string}>
   *   One input per case.
   */
  public static function invalidProvider(): array {
    return [
      'empty' => [''],
      'ragged rows' => ['t1 t2 | t3'],
      'non rectangular tile' => ['t1 t1 | t2 t1'],
      'split tile' => ['t1 t2 t1'],
      'too many columns' => ['t1 t2 t3 t4 t5 t6 t7 t8 t9 t10 t11 t12 t13'],
      'only empty cells' => ['. .'],
      'widths too few' => ['t1 t2 / 1'],
      'widths too many' => ['t1 t2 / 1 2 3'],
      'zero width' => ['t1 t2 / 0 1'],
      'bad cell' => ['t0 t1'],
      'two width sections' => ['t1 t2 / 1 1 / 1 1'],
      'uppercase kind' => ['t1 t2 / 6:Wide 6'],
      'kind starting with a digit' => ['t1 t2 / 6:9x 6'],
      'kind that is too long' => ['t1 t2 / 6:' . str_repeat('a', 33) . ' 6'],
      'two kinds' => ['t1 t2 / 6:fit:fit 6'],
      'empty kind' => ['t1 t2 / 6: 6'],
      'kind without width' => ['t1 t2 / :fit 6'],
      'zero width with kind' => ['t1 t2 / 0:fit 6'],
      'heights before widths' => ['t1 t2 / large / 6 6'],
      'two height sections' => ['t1 t2 / large / small'],
      'too few heights' => ['t1 t2 | t3 t4 / large'],
      'too many heights' => ['t1 t2 / large small'],
      'uppercase height' => ['t1 t2 / Large'],
      'height starting with a digit' => ['t1 t2 / 9x'],
      'height that is too long' => ['t1 t2 / ' . str_repeat('a', 33)],
      'empty section' => ['t1 t2 /'],
      'empty section after widths' => ['t1 t2 / 6 3 /'],
      'widths and too few heights' => ['t1 t2 | t3 t4 / 6 3 / large'],
    ];
  }

  /**
   * Tests that an override with an invalid kind is dropped.
   */
  public function testInvalidKindOverrideIsDropped(): void {
    $layout = Layout::parse('t1 t2 @small: t2 t1 / 4:Wide 8 @medium: 2');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertSame('t1 t2 @medium: 2', $layout->normalized());
  }

  /**
   * Tests that an invalid override is dropped and a valid one is kept.
   */
  public function testInvalidOverrideIsDropped(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 @medium: t1 t2 | t3 @small: 2 @large: 13 @wide: inherit');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertSame('t1 t2 | t3 t4 @small: 2 @wide: inherit', $layout->normalized());
    $this->assertSame(['small', 'wide'], $layout->overrideNames());
    $this->assertSame(2, $layout->columnCount());
  }

  /**
   * Tests that the last override with a given name wins.
   */
  public function testLastOverrideWins(): void {
    $layout = Layout::parse('t1 t2 @small: 2 @small: 3');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertSame('t1 t2 @small: 3', $layout->normalized());
  }

  /**
   * Tests CSS for a plain layout and the built-in small breakpoint.
   */
  public function testCssPlain(): void {
    $layout = Layout::parse('t1 t2 | t3 t4');
    $this->assertInstanceOf(Layout::class, $layout);
    $expected = '.g{grid-template-areas:"t1 t2" "t3 t4";grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}'
      . '.g>:nth-child(3){grid-area:t3}.g>:nth-child(4){grid-area:t4}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:none;grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1}'
      . '.g>:nth-child(n){grid-area:auto}}';
    $this->assertSame($expected, $layout->toCss('g', self::small()));
  }

  /**
   * Tests that inherit suppresses the breakpoint default.
   */
  public function testCssInherit(): void {
    $layout = Layout::parse('t1 t2 @small: inherit');
    $this->assertInstanceOf(Layout::class, $layout);
    $expected = '.g{grid-template-areas:"t1 t2";grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}';
    $this->assertSame($expected, $layout->toCss('g', self::small()));
  }

  /**
   * Tests widths with a columns override and an arrangement override.
   */
  public function testCssWidthsAndOverrides(): void {
    $layout = Layout::parse('t1 t1 t2 | t3 t4 t2 / 6 3 3 @medium: 2 @small: t2 | t1 | t3 | t4');
    $this->assertInstanceOf(Layout::class, $layout);
    $breakpoints = [
      ['name' => 'medium', 'mediaQuery' => '(max-width: 60rem)', 'columns' => NULL],
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => 1],
    ];
    $expected = '.g{grid-template-areas:"t1 t1 t2" "t3 t4 t2";grid-template-columns:minmax(0,6fr) minmax(0,3fr) minmax(0,3fr);--canvas-tiles-cols:3}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}'
      . '.g>:nth-child(3){grid-area:t3}.g>:nth-child(4){grid-area:t4}'
      . '@container canvas-tiles (max-width: 60rem){.g{grid-template-areas:none;grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}'
      . '.g>:nth-child(n){grid-area:auto}}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:"t2" "t1" "t3" "t4";grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1}'
      . '.g>:nth-child(n){grid-area:auto}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}'
      . '.g>:nth-child(3){grid-area:t3}.g>:nth-child(4){grid-area:t4}}';
    $this->assertSame($expected, $layout->toCss('g', $breakpoints));
  }

  /**
   * Tests columns that fit their content or have a fixed width.
   */
  public function testCssColumnKinds(): void {
    $layout = Layout::parse('t1 t2 t3 t4 / 3:medium 6 3:fit 2:large');
    $this->assertInstanceOf(Layout::class, $layout);
    $expected = '.g{grid-template-areas:"t1 t2 t3 t4";grid-template-columns:'
      . 'min(100%,var(--canvas-tiles-column-medium,18rem)) minmax(0,6fr) auto min(100%,var(--canvas-tiles-column-large,24rem));'
      . '--canvas-tiles-cols:4}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}'
      . '.g>:nth-child(3){grid-area:t3}.g>:nth-child(4){grid-area:t4}';
    $this->assertSame($expected, $layout->toCss('g', []));
    $small = Layout::parse('t1 t2 / 6:small 6');
    $this->assertInstanceOf(Layout::class, $small);
    $this->assertStringContainsString(
      'grid-template-columns:min(100%,var(--canvas-tiles-column-small,12rem)) minmax(0,6fr);',
      $small->toCss('g', []),
    );
  }

  /**
   * Tests that a grid can name its own fixed widths.
   */
  public function testCssCustomFixedWidths(): void {
    $layout = Layout::parse('t1 t2 t3 / 6:sidebar 6 3:medium');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', [], ['sidebar' => '20rem']);
    // A name in the map is a fixed width; one that is not is a share.
    $this->assertStringContainsString(
      'grid-template-columns:min(100%,var(--canvas-tiles-column-sidebar,20rem)) minmax(0,6fr) minmax(0,3fr);',
      $css,
    );
  }

  /**
   * Tests that the built-in widths apply when no map is given.
   */
  public function testCssDefaultFixedWidths(): void {
    $layout = Layout::parse('t1 t2 t3 / 3:small 3:medium 3:large');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', []);
    $this->assertStringContainsString('var(--canvas-tiles-column-small,12rem)', $css);
    $this->assertStringContainsString('var(--canvas-tiles-column-medium,18rem)', $css);
    $this->assertStringContainsString('var(--canvas-tiles-column-large,24rem)', $css);
    $this->assertSame($css, $layout->toCss('g', [], Layout::COLUMN));
  }

  /**
   * Tests that a custom name is a share where the grid has no widths.
   */
  public function testCssNameNotInMapIsShare(): void {
    $layout = Layout::parse('t1 t2 / 4:sidebar 8');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertStringContainsString(
      'grid-template-columns:minmax(0,4fr) minmax(0,8fr);',
      $layout->toCss('g', []),
    );
    // An empty map makes even the built-in names shares.
    $built_in = Layout::parse('t1 t2 / 4:small 8');
    $this->assertInstanceOf(Layout::class, $built_in);
    $this->assertStringContainsString(
      'grid-template-columns:minmax(0,4fr) minmax(0,8fr);',
      $built_in->toCss('g', [], []),
    );
    // The fit kind does not depend on the map.
    $fit = Layout::parse('t1 t2 / 4:fit 8');
    $this->assertInstanceOf(Layout::class, $fit);
    $this->assertStringContainsString('grid-template-columns:auto minmax(0,8fr);', $fit->toCss('g', [], []));
  }

  /**
   * Tests that the map of fixed widths reaches an arrangement in an override.
   */
  public function testCssCustomFixedWidthsInOverride(): void {
    $breakpoints = [['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL]];
    $layout = Layout::parse('t1 t2 @small: t2 t1 / 4:sidebar 8');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertStringContainsString(
      'grid-template-columns:min(100%,var(--canvas-tiles-column-sidebar,20rem)) minmax(0,8fr);',
      $layout->toCss('g', $breakpoints, ['sidebar' => '20rem']),
    );
  }

  /**
   * Tests which layouts have a column of a fixed width.
   */
  public function testHasFixedColumns(): void {
    $this->assertTrue(Layout::parse('t1 t2 / 6:sidebar 6')?->hasFixedColumns());
    $this->assertTrue(Layout::parse('t1 t2 / 6:small 6')?->hasFixedColumns());
    $this->assertTrue(Layout::parse('t1 t2 / 6:fit 6:sidebar')?->hasFixedColumns());
    // Only in an arrangement of a breakpoint.
    $this->assertTrue(Layout::parse('t1 t2 @small: t2 t1 / 4:sidebar 8')?->hasFixedColumns());
    $this->assertFalse(Layout::parse('t1 t2 / 6:fit 6')?->hasFixedColumns());
    $this->assertFalse(Layout::parse('t1 t2 @small: t2 t1 / 4:fit 8')?->hasFixedColumns());
    $this->assertFalse(Layout::parse('t1 t2 / 3 9')?->hasFixedColumns());
    $this->assertFalse(Layout::parse('t1 t2')?->hasFixedColumns());
    $this->assertFalse(Layout::parse('t1 t2 @small: 1 @medium: swipe')?->hasFixedColumns());
  }

  /**
   * Tests that unsafe characters are removed from media queries.
   */
  public function testCssCleansMediaQuery(): void {
    $layout = Layout::parse('t1');
    $this->assertInstanceOf(Layout::class, $layout);
    $breakpoints = [
      ['name' => 'small', 'mediaQuery' => ' (max-width: 40rem) }; <b> ', 'columns' => 1],
      ['name' => 'wide', 'mediaQuery' => '{};<>', 'columns' => 1],
    ];
    $expected = '.g{grid-template-areas:"t1";grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1}'
      . '.g>:nth-child(1){grid-area:t1}'
      . '@media (max-width: 40rem)  b{.g{grid-template-areas:none;grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1}'
      . '.g>:nth-child(n){grid-area:auto}}';
    $this->assertSame($expected, $layout->toCss('g', $breakpoints));
  }

  /**
   * Tests which media queries become a condition on the width of the grid.
   */
  public function testWidthCondition(): void {
    $this->assertSame('(max-width: 40rem)', Layout::widthCondition('(max-width: 40rem)'));
    $this->assertSame('(min-width: 700px)', Layout::widthCondition('all and (min-width: 700px)'));
    $this->assertSame('(min-width: 30em) and (max-width: 60em)', Layout::widthCondition('only screen and (min-width: 30em) and (max-width: 60em)'));
    $this->assertNull(Layout::widthCondition('print'));
    $this->assertNull(Layout::widthCondition('(orientation: landscape)'));
    $this->assertNull(Layout::widthCondition('(max-width: 40rem) and (prefers-reduced-motion: reduce)'));
    $this->assertNull(Layout::widthCondition('(max-width: 40rem), print'));
  }

  /**
   * Tests that a query on something other than a width stays a media query.
   */
  public function testOtherQueriesStayMediaQueries(): void {
    $layout = Layout::parse('t1 t2');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', [
      ['name' => 'paper', 'mediaQuery' => 'print', 'columns' => 1],
      ['name' => 'small', 'mediaQuery' => 'all and (max-width: 40rem)', 'columns' => 1],
    ]);
    $this->assertStringContainsString('@media print{.g{', $css);
    $this->assertStringContainsString('@container canvas-tiles (max-width: 40rem){.g{', $css);
  }

  /**
   * Tests a breakpoint that shows the tiles in reverse order.
   */
  public function testReversedColumns(): void {
    $breakpoints = [
      ['name' => 'medium', 'mediaQuery' => '(max-width: 60rem)', 'columns' => NULL],
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL],
    ];
    $layout = Layout::parse('t1 t2 t3 @medium: 2 @small: 1 reversed');
    $this->assertNotNull($layout);
    $this->assertSame('t1 t2 t3 @medium: 2 @small: 1 reversed', $layout->normalized());
    // Both breakpoints apply to a narrow grid, so each one sets the order.
    $expected = '.g{grid-template-areas:"t1 t2 t3";grid-template-columns:repeat(3,minmax(0,1fr));--canvas-tiles-cols:3}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}.g>:nth-child(3){grid-area:t3}'
      . '@container canvas-tiles (max-width: 60rem){.g{grid-template-areas:none;grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}'
      . '.g>:nth-child(n){grid-area:auto;order:0}}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:none;grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1}'
      . '.g>:nth-child(n){grid-area:auto;order:0}'
      . '.g>:nth-child(1){order:-1}.g>:nth-child(2){order:-2}.g>:nth-child(3){order:-3}}';
    $this->assertSame($expected, $layout->toCss('g', $breakpoints));
    // A number of columns that is out of range is dropped, reversed or not.
    $this->assertSame('t1 t2', Layout::parse('t1 t2 @small: 0 reversed')?->normalized());
  }

  /**
   * Tests tiles that follow each other in as many columns as fit.
   */
  public function testAutoColumns(): void {
    $breakpoints = [['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => 1]];
    $layout = Layout::parse('t1 t2 t3 @default: auto medium');
    $this->assertNotNull($layout);
    $this->assertSame('t1 t2 t3 @default: auto medium', $layout->normalized());
    $this->assertFalse($layout->swipes());
    // The tiles adapt on their own, so the single column the breakpoint
    // comes with is not applied.
    $expected = '.g{grid-template-areas:none;'
      . 'grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--canvas-tiles-fit-medium,16rem)),1fr));'
      . '--canvas-tiles-cols:initial}'
      . '.g>*{aspect-ratio:var(--canvas-tiles-ratio,auto)}';
    $this->assertSame($expected, $layout->toCss('g', $breakpoints));
    $this->assertSame('t1 t2', Layout::parse('t1 t2 @small: auto huge')?->normalized());
  }

  /**
   * Tests a breakpoint that shows the tiles as one row to swipe through.
   */
  public function testSwipeRow(): void {
    $breakpoints = [
      ['name' => 'medium', 'mediaQuery' => '(max-width: 60rem)', 'columns' => NULL],
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL],
    ];
    $layout = Layout::parse('t1 t2 @medium: swipe @small: 1');
    $this->assertNotNull($layout);
    $this->assertSame('t1 t2 @medium: swipe @small: 1', $layout->normalized());
    $this->assertTrue($layout->swipes());
    // Both breakpoints apply to a narrow grid, so the second undoes the row.
    $expected = '.g{grid-template-areas:"t1 t2";grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}'
      . '@container canvas-tiles (max-width: 60rem){.g{grid-template-areas:none;grid-template-columns:none;'
      . 'grid-auto-flow:column;grid-auto-columns:var(--canvas-tiles-swipe-width,80%);overflow-x:auto;'
      . 'scroll-snap-type:x mandatory;overscroll-behavior-x:contain;--canvas-tiles-cols:1.25}'
      . '.g>:nth-child(n){grid-area:auto;scroll-snap-align:start}}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:none;'
      . 'grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1;'
      . 'grid-auto-flow:row;grid-auto-columns:auto;overflow-x:visible;scroll-snap-type:none}'
      . '.g>:nth-child(n){grid-area:auto;scroll-snap-align:none}}';
    $this->assertSame($expected, $layout->toCss('g', $breakpoints));
  }

  /**
   * Tests that an override with an invalid heights section is dropped.
   */
  public function testInvalidHeightsOverrideIsDropped(): void {
    $layout = Layout::parse('t1 t2 @small: t2 t1 / Large @medium: 2');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertSame('t1 t2 @medium: 2', $layout->normalized());
    $layout = Layout::parse('t1 t2 @small: t2 t1 / large / 4 8 @medium: 2');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertSame('t1 t2 @medium: 2', $layout->normalized());
  }

  /**
   * Tests the tracks of rows of every kind.
   */
  public function testCssRowHeights(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 | t5 t6 | t7 t8 / large equal . gone');
    $this->assertInstanceOf(Layout::class, $layout);
    $expected = '.g{grid-template-areas:"t1 t2" "t3 t4" "t5 t6" "t7 t8";'
      . 'grid-template-columns:repeat(2,minmax(0,1fr));'
      . 'grid-template-rows:minmax(var(--canvas-tiles-row-large,24rem),auto) minmax(4rem,1fr) '
      . 'var(--canvas-tiles-row,minmax(4rem,auto)) var(--canvas-tiles-row,minmax(4rem,auto));'
      . '--canvas-tiles-cols:2}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}'
      . '.g>:nth-child(3){grid-area:t3}.g>:nth-child(4){grid-area:t4}'
      . '.g>:nth-child(5){grid-area:t5}.g>:nth-child(6){grid-area:t6}'
      . '.g>:nth-child(7){grid-area:t7}.g>:nth-child(8){grid-area:t8}';
    $this->assertSame($expected, $layout->toCss('g', []));
  }

  /**
   * Tests the rows of a shape and the row as tall as its content.
   */
  public function testCssRowShapesAndContent(): void {
    $layout = Layout::parse('t1 | t2 | t3 | t4 | t5 / square landscape wide auto .');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertSame('t1 | t2 | t3 | t4 | t5 / square landscape wide auto .', $layout->normalized());
    $expected = 'grid-template-rows:minmax(calc(var(--canvas-tiles-col-width) / 1),auto) '
      . 'minmax(calc(var(--canvas-tiles-col-width) / 1.3333),auto) '
      . 'minmax(calc(var(--canvas-tiles-col-width) / 1.7778),auto) '
      . 'minmax(4rem,auto) var(--canvas-tiles-row,minmax(4rem,auto));';
    $this->assertStringContainsString($expected, $layout->toCss('g', []));
    // A grid cannot give these names a height of its own.
    $own = ['square' => '1rem', 'auto' => '2rem', 'wide' => '3rem', 'landscape' => '4rem'];
    $this->assertStringContainsString($expected, $layout->toCss('g', [], Layout::COLUMN, $own));
  }

  /**
   * Tests that the rows come after the columns and before the column count.
   */
  public function testCssRowHeightsAfterWidths(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 / 6:fit 3 / small .');
    $this->assertInstanceOf(Layout::class, $layout);
    $this->assertStringContainsString(
      'grid-template-columns:auto minmax(0,3fr);'
      . 'grid-template-rows:minmax(var(--canvas-tiles-row-small,8rem),auto) var(--canvas-tiles-row,minmax(4rem,auto));'
      . '--canvas-tiles-cols:2}',
      $layout->toCss('g', []),
    );
  }

  /**
   * Tests that a grid can name its own row heights.
   */
  public function testCssCustomRowHeights(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 / banner medium');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', [], Layout::COLUMN, ['banner' => '30vh']);
    // A name in the map is a least height; one that is not is a plain row.
    $this->assertStringContainsString(
      'grid-template-rows:minmax(var(--canvas-tiles-row-banner,30vh),auto) var(--canvas-tiles-row,minmax(4rem,auto));',
      $css,
    );
  }

  /**
   * Tests that the built-in heights apply when no map is given.
   */
  public function testCssDefaultRowHeights(): void {
    $layout = Layout::parse('t1 | t2 | t3 / small medium large');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', []);
    $this->assertStringContainsString('var(--canvas-tiles-row-small,8rem)', $css);
    $this->assertStringContainsString('var(--canvas-tiles-row-medium,16rem)', $css);
    $this->assertStringContainsString('var(--canvas-tiles-row-large,24rem)', $css);
    $this->assertSame($css, $layout->toCss('g', [], Layout::COLUMN, Layout::ROW));
    // An empty map makes even the built-in names plain rows.
    $plain = $layout->toCss('g', [], Layout::COLUMN, []);
    $this->assertStringNotContainsString('--canvas-tiles-row-', $plain);
    $this->assertStringContainsString(
      'grid-template-rows:var(--canvas-tiles-row,minmax(4rem,auto)) var(--canvas-tiles-row,minmax(4rem,auto)) '
      . 'var(--canvas-tiles-row,minmax(4rem,auto));',
      $plain,
    );
  }

  /**
   * Tests that the map of row heights reaches an arrangement in a breakpoint.
   */
  public function testCssCustomRowHeightsInOverride(): void {
    $breakpoints = [['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL]];
    $layout = Layout::parse('t1 t2 @small: t2 t1 / banner');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', $breakpoints, Layout::COLUMN, ['banner' => '30vh']);
    $this->assertStringContainsString(
      '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:"t2 t1";'
      . 'grid-template-columns:repeat(2,minmax(0,1fr));'
      . 'grid-template-rows:minmax(var(--canvas-tiles-row-banner,30vh),auto);--canvas-tiles-cols:2}',
      $css,
    );
    // The base arrangement has no heights and has nothing to undo.
    $this->assertStringContainsString('.g{grid-template-areas:"t1 t2";grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}', $css);
  }

  /**
   * Tests that a layout without row heights has no row template.
   */
  public function testCssWithoutRowHeights(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 / 6 3 @small: t2 t1 | t4 t3 @medium: 2 @wide: swipe @narrow: auto small');
    $this->assertInstanceOf(Layout::class, $layout);
    $breakpoints = [
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL],
      ['name' => 'medium', 'mediaQuery' => '(max-width: 50rem)', 'columns' => NULL],
      ['name' => 'wide', 'mediaQuery' => '(max-width: 60rem)', 'columns' => NULL],
      ['name' => 'narrow', 'mediaQuery' => '(max-width: 70rem)', 'columns' => NULL],
    ];
    $this->assertStringNotContainsString('grid-template-rows', $layout->toCss('g', $breakpoints));
    $always = Layout::parse('t1 t2 @default: 1');
    $this->assertInstanceOf(Layout::class, $always);
    $this->assertStringNotContainsString('grid-template-rows', $always->toCss('g', self::small()));
  }

  /**
   * Tests that a breakpoint of columns undoes the rows of the base.
   */
  public function testCssColumnsUndoRowHeights(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 / large . @small: 1');
    $this->assertInstanceOf(Layout::class, $layout);
    $expected = '.g{grid-template-areas:"t1 t2" "t3 t4";grid-template-columns:repeat(2,minmax(0,1fr));'
      . 'grid-template-rows:minmax(var(--canvas-tiles-row-large,24rem),auto) var(--canvas-tiles-row,minmax(4rem,auto));'
      . '--canvas-tiles-cols:2}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}'
      . '.g>:nth-child(3){grid-area:t3}.g>:nth-child(4){grid-area:t4}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:none;grid-template-rows:none;'
      . 'grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1}'
      . '.g>:nth-child(n){grid-area:auto}}';
    $this->assertSame($expected, $layout->toCss('g', self::small()));
  }

  /**
   * Tests that automatic and swipe breakpoints undo the rows of the base.
   */
  public function testCssAutoAndSwipeUndoRowHeights(): void {
    $breakpoints = [
      ['name' => 'medium', 'mediaQuery' => '(max-width: 60rem)', 'columns' => NULL],
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL],
    ];
    $layout = Layout::parse('t1 t2 / small @medium: auto small @small: swipe');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', $breakpoints);
    $this->assertStringContainsString(
      '@container canvas-tiles (max-width: 60rem){.g{grid-template-areas:none;grid-template-rows:none;'
      . 'grid-template-columns:repeat(auto-fit,',
      $css,
    );
    $this->assertStringContainsString(
      '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:none;grid-template-rows:none;'
      . 'grid-template-columns:none;',
      $css,
    );
  }

  /**
   * Tests that an arrangement without heights undoes those of the base.
   */
  public function testCssArrangementUndoesRowHeights(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 / large . @small: t2 t1 | t4 t3');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', self::small());
    $this->assertStringContainsString(
      '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:"t2 t1" "t4 t3";'
      . 'grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:none;--canvas-tiles-cols:2}',
      $css,
    );
    // An arrangement with heights of its own sets them instead.
    $own = Layout::parse('t1 t2 | t3 t4 / large . @small: t2 t1 | t4 t3 / . equal');
    $this->assertInstanceOf(Layout::class, $own);
    $css = $own->toCss('g', self::small());
    $this->assertStringContainsString(
      'grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:var(--canvas-tiles-row,minmax(4rem,auto)) '
      . 'minmax(4rem,1fr);--canvas-tiles-cols:2}',
      $css,
    );
    $this->assertStringNotContainsString('grid-template-rows:none', $css);
  }

  /**
   * Tests that a base without heights is undone where a breakpoint has them.
   */
  public function testCssBaseWithoutHeightsIsNotUndone(): void {
    $layout = Layout::parse('t1 t2 | t3 t4 @small: t2 t1 | t4 t3 / large .');
    $this->assertInstanceOf(Layout::class, $layout);
    $css = $layout->toCss('g', self::small());
    $this->assertStringContainsString('.g{grid-template-areas:"t1 t2" "t3 t4";grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}', $css);
    $this->assertStringContainsString(
      'grid-template-rows:minmax(var(--canvas-tiles-row-large,24rem),auto) var(--canvas-tiles-row,minmax(4rem,auto));',
      $css,
    );
  }

  /**
   * Tests which layouts have a row with a height.
   */
  public function testHasRowHeights(): void {
    $this->assertTrue(Layout::parse('t1 t2 | t3 t4 / large .')?->hasRowHeights());
    $this->assertTrue(Layout::parse('t1 t2 | t3 t4 / large .')?->hasRowHeights(TRUE));
    $this->assertTrue(Layout::parse('t1 t2 | t3 t4 / equal equal')?->hasRowHeights());
    $this->assertFalse(Layout::parse('t1 t2 | t3 t4 / equal equal')?->hasRowHeights(TRUE));
    $this->assertTrue(Layout::parse('t1 t2 | t3 t4 / equal tall_2')?->hasRowHeights(TRUE));
    // Only in an arrangement of a breakpoint.
    $this->assertTrue(Layout::parse('t1 t2 @small: t2 t1 / large')?->hasRowHeights());
    $this->assertTrue(Layout::parse('t1 t2 @small: t2 t1 / large')?->hasRowHeights(TRUE));
    $this->assertTrue(Layout::parse('t1 t2 @small: t2 t1 / equal')?->hasRowHeights());
    $this->assertFalse(Layout::parse('t1 t2 @small: t2 t1 / equal')?->hasRowHeights(TRUE));
    // A shape and the height of the content need no name from the grid.
    $this->assertTrue(Layout::parse('t1 t2 | t3 t4 / square auto')?->hasRowHeights());
    $this->assertFalse(Layout::parse('t1 t2 | t3 t4 / square auto')?->hasRowHeights(TRUE));
    $this->assertFalse(Layout::parse('t1 t2 | t3 t4 / landscape wide')?->hasRowHeights(TRUE));
    // Dots are no heights.
    $this->assertFalse(Layout::parse('t1 t2 | t3 t4 / . .')?->hasRowHeights());
    $this->assertFalse(Layout::parse('t1 t2 | t3 t4 / 6 3')?->hasRowHeights());
    $this->assertFalse(Layout::parse('t1 t2')?->hasRowHeights());
    $this->assertFalse(Layout::parse('t1 t2 @small: 1 @medium: swipe')?->hasRowHeights());
  }

  /**
   * Tests that the built-in row heights are the ones the style sheet knows.
   */
  public function testRowConstants(): void {
    $this->assertSame(['small' => '8rem', 'medium' => '16rem', 'large' => '24rem'], Layout::ROW);
    $this->assertSame('equal', Layout::EQUAL);
  }

  /**
   * Tests that the cases shared with the JavaScript model read the same.
   *
   * The same file is read by tests/js/tiles-model.test.js.
   */
  #[DataProvider('sharedFixtureProvider')]
  public function testSharedFixtures(string $input, ?string $normalized): void {
    $this->assertSame($normalized, Layout::parse($input)?->normalized());
  }

  /**
   * Provides the cases of tests/fixtures/layouts.json.
   *
   * @return array<string, array{string, string|null}>
   *   Input and normalized output, or NULL when the input is invalid.
   */
  public static function sharedFixtureProvider(): array {
    $json = file_get_contents(__DIR__ . '/../../fixtures/layouts.json');
    $cases = json_decode((string) $json, TRUE, 512, JSON_THROW_ON_ERROR);
    $data = [];
    foreach ($cases as $i => $case) {
      $data[$i . ': ' . json_encode($case['input'])] = [$case['input'], $case['normalized']];
    }
    return $data;
  }

  /**
   * Tests that a string over the length limit is not read.
   */
  public function testTooLongLayoutIsNull(): void {
    $long = 't1 t2 @small: 2' . str_repeat(' ', Layout::MAX_LENGTH);
    $this->assertGreaterThan(Layout::MAX_LENGTH, strlen($long));
    $this->assertNull(Layout::parse($long));
    $this->assertNotNull(Layout::parse('t1 t2 @small: 2'));
    // The limit itself is still read.
    $edge = 't1 t2' . str_repeat(' ', Layout::MAX_LENGTH - 5);
    $this->assertSame(Layout::MAX_LENGTH, strlen($edge));
    $this->assertNotNull(Layout::parse($edge));
  }

  /**
   * Tests that a columns breakpoint after an auto one resets the ratio.
   */
  public function testColumnsAfterAutoResetsAspectRatio(): void {
    $breakpoints = [
      ['name' => 'medium', 'mediaQuery' => '(max-width: 60rem)', 'columns' => NULL],
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL],
    ];
    $layout = Layout::parse('t1 t2 @medium: auto small @small: 1');
    $this->assertNotNull($layout);
    $expected = 'BASE'
      . '@container canvas-tiles (max-width: 60rem){.g{grid-template-areas:none;'
      . 'grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--canvas-tiles-fit-small,12rem)),1fr));'
      . '--canvas-tiles-cols:initial}'
      . '.g>:nth-child(n){grid-area:auto;aspect-ratio:var(--canvas-tiles-ratio,auto)}}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:none;'
      . 'grid-template-columns:repeat(1,minmax(0,1fr));--canvas-tiles-cols:1}'
      . '.g>:nth-child(n){grid-area:auto;aspect-ratio:auto}}';
    $this->assertSame(str_replace('BASE', self::BASE, $expected), $layout->toCss('g', $breakpoints));
  }

  /**
   * Tests that an arrangement after a swipe breakpoint undoes the swipe.
   */
  public function testArrangementAfterSwipeResetsSwipe(): void {
    $breakpoints = [
      ['name' => 'medium', 'mediaQuery' => '(max-width: 60rem)', 'columns' => NULL],
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL],
    ];
    $layout = Layout::parse('t1 t2 @medium: swipe @small: t2 t1');
    $this->assertNotNull($layout);
    $this->assertTrue($layout->swipes());
    $expected = self::BASE
      . '@container canvas-tiles (max-width: 60rem){.g{grid-template-areas:none;grid-template-columns:none;'
      . 'grid-auto-flow:column;grid-auto-columns:var(--canvas-tiles-swipe-width,80%);overflow-x:auto;'
      . 'scroll-snap-type:x mandatory;overscroll-behavior-x:contain;--canvas-tiles-cols:1.25}'
      . '.g>:nth-child(n){grid-area:auto;scroll-snap-align:start}}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:"t2 t1";'
      . 'grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2;'
      . 'grid-auto-flow:row;grid-auto-columns:auto;overflow-x:visible;scroll-snap-type:none}'
      . '.g>:nth-child(n){grid-area:auto;scroll-snap-align:none}'
      . '.g>:nth-child(1){grid-area:t1}.g>:nth-child(2){grid-area:t2}}';
    $this->assertSame($expected, $layout->toCss('g', $breakpoints));
  }

  /**
   * Tests auto columns at every width together with a named breakpoint.
   */
  public function testDefaultAutoWithNamedBreakpoint(): void {
    $layout = Layout::parse('t1 t2 @default: auto small @small: 2');
    $this->assertNotNull($layout);
    $this->assertSame('t1 t2 @default: auto small @small: 2', $layout->normalized());
    $expected = '.g{grid-template-areas:none;'
      . 'grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--canvas-tiles-fit-small,12rem)),1fr));'
      . '--canvas-tiles-cols:initial}'
      . '.g>*{aspect-ratio:var(--canvas-tiles-ratio,auto)}'
      . '@container canvas-tiles (max-width: 40rem){.g{grid-template-areas:none;'
      . 'grid-template-columns:repeat(2,minmax(0,1fr));--canvas-tiles-cols:2}'
      . '.g>:nth-child(n){grid-area:auto;aspect-ratio:auto}}';
    $this->assertSame($expected, $layout->toCss('g', self::small()));
  }

  /**
   * Tests that a breakpoint named default is skipped.
   */
  public function testBreakpointNamedDefaultIsSkipped(): void {
    $breakpoints = [
      ['name' => 'default', 'mediaQuery' => '(max-width: 60rem)', 'columns' => 3],
      ['name' => 'small', 'mediaQuery' => '(max-width: 40rem)', 'columns' => NULL],
    ];
    $layout = Layout::parse('t1 t2');
    $this->assertNotNull($layout);
    $this->assertSame(self::BASE, $layout->toCss('g', $breakpoints));
  }

  /**
   * Tests which layouts swipe.
   */
  public function testSwipes(): void {
    $this->assertTrue(Layout::parse('t1 t2 @small: swipe')?->swipes());
    $this->assertTrue(Layout::parse('t1 t2 @small: 1 @medium: swipe')?->swipes());
    $this->assertFalse(Layout::parse('t1 t2 @small: 1')?->swipes());
    $this->assertFalse(Layout::parse('t1 t2')?->swipes());
    // An override that is dropped does not count.
    $this->assertFalse(Layout::parse('t1 t2 @default: swipe')?->swipes());
  }

}
