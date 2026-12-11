<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\Layout;
use Drupal\canvas_tiles\Presets;
use Drupal\Component\Uuid\Php;
use Drupal\Core\Config\Config;
use Drupal\Core\Config\ConfigFactoryInterface;
use Drupal\Core\Lock\LockBackendInterface;
use Drupal\Core\Lock\NullLockBackend;
use Drupal\Core\StringTranslation\TranslatableMarkup;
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
    return new Presets($factory, new Php(), new NullLockBackend());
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

  /**
   * Builds a configuration mock that holds a list and counts its saves.
   *
   * @param list<array<string, string>> $stored
   *   What the configuration holds.
   * @param list<list<array<string, string>>> $saves
   *   Receives each list that is saved.
   */
  private function config(array $stored, array &$saves): Config {
    $config = $this->createMock(Config::class);
    $config->method('get')->willReturn($stored);
    $config->method('set')->willReturnCallback(function (string $key, array $value) use ($config, &$saves) {
      $saves[] = $value;
      return $config;
    });
    $config->method('save')->willReturnSelf();
    return $config;
  }

  /**
   * Builds the presets on separate configuration for reading and editing.
   */
  private function presetsOn(Config $read, Config $editable, LockBackendInterface $lock): Presets {
    $factory = $this->createMock(ConfigFactoryInterface::class);
    $factory->method('get')->willReturn($read);
    $factory->method('getEditable')->willReturn($editable);
    return new Presets($factory, new Php(), $lock);
  }

  /**
   * What is not a preset is skipped when the list is read.
   */
  public function testAllSkipsMalformedEntries(): void {
    $this->stored = [
      ['id' => 'a', 'label' => 'A', 'layout' => 't1 t2'],
      'junk',
      ['id' => 'b', 'label' => 'No layout'],
      ['label' => 'No id', 'layout' => 't1'],
      ['id' => 'c', 'label' => NULL, 'layout' => 't1'],
      ['id' => 'd', 'label' => 'D', 'layout' => 't1 | t2'],
    ];
    $this->assertSame(
      [
        ['id' => 'a', 'label' => 'A', 'layout' => 't1 t2'],
        ['id' => 'd', 'label' => 'D', 'layout' => 't1 | t2'],
      ],
      $this->presets()->all(),
    );
  }

  /**
   * A name of the longest length is saved, one character more is not.
   */
  public function testNameLength(): void {
    $presets = $this->presets();
    $this->assertNull($presets->add(str_repeat('a', Presets::NAME_LENGTH), 't1 t2'));
    // Length counts characters, not bytes.
    $multibyte = str_repeat('é', Presets::NAME_LENGTH);
    $this->assertGreaterThan(Presets::NAME_LENGTH, strlen($multibyte));
    $this->assertNull($presets->add($multibyte, 't1 t2'));
    $this->assertInstanceOf(TranslatableMarkup::class, $presets->add($multibyte . 'é', 't1 t2'));
    $this->assertCount(2, $presets->all());
  }

  /**
   * A layout over the length limit is refused.
   */
  public function testLongLayoutIsRefused(): void {
    $presets = $this->presets();
    $long = 't1 t2' . str_repeat(' ', Layout::MAX_LENGTH);
    $this->assertInstanceOf(TranslatableMarkup::class, $presets->add('Long', $long));
    $this->assertSame([], $presets->all());
  }

  /**
   * The list that is changed comes from the editable configuration.
   *
   * What the read-only configuration shows may carry overrides of settings.php
   * that must not be saved.
   */
  public function testAddStartsFromTheEditableList(): void {
    $read_saves = [];
    $edit_saves = [];
    $read = $this->config([['id' => 'r', 'label' => 'Overridden', 'layout' => 't1']], $read_saves);
    $editable = $this->config([['id' => 'e', 'label' => 'Stored', 'layout' => 't1 t2']], $edit_saves);
    $presets = $this->presetsOn($read, $editable, new NullLockBackend());
    $this->assertNull($presets->add('New', 't1 | t2'));
    $this->assertSame([], $read_saves);
    $this->assertCount(1, $edit_saves);
    $this->assertSame(['e', 'New'], [$edit_saves[0][0]['id'], $edit_saves[0][1]['label']]);
    $this->assertCount(2, $edit_saves[0]);
  }

  /**
   * Without the lock nothing is saved, and the caller gets a message.
   */
  public function testNoLockSavesNothing(): void {
    $saves = [];
    $editable = $this->config([['id' => 'e', 'label' => 'Stored', 'layout' => 't1 t2']], $saves);
    $lock = $this->createMock(LockBackendInterface::class);
    $lock->expects($this->exactly(2))->method('acquire')->willReturn(FALSE);
    $lock->expects($this->never())->method('release');
    $presets = $this->presetsOn($editable, $editable, $lock);
    $this->assertInstanceOf(TranslatableMarkup::class, $presets->add('New', 't1 t2'));
    $this->assertInstanceOf(TranslatableMarkup::class, $presets->remove('e'));
    $this->assertSame([], $saves);
  }

  /**
   * The lock is released after a change.
   */
  public function testLockIsReleased(): void {
    $saves = [];
    $editable = $this->config([], $saves);
    $lock = $this->createMock(LockBackendInterface::class);
    $lock->method('acquire')->willReturn(TRUE);
    $lock->expects($this->once())->method('release');
    $presets = $this->presetsOn($editable, $editable, $lock);
    $this->assertNull($presets->add('New', 't1 t2'));
    $this->assertCount(1, $saves);
  }

  /**
   * Deleting an ID that is not there saves nothing.
   */
  public function testRemoveUnknownDoesNotSave(): void {
    $saves = [];
    $editable = $this->config([['id' => 'e', 'label' => 'Stored', 'layout' => 't1 t2']], $saves);
    $presets = $this->presetsOn($editable, $editable, new NullLockBackend());
    $this->assertNull($presets->remove('unknown'));
    $this->assertSame([], $saves);
    $this->assertNull($presets->remove('e'));
    $this->assertSame([[]], $saves);
  }

}
