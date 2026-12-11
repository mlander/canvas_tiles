<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles;

use Drupal\Component\Uuid\UuidInterface;
use Drupal\Core\Config\ConfigFactoryInterface;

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

  public function __construct(
    private readonly ConfigFactoryInterface $configFactory,
    private readonly UuidInterface $uuid,
  ) {}

  /**
   * Gets the saved presets.
   *
   * @return list<array{id: string, label: string, layout: string}>
   *   The presets, oldest first.
   */
  public function all(): array {
    $presets = [];
    foreach ((array) $this->configFactory->get(self::CONFIG)->get('presets') as $preset) {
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
   * @return string|null
   *   Why the preset was not saved, or NULL when it was.
   */
  public function add(string $label, string $layout): ?string {
    $label = \trim((string) \preg_replace('/\s+/', ' ', $label));
    if ($label === '' || \mb_strlen($label) > self::NAME_LENGTH) {
      return 'A preset needs a name of at most ' . self::NAME_LENGTH . ' characters.';
    }
    $parsed = Layout::parse($layout);
    if ($parsed === NULL) {
      return 'This is not a layout.';
    }
    $presets = $this->all();
    if (\count($presets) >= self::LIMIT) {
      return 'There are ' . self::LIMIT . ' presets already. Delete one first.';
    }
    $presets[] = [
      'id' => $this->uuid->generate(),
      'label' => $label,
      'layout' => $parsed->normalized(),
    ];
    $this->save($presets);
    return NULL;
  }

  /**
   * Deletes a preset.
   *
   * @param string $id
   *   The ID of the preset.
   */
  public function remove(string $id): void {
    $presets = $this->all();
    $kept = \array_values(\array_filter($presets, static fn (array $preset): bool => $preset['id'] !== $id));
    if (\count($kept) !== \count($presets)) {
      $this->save($kept);
    }
  }

  /**
   * Stores the list of presets.
   *
   * @param list<array{id: string, label: string, layout: string}> $presets
   *   The presets.
   */
  private function save(array $presets): void {
    $this->configFactory->getEditable(self::CONFIG)->set('presets', $presets)->save();
  }

}
