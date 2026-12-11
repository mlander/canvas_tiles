<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Twig;

use Drupal\canvas_tiles\Breakpoints;
use Drupal\canvas_tiles\Layout;
use Drupal\Core\Render\Markup;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\Core\Template\Attribute;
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
   * Builds what a template needs to show a layout string as a grid.
   *
   * @param mixed $value
   *   The layout string. Anything else falls back to the default layout.
   *
   * @return array{attributes: \Drupal\Core\Template\Attribute, style: \Drupal\Component\Render\MarkupInterface, container: string, class: string, swipes: bool}
   *   - attributes: for the grid element. They hold the class the generated
   *     rules apply to. For a layout that shows a row to swipe through at
   *     some width they also make the grid reachable with the keyboard and
   *     give it a name, since it then scrolls sideways.
   *   - style: the style element with the generated rules, printed inside the
   *     grid element.
   *   - container: the class for an element around the grid, as wide as the
   *     grid. The grid changes its layout by the width of that element.
   *   - class, swipes: the class and the swipe flag on their own, for a
   *     template that builds the grid element by hand.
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
    $attributes = new Attribute(['class' => [$class]]);
    if ($layout->swipes()) {
      $attributes->setAttribute('tabindex', '0');
      $attributes->setAttribute('role', 'group');
      $attributes->setAttribute('aria-label', (string) new TranslatableMarkup('Tiles, scroll sideways for more'));
    }
    return [
      'attributes' => $attributes,
      'style' => $style,
      'container' => Layout::CONTAINER . '-container',
      'class' => $class,
      'swipes' => $layout->swipes(),
    ];
  }

}
