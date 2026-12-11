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
   * @return array{class: string, style: \Drupal\Component\Render\MarkupInterface, container: string, swipes: bool}
   *   The scope class to put on the grid element, the style element holding
   *   the generated rules, and the class for an element around the grid. The
   *   grid changes its layout by the width of that element. "swipes" says
   *   that the grid scrolls sideways at some width; the grid element then
   *   needs tabindex="0" so the keyboard can scroll it.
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
    return [
      'class' => $class,
      'style' => $style,
      'container' => Layout::CONTAINER . '-container',
      'swipes' => $layout->swipes(),
    ];
  }

}
