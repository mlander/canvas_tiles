<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Twig;

use Drupal\canvas_tiles\Breakpoints;
use Drupal\canvas_tiles\Layout;
use Drupal\Core\Render\Markup;
use Twig\Extension\AbstractExtension;
use Twig\TwigFunction;

/**
 * Provides the canvas_tiles() Twig function used by the Tiles component.
 */
final class TilesExtension extends AbstractExtension {

  /**
   * Constructs the extension.
   *
   * @param \Drupal\canvas_tiles\Breakpoints $breakpoints
   *   The breakpoints service.
   */
  public function __construct(
    private readonly Breakpoints $breakpoints,
  ) {}

  /**
   * {@inheritdoc}
   */
  public function getFunctions(): array {
    return [
      new TwigFunction('canvas_tiles', $this->grid(...)),
    ];
  }

  /**
   * Builds the class name and style element for a layout string.
   *
   * @param mixed $value
   *   The layout string. Anything else falls back to the default layout.
   *
   * @return array{class: string, style: \Drupal\Component\Render\MarkupInterface}
   *   The scope class to put on the grid element and the style element
   *   holding the generated rules.
   */
  public function grid(mixed $value): array {
    $layout = (is_string($value) ? Layout::parse($value) : NULL) ?? Layout::parse(Layout::DEFAULT);
    assert($layout instanceof Layout);
    $breakpoints = $this->breakpoints->all();
    $class = 'canvas-tiles--' . substr(hash('sha256', $layout->normalized() . '|' . json_encode($breakpoints)), 0, 10);
    // The CSS holds only characters produced by Layout::toCss() and a media
    // query with braces, angle brackets and semicolons removed, so it cannot
    // close the style element or inject markup.
    $style = Markup::create('<style>' . $layout->toCss($class, $breakpoints) . '</style>');
    return ['class' => $class, 'style' => $style];
  }

}
