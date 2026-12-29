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

export async function getStoreOffers(markupPercent: number): Promise<StoreOffer[]> {
  const catalogCache = { cache: 'force-cache' as RequestCache, next: { revalidate: 45 } };
  const countries = await smsfull<Country[]>('/countries', catalogCache);
  const offersByCountry = await Promise.all(countries.map(async (country) => {
    const services = await smsfull<Service[]>(`/services?countryId=${country.id}`, catalogCache);
    return services
      .filter((service) => ['wa', 'tg'].includes(service.code.toLowerCase()))
      .filter((service) => Number(service.available) > 0 && Number(service.price) > 0)
      .map((service) => ({
        service: service.code.toLowerCase() as 'wa' | 'tg',
        serviceId: Number(service.id),
        country: Number(country.id),
        countryName: country.name,
        flagCode: countryFlagCode(country.emoji),
        retailPriceBrl: Number((Number(service.price) * (1 + markupPercent / 100)).toFixed(2)),
        available: Number(service.available),
      }));
  }));
  return offersByCountry.flat();
}
