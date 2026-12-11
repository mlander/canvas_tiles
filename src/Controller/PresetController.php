<?php

declare(strict_types=1);

namespace Drupal\canvas_tiles\Controller;

use Drupal\canvas_tiles\Presets;
use Drupal\Core\Controller\ControllerBase;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * Saves and deletes layout presets for the grid editor.
 */
final class PresetController extends ControllerBase {

  public function __construct(
    private readonly Presets $presets,
  ) {}

  /**
   * Saves the layout in the request as a preset.
   *
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   A request with a JSON body: the name as "label", the layout as "layout".
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   All presets, or the reason the preset was not saved.
   */
  public function add(Request $request): JsonResponse {
    $data = \json_decode($request->getContent(), TRUE);
    $label = \is_array($data) ? ($data['label'] ?? NULL) : NULL;
    $layout = \is_array($data) ? ($data['layout'] ?? NULL) : NULL;
    if (!\is_string($label) || !\is_string($layout)) {
      return new JsonResponse(['message' => (string) $this->t('A preset needs a name and a layout.')], 400);
    }
    $problem = $this->presets->add($label, $layout);
    if ($problem !== NULL) {
      return new JsonResponse(['message' => (string) $problem], 400);
    }
    return new JsonResponse(['presets' => $this->presets->all()]);
  }

  /**
   * Deletes a preset.
   *
   * @param string $id
   *   The ID of the preset.
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   The presets that are left, or the reason nothing was deleted.
   */
  public function remove(string $id): JsonResponse {
    $problem = $this->presets->remove($id);
    if ($problem !== NULL) {
      return new JsonResponse(['message' => (string) $problem], 409);
    }
    return new JsonResponse(['presets' => $this->presets->all()]);
  }

}
