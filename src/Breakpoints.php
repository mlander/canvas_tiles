<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles;

use Drupal\breakpoint\BreakpointManagerInterface;
use Drupal\Core\Extension\ThemeHandlerInterface;

/**
 * Finds the breakpoints a Tiles layout can override.
 *
 * Themes declare them in a breakpoint group named "<theme>.canvas_tiles". The
 * default theme is checked first, then its base themes, nearest first.
 */
final class Breakpoints {

  /**
   * Constructs the service.
   *
   * @param \Drupal\Core\Extension\ThemeHandlerInterface $themeHandler
   *   The theme handler.
   * @param \Drupal\breakpoint\BreakpointManagerInterface|null $breakpointManager
   *   The breakpoint manager, or NULL when the breakpoint module is missing.
   */
  public function __construct(
    private readonly ThemeHandlerInterface $themeHandler,
    private readonly ?BreakpointManagerInterface $breakpointManager,
  ) {}

  /**
   * Returns the breakpoints in order.
   *
   * @return list<array{name: string, label: string, mediaQuery: string, columns: int|null, measure: string}>
   *   The breakpoints. The columns value is the number of columns tiles use
   *   at that breakpoint unless a layout says otherwise. The measure value is
   *   "grid" when the query is a condition on the width of the grid, and
   *   "window" when it stays a media query.
   */
  public function all(): array {
    if ($this->breakpointManager !== NULL) {
      foreach ($this->themeNames() as $theme) {
        $group = $this->breakpointManager->getBreakpointsByGroup($theme . '.canvas_tiles');
        if ($group === []) {
          continue;
        }
        $list = [];
        foreach ($group as $id => $breakpoint) {
          $segments = explode('.', (string) $id);
          $name = (string) preg_replace('/[^a-z0-9_]/', '_', strtolower((string) end($segments)));
          // A name in a layout starts with a letter.
          if (!preg_match('/^[a-z]/', $name)) {
            $name = 'at_' . $name;
          }
          $definition = $breakpoint->getPluginDefinition();
          $columns = is_array($definition) ? ($definition['canvas_tiles']['columns'] ?? NULL) : NULL;
          $list[] = [
            'name' => (string) $name,
            'label' => (string) $breakpoint->getLabel(),
            'mediaQuery' => (string) $breakpoint->getMediaQuery(),
            'columns' => is_int($columns) && $columns >= 1 && $columns <= Layout::MAX_COLUMNS ? $columns : NULL,
            'measure' => Layout::widthCondition((string) $breakpoint->getMediaQuery()) === NULL ? 'window' : 'grid',
          ];
        }
        return $list;
      }
    }
    return [
      [
        'name' => 'small',
        'label' => 'Narrow',
        'mediaQuery' => '(max-width: 40rem)',
        'columns' => 1,
        'measure' => 'grid',
      ],
    ];
  }

  /**
   * Lists the default theme followed by its base themes, nearest first.
   *
   * @return list<string>
   *   The theme machine names.
   */
  private function themeNames(): array {
    $default = $this->themeHandler->getDefault();
    if ($default === NULL || $default === '') {
      return [];
    }
    $names = [$default];
    $themes = $this->themeHandler->listInfo();
    if (isset($themes[$default])) {
      // The extension lists base themes with the root theme first.
      $base_themes = $themes[$default]->base_themes ?? [];
      foreach (array_reverse(array_keys($base_themes)) as $base) {
        $names[] = (string) $base;
      }
    }
    return $names;
  }

}
