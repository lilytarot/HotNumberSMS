import { smsfull } from '@/lib/smsfull';

type Country = { id: number; name: string; emoji?: string };
type Service = { id: number; code: string; name: string; price: number; available: number };
const countryFlagCode = (emoji?: string) => {
  const code = [...(emoji || '')].map((letter) => {
    const point = letter.codePointAt(0) || 0;
    return point >= 0x1f1e6 && point <= 0x1f1ff ? String.fromCharCode(point - 0x1f1e6 + 65) : '';
  }).join('').toLowerCase();
  return /^[a-z]{2}$/.test(code) ? code : 'un';
};

export type StoreOffer = {
  service: 'wa' | 'tg';
  serviceId: number;
  country: number;
  countryName: string;
  flagCode: string;
  retailPriceBrl: number;
  available: number;
};

function mapOffer(country: Country, service: Service, markupPercent: number): StoreOffer {
  // Keep catalog rounding identical to the server-side purchase quote. The
  // supplier amount is rounded up to cents first, then the store margin is
  // applied and rounded up again. `toFixed(2)` here could show a different
  // amount from the one the purchase endpoint validates.
  const providerCents = Math.ceil(Number(service.price) * 100);
  const retailCents = Math.ceil(providerCents * (1 + markupPercent / 100));
  return {
    service: service.code.toLowerCase() as 'wa' | 'tg',
    serviceId: Number(service.id),
    country: Number(country.id),
    countryName: country.name,
    flagCode: countryFlagCode(country.emoji),
    retailPriceBrl: retailCents / 100,
    available: Number(service.available),
  };
}

/** Fetch just the selected country/service without Next's data cache before charging. */
export async function getFreshStoreOffer(markupPercent: number, serviceCode: 'wa' | 'tg', countryId: number): Promise<StoreOffer | null> {
  const countries = await smsfull<Country[]>('/countries', { cache: 'no-store' });
  const country = countries.find((item) => Number(item.id) === countryId);
  if (!country) return null;
  const services = await smsfull<Service[]>(`/services?countryId=${countryId}`, { cache: 'no-store' });
  const service = services.find((item) => item.code.toLowerCase() === serviceCode);
  if (!service || Number(service.available) < 1 || Number(service.price) <= 0) return null;
  return mapOffer(country, service, markupPercent);
}

export async function getStoreOffers(markupPercent: number): Promise<StoreOffer[]> {
  const catalogCache = { cache: 'force-cache' as RequestCache, next: { revalidate: 45 } };
  const countries = await smsfull<Country[]>('/countries', catalogCache);
  const offersByCountry = await Promise.all(countries.map(async (country) => {
    const services = await smsfull<Service[]>(`/services?countryId=${country.id}`, catalogCache);
    return services
      .filter((service) => ['wa', 'tg'].includes(service.code.toLowerCase()))
      .filter((service) => Number(service.available) > 0 && Number(service.price) > 0)
      .map((service) => mapOffer(country, service, markupPercent));
  }));
  return offersByCountry.flat();
}
