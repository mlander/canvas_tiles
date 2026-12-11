<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\Breakpoints;
use Drupal\canvas_tiles\Layout;
use Drupal\canvas_tiles\LayoutType;
use Drupal\canvas_tiles\Twig\TilesExtension;
use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\Core\Extension\ThemeHandlerInterface;
use Drupal\Core\Template\Attribute;
use Drupal\Core\Theme\ComponentPluginManager;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests what the canvas_tiles() Twig function hands to a template.
 */
#[CoversClass(TilesExtension::class)]
#[Group('canvas_tiles')]
final class TilesExtensionTest extends UnitTestCase {

  /**
   * The extension, on the built-in breakpoints.
   */
  private TilesExtension $extension;

  /**
   * The theme handler the breakpoints read from.
   */
  private ThemeHandlerInterface $themes;

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $container = new ContainerBuilder();
    $container->set('string_translation', $this->getStringTranslationStub());
    \Drupal::setContainer($container);
    $this->themes = $this->createMock(ThemeHandlerInterface::class);
    $this->extension = $this->extensionWith($this->createMock(ComponentPluginManager::class));
  }

  /**
   * Builds the extension around a component plugin manager.
   *
   * @param \Drupal\Core\Theme\ComponentPluginManager $components
   *   The component plugin manager.
   */
  private function extensionWith(ComponentPluginManager $components): TilesExtension {
    return new TilesExtension(new Breakpoints($this->themes, NULL), $components);
  }

  /**
   * Builds a layout prop schema with fixed widths.
   *
   * @param array<string, string> $widths
   *   The widths keyed by name.
   *
   * @return array<string, mixed>
   *   The schema of the prop.
   */
  private static function layoutProp(array $widths): array {
    $fixed = [];
    foreach ($widths as $name => $width) {
      $fixed[$name] = ['label' => ucfirst($name), 'width' => $width];
    }
    return [
      '$ref' => LayoutType::REF,
      LayoutType::SETTINGS => ['column_width' => ['fixed' => $fixed]],
    ];
  }

  /**
   * Builds a layout prop schema with least row heights.
   *
   * @param array<string, string> $heights
   *   The heights keyed by name.
   *
   * @return array<string, mixed>
   *   The schema of the prop.
   */
  private static function rowProp(array $heights): array {
    $least = [];
    foreach ($heights as $name => $height) {
      $least[$name] = ['label' => ucfirst($name), 'height' => $height];
    }
    return [
      '$ref' => LayoutType::REF,
      LayoutType::SETTINGS => ['row_height' => ['least' => $least]],
    ];
  }

  /**
   * Builds a component manager that knows one component.
   *
   * @param array<string, array<string, mixed>> $props
   *   The prop schemas keyed by prop name.
   * @param int|null $calls
   *   The number of calls to getDefinition() to expect, or NULL for any.
   */
  private function managerWith(array $props, ?int $calls = NULL): ComponentPluginManager {
    $components = $this->createMock(ComponentPluginManager::class);
    $components->expects($calls === NULL ? $this->any() : $this->exactly($calls))
      ->method('getDefinition')
      ->with('x:y', FALSE)
      ->willReturn(['props' => ['properties' => $props]]);
    return $components;
  }

  /**
   * Builds the context of a template that belongs to the component x:y.
   *
   * @param array<string, string> $values
   *   The values of the props keyed by prop name.
   *
   * @return array<string, mixed>
   *   The template variables.
   */
  private static function context(array $values): array {
    return ['attributes' => new Attribute(['data-component-id' => 'x:y'])] + $values;
  }

  /**
   * A value that is not a layout gets the class of the default layout.
   */
  public function testFallsBackToTheDefaultLayout(): void {
    $default = $this->extension->grid([], Layout::DEFAULT)['class'];
    $this->assertSame($default, $this->extension->grid([], NULL)['class']);
    $this->assertSame($default, $this->extension->grid([], 5)['class']);
    $this->assertSame($default, $this->extension->grid([], 't1 t2 |')['class']);
    $this->assertSame($default, $this->extension->grid([], '  t1 t2   |  t3 t4 ')['class']);
    $this->assertStringStartsWith('canvas-tiles--', $default);
  }

  /**
   * Different layouts get different classes.
   */
  public function testClassFollowsTheLayout(): void {
    $a = $this->extension->grid([], 't1 t2')['class'];
    $b = $this->extension->grid([], 't1 | t2')['class'];
    $c = $this->extension->grid([], 't1 t2 @small: 2')['class'];
    $this->assertCount(3, array_unique([$a, $b, $c]));
    $this->assertSame($a, $this->extension->grid([], 't1 t2')['class']);
  }

  /**
   * A layout with a row to swipe through is made reachable.
   */
  public function testSwipeAttributes(): void {
    $grid = $this->extension->grid([], 't1 t2 @small: swipe');
    $this->assertTrue($grid['swipes']);
    $html = (string) $grid['attributes'];
    $this->assertStringContainsString('tabindex="0"', $html);
    $this->assertStringContainsString('role="group"', $html);
    $this->assertStringContainsString('aria-label="', $html);
    $this->assertStringContainsString($grid['class'], $html);
  }

  /**
   * A layout without a swipe has only the class.
   */
  public function testNoSwipeAttributes(): void {
    $grid = $this->extension->grid([], 't1 t2 @small: 1');
    $this->assertFalse($grid['swipes']);
    $html = (string) $grid['attributes'];
    $this->assertStringNotContainsString('tabindex', $html);
    $this->assertStringNotContainsString('role=', $html);
    $this->assertStringNotContainsString('aria-label', $html);
    $this->assertStringContainsString($grid['class'], $html);
  }

  /**
   * The rules sit in a style element, the container class is fixed.
   */
  public function testStyleAndContainer(): void {
    $grid = $this->extension->grid([], 't1 t2');
    $style = (string) $grid['style'];
    $this->assertStringStartsWith('<style>', $style);
    $this->assertStringEndsWith('</style>', $style);
    $this->assertStringContainsString('.' . $grid['class'] . '{', $style);
    $this->assertSame('canvas-tiles-container', $grid['container']);
  }

  /**
   * The function is registered under its name.
   */
  public function testFunctionName(): void {
    $names = array_map(static fn ($function): string => $function->getName(), $this->extension->getFunctions());
    $this->assertSame(['canvas_tiles'], $names);
  }

  /**
   * The widths of the prop of the component are used for a fixed column.
   */
  public function testFixedColumnUsesTheWidthOfTheProp(): void {
    $extension = $this->extensionWith($this->managerWith(['layout' => self::layoutProp(['sidebar' => '20rem'])]));
    $layout = 't1 t2 / 6:sidebar 6';
    $style = (string) $extension->grid(self::context(['layout' => $layout]), $layout)['style'];
    $this->assertStringContainsString('min(100%,var(--canvas-tiles-column-sidebar,20rem)) minmax(0,6fr)', $style);
  }

  /**
   * Without attributes in the context a custom name is a share.
   */
  public function testFixedColumnWithoutAttributesIsShare(): void {
    $components = $this->createMock(ComponentPluginManager::class);
    $components->expects($this->never())->method('getDefinition');
    $extension = $this->extensionWith($components);
    $layout = 't1 t2 / 6:sidebar 6';
    $style = (string) $extension->grid(['layout' => $layout], $layout)['style'];
    $this->assertStringContainsString('grid-template-columns:minmax(0,6fr) minmax(0,6fr);', $style);
    $this->assertStringNotContainsString('--canvas-tiles-column-sidebar', $style);
  }

  /**
   * Without a definition the built-in widths apply.
   */
  public function testFixedColumnWithoutDefinitionUsesBuiltIns(): void {
    $components = $this->createMock(ComponentPluginManager::class);
    $components->method('getDefinition')->willReturn(FALSE);
    $extension = $this->extensionWith($components);
    $layout = 't1 t2 / 6:medium 6';
    $style = (string) $extension->grid(self::context(['layout' => $layout]), $layout)['style'];
    $this->assertStringContainsString('min(100%,var(--canvas-tiles-column-medium,18rem))', $style);
  }

  /**
   * A prop that holds another string is not the prop of the grid.
   */
  public function testFixedColumnNeedsPropHoldingLayout(): void {
    $extension = $this->extensionWith($this->managerWith(['layout' => self::layoutProp(['sidebar' => '20rem'])]));
    $layout = 't1 t2 / 6:sidebar 6';
    $style = (string) $extension->grid(self::context(['layout' => 't1 t2']), $layout)['style'];
    $this->assertStringNotContainsString('--canvas-tiles-column-sidebar', $style);
    $this->assertStringContainsString('min(100%,var(--canvas-tiles-column-medium', (string) $extension->grid(
      self::context(['layout' => 't1 t2']),
      't1 t2 / 6:medium 6',
    )['style']);
  }

  /**
   * The prop argument picks the prop when two hold the same string.
   */
  public function testPropArgumentPicksTheProp(): void {
    $extension = $this->extensionWith($this->managerWith([
      'first' => self::layoutProp(['sidebar' => '20rem']),
      'second' => self::layoutProp(['sidebar' => '30rem']),
    ]));
    $layout = 't1 t2 / 6:sidebar 6';
    $context = self::context(['first' => $layout, 'second' => $layout]);
    $this->assertStringContainsString('sidebar,20rem', (string) $extension->grid($context, $layout)['style']);
    $this->assertStringContainsString('sidebar,20rem', (string) $extension->grid($context, $layout, 'first')['style']);
    $this->assertStringContainsString('sidebar,30rem', (string) $extension->grid($context, $layout, 'second')['style']);
    // A prop that does not exist gives the widths every grid has.
    $style = (string) $extension->grid($context, $layout, 'missing')['style'];
    $this->assertStringNotContainsString('--canvas-tiles-column-sidebar', $style);
  }

  /**
   * The widths are part of what the class is made from.
   */
  public function testClassFollowsTheFixedWidths(): void {
    $layout = 't1 t2 / 6:sidebar 6';
    $narrow = $this->extensionWith($this->managerWith(['layout' => self::layoutProp(['sidebar' => '20rem'])]));
    $wide = $this->extensionWith($this->managerWith(['layout' => self::layoutProp(['sidebar' => '30rem'])]));
    $context = self::context(['layout' => $layout]);
    $a = $narrow->grid($context, $layout)['class'];
    $b = $wide->grid($context, $layout)['class'];
    $this->assertNotSame($a, $b);
    $this->assertSame($a, $narrow->grid($context, $layout)['class']);
  }

  /**
   * A layout without a fixed column does not look up the component.
   */
  public function testNoLookupWithoutFixedColumns(): void {
    $components = $this->createMock(ComponentPluginManager::class);
    $components->expects($this->never())->method('getDefinition');
    $extension = $this->extensionWith($components);
    $context = self::context(['layout' => 't1 t2 / 6:fit 6']);
    $extension->grid($context, 't1 t2');
    $extension->grid($context, 't1 t2 / 6:fit 6');
    $extension->grid($context, 't1 t2 @small: 1');
    $extension->grid($context, NULL);
  }

  /**
   * The function receives the template context.
   */
  public function testFunctionNeedsContext(): void {
    $functions = $this->extension->getFunctions();
    $this->assertTrue($functions[0]->needsContext());
  }

  /**
   * The heights of the prop of the component are used for a named row.
   */
  public function testNamedRowUsesTheHeightOfTheProp(): void {
    $extension = $this->extensionWith($this->managerWith(['layout' => self::rowProp(['banner' => '70vh'])]));
    $layout = 't1 t2 | t3 t4 / banner .';
    $style = (string) $extension->grid(self::context(['layout' => $layout]), $layout)['style'];
    $this->assertStringContainsString(
      'grid-template-rows:minmax(var(--canvas-tiles-row-banner,70vh),auto) var(--canvas-tiles-row,minmax(4rem,auto));',
      $style,
    );
    // A built-in name the prop does not list is a plain row.
    $built_in = 't1 t2 | t3 t4 / large .';
    $style = (string) $extension->grid(self::context(['layout' => $built_in]), $built_in)['style'];
    $this->assertStringNotContainsString('--canvas-tiles-row-large', $style);
  }

  /**
   * A named row in an arrangement of a breakpoint looks up the prop as well.
   */
  public function testNamedRowInOverrideUsesTheHeightOfTheProp(): void {
    $extension = $this->extensionWith($this->managerWith(['layout' => self::rowProp(['banner' => '70vh'])], 1));
    $layout = 't1 t2 @small: t2 t1 / banner';
    $style = (string) $extension->grid(self::context(['layout' => $layout]), $layout)['style'];
    $this->assertStringContainsString('var(--canvas-tiles-row-banner,70vh)', $style);
  }

  /**
   * Without a definition the built-in heights apply.
   */
  public function testNamedRowWithoutDefinitionUsesBuiltIns(): void {
    $components = $this->createMock(ComponentPluginManager::class);
    $components->method('getDefinition')->willReturn(FALSE);
    $extension = $this->extensionWith($components);
    $layout = 't1 t2 | t3 t4 / medium .';
    $style = (string) $extension->grid(self::context(['layout' => $layout]), $layout)['style'];
    $this->assertStringContainsString('var(--canvas-tiles-row-medium,16rem)', $style);
  }

  /**
   * A prop with row heights leaves the fixed widths the built-in ones.
   */
  public function testRowPropKeepsBuiltInWidths(): void {
    $extension = $this->extensionWith($this->managerWith(['layout' => self::rowProp(['banner' => '70vh'])]));
    $layout = 't1 t2 | t3 t4 / 6:medium 6 / banner .';
    $style = (string) $extension->grid(self::context(['layout' => $layout]), $layout)['style'];
    $this->assertStringContainsString('min(100%,var(--canvas-tiles-column-medium,18rem))', $style);
    $this->assertStringContainsString('var(--canvas-tiles-row-banner,70vh)', $style);
  }

  /**
   * Rows of equal height need nothing from the component.
   */
  public function testEqualRowsDoNotLookUpTheComponent(): void {
    $components = $this->createMock(ComponentPluginManager::class);
    $components->expects($this->never())->method('getDefinition');
    $extension = $this->extensionWith($components);
    $layout = 't1 t2 | t3 t4 / equal equal';
    $grid = $extension->grid(self::context(['layout' => $layout]), $layout);
    $this->assertStringContainsString('grid-template-rows:minmax(4rem,1fr) minmax(4rem,1fr);', (string) $grid['style']);
    $mixed = 't1 t2 | t3 t4 / equal .';
    $extension->grid(self::context(['layout' => $mixed]), $mixed);
    $extension->grid(self::context(['layout' => 't1 t2']), 't1 t2 @small: t2 t1 / equal');
  }

  /**
   * The heights are part of what the class is made from.
   */
  public function testClassFollowsTheRowHeights(): void {
    $layout = 't1 t2 | t3 t4 / banner .';
    $low = $this->extensionWith($this->managerWith(['layout' => self::rowProp(['banner' => '50vh'])]));
    $high = $this->extensionWith($this->managerWith(['layout' => self::rowProp(['banner' => '70vh'])]));
    $context = self::context(['layout' => $layout]);
    $a = $low->grid($context, $layout)['class'];
    $b = $high->grid($context, $layout)['class'];
    $this->assertNotSame($a, $b);
    $this->assertSame($a, $low->grid($context, $layout)['class']);
  }

}
