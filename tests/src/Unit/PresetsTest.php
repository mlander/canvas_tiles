<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\Presets;
use Drupal\Component\Uuid\Php;
use Drupal\Core\Config\Config;
use Drupal\Core\Config\ConfigFactoryInterface;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests saving and deleting layout presets.
 */
#[CoversClass(Presets::class)]
#[Group('canvas_tiles')]
final class PresetsTest extends UnitTestCase {

  /**
   * What the configuration holds.
   *
   * @var list<array<string, string>>
   */
  private array $stored = [];

  /**
   * Builds the presets on configuration kept in memory.
   */
  private function presets(): Presets {
    $config = $this->createMock(Config::class);
    $config->method('get')->willReturnCallback(fn () => $this->stored);
    $config->method('set')->willReturnCallback(function (string $key, array $value) use ($config) {
      $this->stored = $value;
      return $config;
    });
    $config->method('save')->willReturnSelf();
    $factory = $this->createMock(ConfigFactoryInterface::class);
    $factory->method('get')->willReturn($config);
    $factory->method('getEditable')->willReturn($config);
    return new Presets($factory, new Php());
  }

  /**
   * A valid layout is saved in canonical spacing under a tidy name.
   */
  public function testAdd(): void {
    $presets = $this->presets();
    $this->assertNull($presets->add("  Hero   and two ", 't1 t1 t2  |  t3 t4 t2 / 6 3 3 @small: 1'));
    $all = $presets->all();
    $this->assertCount(1, $all);
    $this->assertSame('Hero and two', $all[0]['label']);
    $this->assertSame('t1 t1 t2 | t3 t4 t2 / 6 3 3 @small: 1', $all[0]['layout']);
    $this->assertNotSame('', $all[0]['id']);
  }

  /**
   * A preset needs a name, a layout and room.
   */
  public function testAddRefuses(): void {
    $presets = $this->presets();
    $this->assertNotNull($presets->add(' ', 't1 t2'));
    $this->assertNotNull($presets->add(\str_repeat('a', Presets::NAME_LENGTH + 1), 't1 t2'));
    $this->assertNotNull($presets->add('Broken', 't1 t2 |'));
    $this->assertSame([], $presets->all());
    for ($i = 0; $i < Presets::LIMIT; $i++) {
      $this->assertNull($presets->add('Preset ' . $i, 't1 t2'));
    }
    $this->assertNotNull($presets->add('One too many', 't1 t2'));
    $this->assertCount(Presets::LIMIT, $presets->all());
  }

  /**
   * Deleting takes one preset away and leaves the others.
   */
  public function testRemove(): void {
    $presets = $this->presets();
    $presets->add('First', 't1 t2');
    $presets->add('Second', 't1 | t2');
    $first = $presets->all()[0]['id'];
    $presets->remove($first);
    $presets->remove('unknown');
    $this->assertSame(['Second'], \array_column($presets->all(), 'label'));
  }

}
