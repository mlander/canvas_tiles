<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\Breakpoints;
use Drupal\canvas_tiles\Layout;
use Drupal\canvas_tiles\Twig\TilesExtension;
use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\Core\Extension\ThemeHandlerInterface;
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
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $container = new ContainerBuilder();
    $container->set('string_translation', $this->getStringTranslationStub());
    \Drupal::setContainer($container);
    $themes = $this->createMock(ThemeHandlerInterface::class);
    $this->extension = new TilesExtension(new Breakpoints($themes, NULL));
  }

  /**
   * A value that is not a layout gets the class of the default layout.
   */
  public function testFallsBackToTheDefaultLayout(): void {
    $default = $this->extension->grid(Layout::DEFAULT)['class'];
    $this->assertSame($default, $this->extension->grid(NULL)['class']);
    $this->assertSame($default, $this->extension->grid(5)['class']);
    $this->assertSame($default, $this->extension->grid('t1 t2 |')['class']);
    $this->assertSame($default, $this->extension->grid('  t1 t2   |  t3 t4 ')['class']);
    $this->assertStringStartsWith('canvas-tiles--', $default);
  }

  /**
   * Different layouts get different classes.
   */
  public function testClassFollowsTheLayout(): void {
    $a = $this->extension->grid('t1 t2')['class'];
    $b = $this->extension->grid('t1 | t2')['class'];
    $c = $this->extension->grid('t1 t2 @small: 2')['class'];
    $this->assertCount(3, array_unique([$a, $b, $c]));
    $this->assertSame($a, $this->extension->grid('t1 t2')['class']);
  }

  /**
   * A layout with a row to swipe through is made reachable.
   */
  public function testSwipeAttributes(): void {
    $grid = $this->extension->grid('t1 t2 @small: swipe');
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
    $grid = $this->extension->grid('t1 t2 @small: 1');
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
    $grid = $this->extension->grid('t1 t2');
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

}
