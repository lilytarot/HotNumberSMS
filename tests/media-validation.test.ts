import { describe, expect, it } from 'vitest';
import { detectMediaType, MEDIA_MAX_BYTES, safeOriginalName } from '../src/lib/media-validation';

describe('media validation', () => {
  it('detecta imagens JPG, PNG e WebP pelo conteúdo', () => {
    expect(detectMediaType(Uint8Array.from([0xff, 0xd8, 0xff, 0x00]))?.mimeType).toBe('image/jpeg');
    expect(detectMediaType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.mimeType).toBe('image/png');
    expect(detectMediaType(Buffer.from('RIFF0000WEBP'))?.mimeType).toBe('image/webp');
  });

  it('detecta MP4, OGG/Opus, WAV e MP3 pelo conteúdo', () => {
    expect(detectMediaType(Buffer.from('0000ftypisom0000'))?.mediaType).toBe('video');
    expect(detectMediaType(Buffer.from('OggS0000OpusHead'))?.mimeType).toBe('audio/ogg');
    expect(detectMediaType(Buffer.from('RIFF0000WAVE'))?.mimeType).toBe('audio/wav');
    expect(detectMediaType(Buffer.from('ID3\u0004\u0000\u0000'))?.mimeType).toBe('audio/mpeg');
  });

  it('recusa tipos sem assinatura reconhecida e expõe limite de 16 MB', () => {
    expect(detectMediaType(Buffer.from('<svg><script>'))).toBeNull();
    expect(MEDIA_MAX_BYTES).toBe(16 * 1024 * 1024);
  });

  it('remove caminho e caracteres de controle do nome original', () => {
    expect(safeOriginalName('../../áudio\u0000.ogg')).toBe('áudio.ogg');
  });
});
