<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\breakpoint\Breakpoint;
use Drupal\breakpoint\BreakpointManagerInterface;
use Drupal\canvas_tiles\Breakpoints;
use Drupal\Core\Extension\ThemeHandlerInterface;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests how the breakpoints of the theme are read.
 */
#[CoversClass(Breakpoints::class)]
#[Group('canvas_tiles')]
final class BreakpointsTest extends UnitTestCase {

  /**
   * Builds a breakpoint plugin.
   *
   * @param string $label
   *   The label.
   * @param string $query
   *   The media query.
   * @param mixed $columns
   *   What the plugin definition holds under canvas_tiles.columns.
   */
  private function breakpoint(string $label, string $query, mixed $columns = NULL): Breakpoint {
    $breakpoint = $this->createMock(Breakpoint::class);
    $breakpoint->method('getLabel')->willReturn($label);
    $breakpoint->method('getMediaQuery')->willReturn($query);
    $definition = $columns === NULL ? [] : ['canvas_tiles' => ['columns' => $columns]];
    $breakpoint->method('getPluginDefinition')->willReturn($definition);
    return $breakpoint;
  }

  /**
   * Builds the service on groups per theme.
   *
   * @param array<string, array<string, \Drupal\breakpoint\Breakpoint>> $groups
   *   The breakpoints per group name.
   * @param string|null $default
   *   The default theme.
   * @param array<string, string[]> $bases
   *   The base themes per theme, root first.
   */
  private function service(array $groups, ?string $default = 'theme', array $bases = []): Breakpoints {
    $themes = $this->createMock(ThemeHandlerInterface::class);
    $themes->method('getDefault')->willReturn($default);
    $info = [];
    foreach ($bases as $theme => $list) {
      $info[$theme] = (object) ['base_themes' => array_combine($list, $list)];
    }
    $themes->method('listInfo')->willReturn($info);
    $manager = $this->createMock(BreakpointManagerInterface::class);
    $manager->method('getBreakpointsByGroup')->willReturnCallback(static fn (string $group): array => $groups[$group] ?? []);
    return new Breakpoints($themes, $manager);
  }

  /**
   * Without a manager the built-in breakpoint is used.
   */
  public function testBuiltInList(): void {
    $expected = [
      [
        'name' => 'small',
        'label' => 'Narrow',
        'mediaQuery' => '(max-width: 40rem)',
        'columns' => 1,
        'measure' => 'grid',
      ],
    ];
    $themes = $this->createMock(ThemeHandlerInterface::class);
    $this->assertSame($expected, (new Breakpoints($themes, NULL))->all());
    // So is it when no theme has a group.
    $this->assertSame($expected, $this->service([])->all());
    $this->assertSame($expected, $this->service([], NULL)->all());
  }

  /**
   * Names are the last part of the ID, lowercased and made safe.
   */
  public function testNames(): void {
    $service = $this->service([
      'theme.canvas_tiles' => [
        'theme.canvas_tiles.small' => $this->breakpoint('Small', '(max-width: 40rem)'),
        'theme.canvas_tiles.Wide-Screen' => $this->breakpoint('Wide', '(min-width: 80rem)'),
        'plain' => $this->breakpoint('Plain', '(min-width: 50rem)'),
      ],
    ]);
    $all = $service->all();
    $this->assertSame(['small', 'wide_screen', 'plain'], array_column($all, 'name'));
    $this->assertSame(['Small', 'Wide', 'Plain'], array_column($all, 'label'));
    $this->assertSame('(min-width: 80rem)', $all[1]['mediaQuery']);
  }

  /**
   * Only a whole number of columns from 1 to 12 is kept.
   */
  public function testColumns(): void {
    $query = '(max-width: 40rem)';
    $service = $this->service([
      'theme.canvas_tiles' => [
        'a.zero' => $this->breakpoint('Zero', $query, 0),
        'a.one' => $this->breakpoint('One', $query, 1),
        'a.twelve' => $this->breakpoint('Twelve', $query, 12),
        'a.thirteen' => $this->breakpoint('Thirteen', $query, 13),
        'a.string' => $this->breakpoint('String', $query, '2'),
        'a.none' => $this->breakpoint('None', $query),
      ],
    ]);
    $this->assertSame([NULL, 1, 12, NULL, NULL, NULL], array_column($service->all(), 'columns'));
  }

  /**
   * A query on the width is measured on the grid, any other on the window.
   */
  public function testMeasure(): void {
    $service = $this->service([
      'theme.canvas_tiles' => [
        'a.print' => $this->breakpoint('Print', 'print'),
        'a.narrow' => $this->breakpoint('Narrow', '(max-width: 40rem)'),
        'a.dark' => $this->breakpoint('Dark', '(prefers-color-scheme: dark)'),
      ],
    ]);
    $this->assertSame(['window', 'grid', 'window'], array_column($service->all(), 'measure'));
  }

  /**
   * An empty group of the default theme falls through to a base theme.
   */
  public function testBaseThemeFallback(): void {
    $groups = [
      'root.canvas_tiles' => ['root.small' => $this->breakpoint('Root', '(max-width: 30rem)')],
      'mid.canvas_tiles' => ['mid.small' => $this->breakpoint('Mid', '(max-width: 35rem)')],
    ];
    $bases = ['child' => ['root', 'mid']];
    // The nearest base theme wins over a more distant one.
    $this->assertSame(['Mid'], array_column($this->service($groups, 'child', $bases)->all(), 'label'));
    unset($groups['mid.canvas_tiles']);
    $this->assertSame(['Root'], array_column($this->service($groups, 'child', $bases)->all(), 'label'));
    // The default theme comes first.
    $groups['child.canvas_tiles'] = ['child.small' => $this->breakpoint('Child', '(max-width: 20rem)')];
    $this->assertSame(['Child'], array_column($this->service($groups, 'child', $bases)->all(), 'label'));
  }

}
