<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Twig;

use Drupal\canvas_tiles\Breakpoints;
use Drupal\canvas_tiles\GridSettings;
use Drupal\canvas_tiles\Layout;
use Drupal\canvas_tiles\LayoutType;
use Drupal\Core\Theme\ComponentPluginManager;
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
   * @param \Drupal\Core\Theme\ComponentPluginManager $components
   *   The component plugin manager.
   */
  public function __construct(
    private readonly Breakpoints $breakpoints,
    private readonly ComponentPluginManager $components,
  ) {}

  /**
   * {@inheritdoc}
   */
  public function getFunctions(): array {
    return [
      new TwigFunction('canvas_tiles', $this->grid(...), ['needs_context' => TRUE]),
    ];
  }

  /**
   * Builds what a template needs to show a layout string as a grid.
   *
   * @param array $context
   *   The variables of the template that calls the function.
   * @param mixed $value
   *   The layout string. Anything else falls back to the default layout.
   * @param string|null $prop
   *   The name of the layout prop the string comes from. Only needed where a
   *   component has two layout props that name different fixed column widths
   *   and may hold the same layout; without it the first prop that holds
   *   this string is taken.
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
  public function grid(array $context, mixed $value, ?string $prop = NULL): array {
    $layout = (is_string($value) ? Layout::parse($value) : NULL) ?? Layout::parse(Layout::DEFAULT);
    assert($layout instanceof Layout);
    $breakpoints = $this->breakpoints->all();
    // Only a layout that names a width or a height needs to know what the
    // grid offers under that name.
    $settings = $layout->hasFixedColumns() || $layout->hasRowHeights(TRUE)
      ? $this->settings($context, $value, $prop)
      : NULL;
    $fixed = $settings === NULL
      ? Layout::COLUMN
      : array_column(GridSettings::fixedWidths($settings), 'width', 'name');
    $heights = $settings === NULL
      ? Layout::ROW
      : array_column(GridSettings::rowHeights($settings), 'height', 'name');
    $key = $layout->normalized() . '|' . json_encode($breakpoints) . '|' . json_encode([$fixed, $heights]);
    $class = 'canvas-tiles--' . substr(hash('sha256', $key), 0, 10);
    // The CSS holds only characters produced by Layout::toCss() and a media
    // query with braces, angle brackets and semicolons removed, so it cannot
    // close the style element or inject markup.
    $style = Markup::create('<style>' . $layout->toCss($class, $breakpoints, $fixed, $heights) . '</style>');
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

  /**
   * Finds the settings of the grid a template is showing.
   *
   * A layout names a fixed width or a row height; what the name stands for is
   * written on the layout prop of the component. Core puts the ID of the
   * component in the attributes of its template, which is how the prop is
   * found from here.
   *
   * @param array $context
   *   The variables of the template.
   * @param mixed $value
   *   The layout string.
   * @param string|null $prop
   *   The name of the layout prop, when the template gives it.
   *
   * @return array|null
   *   The settings the layout prop carries, or NULL when the component or the
   *   prop cannot be found.
   */
  private function settings(array $context, mixed $value, ?string $prop): ?array {
    $attributes = $context['attributes'] ?? NULL;
    $id = $attributes instanceof Attribute && $attributes->offsetExists('data-component-id')
      ? (string) $attributes->offsetGet('data-component-id')
      : '';
    $definition = $id === '' ? NULL : $this->components->getDefinition($id, FALSE);
    foreach ($definition['props']['properties'] ?? [] as $name => $schema) {
      if (!is_array($schema) || !LayoutType::matches($schema)) {
        continue;
      }
      if ($prop === NULL ? ($context[$name] ?? NULL) === $value : $prop === $name) {
        return LayoutType::settings($schema);
      }
    }
    return NULL;
  }

}
