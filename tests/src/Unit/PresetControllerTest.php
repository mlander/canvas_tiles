<?php

declare(strict_types=1);

namespace Drupal\Tests\canvas_tiles\Unit;

use Drupal\canvas_tiles\Controller\PresetController;
use Drupal\canvas_tiles\Presets;
use Drupal\Component\Uuid\Php;
use Drupal\Core\Config\Config;
use Drupal\Core\Config\ConfigFactoryInterface;
use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\Core\Lock\NullLockBackend;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * Tests the requests that save and delete presets.
 */
#[CoversClass(PresetController::class)]
#[Group('canvas_tiles')]
final class PresetControllerTest extends UnitTestCase {

  /**
   * What the configuration holds.
   *
   * @var list<array<string, string>>
   */
  private array $stored = [];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    // Messages are cast to strings, which asks the container for a translator.
    $container = new ContainerBuilder();
    $container->set('string_translation', $this->getStringTranslationStub());
    \Drupal::setContainer($container);
  }

  /**
   * Builds the controller on presets kept in memory.
   */
  private function controller(): PresetController {
    $config = $this->createMock(Config::class);
    $config->method('get')->willReturnCallback(fn () => $this->stored);
    $config->method('set')->willReturnCallback(function (string $key, array $value) use ($config) {
      $this->stored = $value;
      return $config;
    });
    $config->method('save')->willReturnSelf();
    $factory = $this->createMock(ConfigFactoryInterface::class);
    $factory->method('get')->willReturn($config);
    $factory->method('getEditable')->willReturn($config);
    $controller = new PresetController(new Presets($factory, new Php(), new NullLockBackend()));
    $controller->setStringTranslation($this->getStringTranslationStub());
    return $controller;
  }

  /**
   * Builds a request with a body.
   */
  private function request(string $body): Request {
    return Request::create('/', 'POST', [], [], [], [], $body);
  }

  /**
   * Reads the data of a response.
   *
   * @return array<string, mixed>
   *   The decoded body.
   */
  private function data(JsonResponse $response): array {
    return json_decode((string) $response->getContent(), TRUE, 512, JSON_THROW_ON_ERROR);
  }

  /**
   * A body that is not JSON, or lacks a string, is a bad request.
   */
  public function testBadBodies(): void {
    $controller = $this->controller();
    foreach (['not json', '{"label":1,"layout":"t1"}', '{"label":"A"}', '[]', '"text"', ''] as $body) {
      $response = $controller->add($this->request($body));
      $this->assertSame(400, $response->getStatusCode(), $body);
      $this->assertSame('A preset needs a name and a layout.', $this->data($response)['message'], $body);
    }
    $this->assertSame([], $this->stored);
  }

  /**
   * The reason from the presets is sent back.
   */
  public function testPresetsRefusal(): void {
    $controller = $this->controller();
    $response = $controller->add($this->request('{"label":"   ","layout":"t1 t2"}'));
    $this->assertSame(400, $response->getStatusCode());
    $this->assertSame('A preset needs a name of at most 60 characters.', $this->data($response)['message']);
    $response = $controller->add($this->request('{"label":"Broken","layout":"t1 t2 |"}'));
    $this->assertSame(400, $response->getStatusCode());
    $this->assertSame('This is not a layout.', $this->data($response)['message']);
    $this->assertSame([], $this->stored);
  }

  /**
   * A valid body saves the preset and answers with the normalized list.
   */
  public function testAdd(): void {
    $response = $this->controller()->add($this->request('{"label":"Two","layout":"t1   t2 @small:  1"}'));
    $this->assertSame(200, $response->getStatusCode());
    $presets = $this->data($response)['presets'];
    $this->assertCount(1, $presets);
    $this->assertSame('t1 t2 @small: 1', $presets[0]['layout']);
    $this->assertSame('Two', $presets[0]['label']);
  }

  /**
   * Deleting an existing preset answers with the list without it.
   */
  public function testRemove(): void {
    $controller = $this->controller();
    $controller->add($this->request('{"label":"First","layout":"t1 t2"}'));
    $controller->add($this->request('{"label":"Second","layout":"t1 | t2"}'));
    $id = $this->stored[0]['id'];
    $response = $controller->remove($id);
    $this->assertSame(200, $response->getStatusCode());
    $this->assertSame(['Second'], array_column($this->data($response)['presets'], 'label'));
    $this->assertSame(['Second'], array_column($this->stored, 'label'));
  }

}
