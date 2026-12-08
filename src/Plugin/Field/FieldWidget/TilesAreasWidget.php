<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Plugin\Field\FieldWidget;

use Drupal\Core\Field\Attribute\FieldWidget;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\Plugin\Field\FieldWidget\StringTextfieldWidget;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;

/**
 * Defines the 'canvas_tiles_areas' field widget.
 *
 * Renders the ordinary text input, marked so the Canvas UI replaces it with
 * the Tiles grid editor. Without the editor script the text input still works.
 */
#[FieldWidget(
  id: 'canvas_tiles_areas',
  label: new TranslatableMarkup('Canvas Tiles grid editor'),
  field_types: ['string'],
  multiple_values: FALSE,
)]
final class TilesAreasWidget extends StringTextfieldWidget {

  /**
   * {@inheritdoc}
   */
  public function formElement(FieldItemListInterface $items, $delta, array $element, array &$form, FormStateInterface $form_state): array {
    $element = parent::formElement($items, $delta, $element, $form, $form_state);
    $element['value']['#attributes']['data-canvas-tiles-areas'] = 'true';
    return $element;
  }

}
