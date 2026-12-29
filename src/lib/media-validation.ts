export const MEDIA_MAX_BYTES = 16 * 1024 * 1024;
export const MEDIA_ACCOUNT_QUOTA_BYTES = 100 * 1024 * 1024;
export const MEDIA_UPLOADS_PER_MINUTE = 10;

export type SupportedMedia = { mediaType: 'image' | 'video' | 'audio'; mimeType: string; extension: string };

function ascii(bytes: Uint8Array, start: number, end: number) {
  return Buffer.from(bytes.subarray(start, end)).toString('ascii');
}

export function detectMediaType(bytes: Uint8Array): SupportedMedia | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mediaType: 'image', mimeType: 'image/jpeg', extension: 'jpg' };
  if (bytes.length >= 8 && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mediaType: 'image', mimeType: 'image/png', extension: 'png' };
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return { mediaType: 'image', mimeType: 'image/webp', extension: 'webp' };
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WAVE') return { mediaType: 'audio', mimeType: 'audio/wav', extension: 'wav' };
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === 'OggS' && Buffer.from(bytes).includes(Buffer.from('OpusHead'))) return { mediaType: 'audio', mimeType: 'audio/ogg', extension: 'ogg' };
  if (bytes.length >= 3 && ascii(bytes, 0, 3) === 'ID3') return { mediaType: 'audio', mimeType: 'audio/mpeg', extension: 'mp3' };
  const syncLimit = Math.min(bytes.length - 3, 4096);
  for (let index = 0; index < syncLimit; index++) {
    if (bytes[index] !== 0xff || (bytes[index + 1] & 0xe0) !== 0xe0) continue;
    const version = (bytes[index + 1] >> 3) & 0x03;
    const layer = (bytes[index + 1] >> 1) & 0x03;
    const bitrate = (bytes[index + 2] >> 4) & 0x0f;
    const sampleRate = (bytes[index + 2] >> 2) & 0x03;
    if (version !== 0x01 && layer !== 0 && bitrate > 0 && bitrate < 0x0f && sampleRate !== 0x03) return { mediaType: 'audio', mimeType: 'audio/mpeg', extension: 'mp3' };
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12);
    if (/^M4[ABP ]$/.test(brand)) return { mediaType: 'audio', mimeType: 'audio/mp4', extension: 'm4a' };
    return { mediaType: 'video', mimeType: 'video/mp4', extension: 'mp4' };
  }
  return null;
}

export function safeOriginalName(value: string) {
  const base = value.replaceAll('\\', '/').split('/').at(-1) || 'media';
  return base.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180) || 'media';
}
