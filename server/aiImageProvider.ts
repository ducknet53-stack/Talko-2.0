export interface ImageGenerationRequest {
  prompt: string;
  aspectRatio?: '1:1' | '4:3' | '16:9';
  requesterId: string;
}

export interface ImageGenerationResult {
  supported: boolean;
  configured: boolean;
  error?: string;
  imageBase64?: string;
  mimeType?: string;
}

export interface ImageGenerationProvider {
  readonly id: string;
  readonly isConfigured: boolean;
  generate(req: ImageGenerationRequest): Promise<ImageGenerationResult>;
}

/**
 * Extensible default provider: honestly reports that image generation
 * is not enabled on this server until a real provider adapter is configured.
 */
class UnconfiguredImageGenerationProvider implements ImageGenerationProvider {
  readonly id = 'none';
  readonly isConfigured = false;

  async generate(_req: ImageGenerationRequest): Promise<ImageGenerationResult> {
    return {
      supported: true,
      configured: false,
      error:
        'Görsel oluşturma sağlayıcısı şu an bu sunucuda yapılandırılmadı. Görsel analiz (anlama) özelliği ise aktif olarak çalışıyor.',
    };
  }
}

export function getImageGenerationProvider(): ImageGenerationProvider {
  return new UnconfiguredImageGenerationProvider();
}
