'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

type MetaParams = Record<string, string | number | boolean | string[] | undefined>;
type MetaPixelFunction = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue?: unknown[][]; push?: MetaPixelFunction; loaded?: boolean; version?: string };

declare global {
  interface Window {
    fbq?: MetaPixelFunction;
    _fbq?: MetaPixelFunction;
  }
}

export function trackMetaEvent(name: string, params?: MetaParams, eventId?: string) {
  if (typeof window === 'undefined' || !window.fbq) return;
  if (eventId) window.fbq('track', name, params || {}, { eventID: eventId });
  else window.fbq('track', name, params || {});
}

export function trackMetaPurchase(orderId: string, valueCents: number, contentName: string) {
  if (typeof window === 'undefined' || !orderId || !Number.isFinite(valueCents) || valueCents < 0) return;
  const key = `hn:meta:purchase:${orderId}`;
  try {
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, 'sent');
  } catch {
    // The order ID is also sent as eventID, which Meta uses for event deduplication.
  }
  trackMetaEvent('Purchase', {
    value: valueCents / 100,
    currency: 'BRL',
    content_name: contentName,
    content_type: 'product',
  }, `purchase_${orderId}`);
}

export function MetaPixelTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!window.fbq) return;
    window.fbq('track', 'PageView');
  }, [pathname]);

  return null;
}
