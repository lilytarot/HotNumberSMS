import { NextResponse } from 'next/server';
import { getStoreOffers } from '@/lib/catalog';
export async function GET() {
  if (process.env.NODE_ENV !== 'development') return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try { return NextResponse.json({ offers: await getStoreOffers(35) }); }
  catch { return NextResponse.json({ error: 'Catálogo indisponível' }, { status: 502 }); }
}
