<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Plugin\Field\FieldWidget;

use Drupal\Core\Field\Attribute\FieldWidget;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\WidgetBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;

/**
 * Defines the 'canvas_tiles_areas' field widget.
 *
 * Renders an ordinary text input, marked so the Canvas UI replaces it with
 * the Tiles grid editor. Without the editor script the text input still works.
 */
#[FieldWidget(
  id: 'canvas_tiles_areas',
  label: new TranslatableMarkup('Canvas Tiles grid editor'),
  field_types: ['string_long', 'string'],
  multiple_values: FALSE,
)]
final class TilesAreasWidget extends WidgetBase {

  /**
   * {@inheritdoc}
   */
  public function formElement(FieldItemListInterface $items, $delta, array $element, array &$form, FormStateInterface $form_state): array {
    $element['value'] = $element + [
      '#type' => 'textfield',
      '#default_value' => $items[$delta]->value ?? NULL,
      // A layout with many tiles and breakpoints is longer than a text field
      // usually allows.
      '#maxlength' => NULL,
      '#attributes' => ['data-canvas-tiles-areas' => 'true'],
    ];
    return $element;
  }

}
