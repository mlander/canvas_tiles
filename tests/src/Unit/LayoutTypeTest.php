<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\Layout;
use Drupal\canvas_tiles\LayoutType;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests how a Tiles layout prop is recognized.
 */
#[CoversClass(LayoutType::class)]
#[Group('canvas_tiles')]
final class LayoutTypeTest extends UnitTestCase {

  /**
   * A prop that refers to the type is a layout, however the address is kept.
   */
  public function testMatchesTheReference(): void {
    $this->assertTrue(LayoutType::matches(['type' => 'string', '$ref' => LayoutType::REF]));
    $this->assertTrue(LayoutType::matches(['type' => 'string', '$id' => LayoutType::REF]));
    $this->assertTrue(LayoutType::matches(['type' => 'string', 'id' => LayoutType::REF]));
  }

  /**
   * A prop with settings loses the reference and is known by its pattern.
   */
  public function testMatchesThePattern(): void {
    $shape = [
      'type' => 'string',
      'pattern' => LayoutType::pattern(),
      LayoutType::SETTINGS => ['slot' => 'tiles'],
    ];
    $this->assertTrue(LayoutType::matches($shape));
  }

  /**
   * Other props are not layouts.
   */
  public function testDoesNotMatchOtherProps(): void {
    $this->assertFalse(LayoutType::matches(['type' => 'string']));
    $this->assertFalse(LayoutType::matches(['type' => 'string', 'pattern' => '^[a-z]+$']));
    $settings = ['slot' => 'tiles'];
    $this->assertFalse(LayoutType::matches(['type' => 'string', LayoutType::SETTINGS => $settings]));
    $this->assertFalse(LayoutType::matches(['type' => 'integer', 'pattern' => LayoutType::pattern()]));
    $other = 'json-schema-definitions://canvas.module/image';
    $this->assertFalse(LayoutType::matches(['type' => 'string', '$ref' => $other]));
  }

  /**
   * The pattern comes from schema.json and accepts the default layout.
   */
  public function testPattern(): void {
    $pattern = LayoutType::pattern();
    $this->assertNotSame('', $pattern);
    $this->assertSame(1, \preg_match('{' . $pattern . '}', Layout::DEFAULT));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t1 t2 | t3 t4 t2 / 6 3 3 @medium: 2 @small: inherit'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 @small: 1 reversed @medium: 2'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 @small: reversed'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 @default: auto small @small: swipe'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 @small: auto huge'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 |'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 t3 / 3:medium 6 3:fit @small: t2 t1 / 6:large 6'));
    // Any name of a fixed width is part of the format.
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 / 6:wide 6'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 @small: t2 t1 / 6 6:sidebar_2'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 / 6:' . \str_repeat('a', 32) . ' 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / 6:Wide 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / 6:9x 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / 6: 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / 6:fit:fit 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / 6:' . \str_repeat('a', 33) . ' 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 @small: t2 t1 / 6 6:Wide'));
    // Row heights come after the widths, which may be left out.
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 | t3 t4 / large .'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 | t3 t4 / 6 3 / equal equal'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 | t3 t4 / 6:fit 3 / tall_2 .'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 @small: t2 t1 / large @medium: 2'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 @small: t2 t1 / 4 8 / equal'));
    $this->assertSame(1, \preg_match('{' . $pattern . '}', 't1 t2 / ' . \str_repeat('a', 32)));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / large / 6 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / 6 6 / 6 6'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / large / small'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / Large'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / 9x'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 / ' . \str_repeat('a', 33)));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 /'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 @small: t2 t1 / Large'));
    $this->assertSame(0, \preg_match('{' . $pattern . '}', 't1 t2 @small: t2 t1 / large / 4 8'));
  }

  /**
   * Settings are read from the prop; anything but a mapping counts as none.
   */
  public function testSettings(): void {
    $settings = ['slot' => 'tiles', 'columns' => ['max' => 4]];
    $this->assertSame($settings, LayoutType::settings([LayoutType::SETTINGS => $settings]));
    $this->assertSame([], LayoutType::settings(['type' => 'string']));
    $this->assertSame([], LayoutType::settings([LayoutType::SETTINGS => 'tiles']));
  }

}
