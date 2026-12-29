import { sendEvolutionMedia, sendEvolutionPresence, sendEvolutionText, sendEvolutionVoiceNote } from '@/lib/evolution';
import { readPrivateMedia } from '@/lib/media-storage';

type DeliveryMessage = { text: string; caption: string | null; mediaId: string | null; mediaType: string | null; voiceNote: boolean; typingDelayMs: number | null };
type DeliverySender = { providerName: string; typingEnabled: boolean; typingMaxSeconds: number };
type DeliveryRecipient = { phoneE164: string };
type MediaRow = { storageKey: string | null; mimeType: string; originalName: string };

export async function deliverMuseMessage(message: DeliveryMessage, sender: DeliverySender, recipient: DeliveryRecipient, media: MediaRow | null) {
  if (!message.mediaId || !media) {
    if (!message.text) throw new Error('A mensagem não contém texto nem mídia disponível.');
    if (message.typingDelayMs && message.typingDelayMs > 0) {
      try { await sendEvolutionPresence(sender.providerName, recipient.phoneE164, message.typingDelayMs, 'composing'); }
      catch (error) { console.warn('Evolution composing presence failed; continuing with text delivery.', { code: error instanceof Error ? error.name : 'unknown' }); }
    }
    return sendEvolutionText(sender.providerName, recipient.phoneE164, message.text);
  }
  if (!media.storageKey) throw new Error('O arquivo de mídia não está mais disponível.');
  const bytes = await readPrivateMedia(media.storageKey);
  if (message.typingDelayMs && message.typingDelayMs > 0) {
    const presence = message.voiceNote ? 'recording' : 'composing';
    try { await sendEvolutionPresence(sender.providerName, recipient.phoneE164, message.typingDelayMs, presence); }
    catch (error) { console.warn(`Evolution ${presence} presence failed; continuing with media delivery.`, { code: error instanceof Error ? error.name : 'unknown' }); }
  }
  if (message.mediaType === 'audio' && message.voiceNote) {
    if (!media.mimeType.startsWith('audio/ogg')) throw new Error('Para enviar como mensagem de voz, envie OGG/Opus. Este arquivo não pode ser convertido com segurança no servidor.');
    return sendEvolutionVoiceNote(sender.providerName, recipient.phoneE164, bytes);
  }
  const mediaType = message.mediaType;
  if (mediaType !== 'image' && mediaType !== 'video' && mediaType !== 'audio') throw new Error('Tipo de mídia inválido.');
  return sendEvolutionMedia(sender.providerName, recipient.phoneE164, bytes, media.mimeType, mediaType, media.originalName, mediaType === 'audio' ? null : (message.caption || message.text || null));
}
