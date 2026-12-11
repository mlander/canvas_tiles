<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles;

use Drupal\Component\Uuid\UuidInterface;
use Drupal\Core\Config\ConfigFactoryInterface;
use Drupal\Core\Lock\LockBackendInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;

/**
 * Layouts saved from the grid editor, for everyone to start a grid from.
 *
 * They are stored as configuration, so they deploy with the site.
 */
final class Presets {

  /**
   * The configuration object that holds the presets.
   */
  public const CONFIG = 'canvas_tiles.presets';

  /**
   * How many presets a site can hold.
   */
  public const LIMIT = 50;

  /**
   * How long the name of a preset can be.
   */
  public const NAME_LENGTH = 60;

  /**
   * The name of the lock held while the list of presets is changed.
   */
  private const LOCK = 'canvas_tiles.presets';

  public function __construct(
    private readonly ConfigFactoryInterface $configFactory,
    private readonly UuidInterface $uuid,
    private readonly LockBackendInterface $lock,
  ) {}

  /**
   * Gets the saved presets.
   *
   * @return list<array{id: string, label: string, layout: string}>
   *   The presets, oldest first, with overrides of the configuration applied.
   */
  public function all(): array {
    return self::read($this->configFactory->get(self::CONFIG)->get('presets'));
  }

  /**
   * Reads a stored list of presets, leaving out what is not a preset.
   *
   * @param mixed $stored
   *   The value of the configuration.
   *
   * @return list<array{id: string, label: string, layout: string}>
   *   The presets.
   */
  private static function read(mixed $stored): array {
    $presets = [];
    foreach ((array) $stored as $preset) {
      if (\is_array($preset) && isset($preset['id'], $preset['label'], $preset['layout'])) {
        $presets[] = [
          'id' => (string) $preset['id'],
          'label' => (string) $preset['label'],
          'layout' => (string) $preset['layout'],
        ];
      }
    }
    return $presets;
  }

  /**
   * Saves a layout as a preset.
   *
   * @param string $label
   *   The name editors see.
   * @param string $layout
   *   The layout string.
   *
   * @return \Drupal\Core\StringTranslation\TranslatableMarkup|null
   *   Why the preset was not saved, or NULL when it was.
   */
  public function add(string $label, string $layout): ?TranslatableMarkup {
    $label = \trim((string) \preg_replace('/\s+/', ' ', $label));
    if ($label === '' || \mb_strlen($label) > self::NAME_LENGTH) {
      return new TranslatableMarkup('A preset needs a name of at most @max characters.', ['@max' => self::NAME_LENGTH]);
    }
    // A layout longer than Layout::MAX_LENGTH is not read, so a preset cannot
    // be made to hold megabytes that every editor page would then load.
    $parsed = Layout::parse($layout);
    if ($parsed === NULL) {
      return new TranslatableMarkup('This is not a layout.');
    }
    return $this->change(function (array $presets) use ($label, $parsed): array|TranslatableMarkup {
      if (\count($presets) >= self::LIMIT) {
        return new TranslatableMarkup('There are @max presets already. Delete one first.', ['@max' => self::LIMIT]);
      }
      $presets[] = [
        'id' => $this->uuid->generate(),
        'label' => $label,
        'layout' => $parsed->normalized(),
      ];
      return $presets;
    });
  }

  /**
   * Deletes a preset.
   *
   * @param string $id
   *   The ID of the preset.
   *
   * @return \Drupal\Core\StringTranslation\TranslatableMarkup|null
   *   Why the preset was not deleted, or NULL when it is gone.
   */
  public function remove(string $id): ?TranslatableMarkup {
    return $this->change(static fn (array $presets): array => \array_values(
      \array_filter($presets, static fn (array $preset): bool => $preset['id'] !== $id),
    ));
  }

  /**
   * Changes the stored list of presets, one request at a time.
   *
   * The list is read from the stored configuration, without overrides: what
   * settings.php or a translation lays over it must not be saved into it.
   *
   * @param callable(list<array{id: string, label: string, layout: string}>): (array|\Drupal\Core\StringTranslation\TranslatableMarkup) $change
   *   Gets the stored presets and returns the new list, or why there is none.
   *
   * @return \Drupal\Core\StringTranslation\TranslatableMarkup|null
   *   Why nothing was saved, or NULL when the change is in.
   */
  private function change(callable $change): ?TranslatableMarkup {
    if (!$this->lock->acquire(self::LOCK)) {
      return new TranslatableMarkup('Someone else is saving a preset right now. Try again.');
    }
    try {
      $config = $this->configFactory->getEditable(self::CONFIG);
      $presets = self::read($config->get('presets'));
      $result = $change($presets);
      if ($result instanceof TranslatableMarkup) {
        return $result;
      }
      if ($result !== $presets) {
        $config->set('presets', $result)->save();
      }
      return NULL;
    }
    finally {
      $this->lock->release(self::LOCK);
    }
  }

}
