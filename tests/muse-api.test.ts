import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/prisma',()=>({prisma:{museApiKey:{findFirst:vi.fn()},museApiRateLimit:{upsert:vi.fn()},museApiKey_update:{}}}));
import { GET } from '../src/app/api/v1/[...path]/route';
import { prisma } from '@/lib/prisma';
const ctx={params:Promise.resolve({path:['health']})};
describe('API Muse',()=>{it('responde health sem autenticação',async()=>{const response=await GET(new Request('https://example.test/api/v1/health') as any,ctx);expect(response.status).toBe(200);expect(await response.json()).toEqual({ok:true})});it('recusa chamadas sem bearer',async()=>{const response=await GET(new Request('https://example.test/api/v1/plans') as any,{params:Promise.resolve({path:['plans']})});expect(response.status).toBe(401)});it('exige chave válida antes de listar dados',async()=>{(prisma.museApiKey.findFirst as any).mockResolvedValue(null);const response=await GET(new Request('https://example.test/api/v1/plans',{headers:{authorization:'Bearer hnm_abcdefghijklmnopqrstuvwxyz1234567890'}}) as any,{params:Promise.resolve({path:['plans']})});expect(response.status).toBe(401)})});
