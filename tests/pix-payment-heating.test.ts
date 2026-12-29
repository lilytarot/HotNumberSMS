import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
import { applyPixPaymentStatusInTransaction } from '../src/lib/pix-payments';

describe('confirmação idempotente de plano Pix', () => {
  it('soma a renovação uma vez à assinatura ainda ativa', async () => {
    const now = new Date(Date.now()+86400000); const tx:any={pixPayment:{findUnique:vi.fn().mockResolvedValue({id:'p',userId:'u',amountCents:BigInt("2500"),status:'pending',purpose:'heating_plan',subscriptionId:'s',heatingPlanId:'7d'}),updateMany:vi.fn().mockResolvedValue({count:1})},heatingSubscription:{findUnique:vi.fn().mockResolvedValue({id:'s',userId:'u',status:'active',durationDays:3,startedAt:new Date(),expiresAt:now}),findUniqueOrThrow:vi.fn().mockResolvedValue({id:'s',status:'active',durationDays:3,startedAt:new Date(),expiresAt:now}),update:vi.fn()},heatingPlan:{findUnique:vi.fn().mockResolvedValue({id:'7d',days:7}),findUniqueOrThrow:vi.fn().mockResolvedValue({id:'7d',days:7})},heatingAuditLog:{create:vi.fn()}};
    const result=await applyPixPaymentStatusInTransaction(tx,'p','completed',2500);
    expect(result.applied).toBe(true); expect(tx.heatingSubscription.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'s'},data:expect.objectContaining({durationDays:{increment:7},expiresAt:new Date(now.getTime()+7*86400000)})}));
  });
  it('não processa duas vezes uma cobrança já marcada como concluída', async()=>{const tx:any={pixPayment:{findUnique:vi.fn().mockResolvedValue({id:'p',userId:'u',amountCents:BigInt("1500"),status:'completed',purpose:'topup'}),updateMany:vi.fn().mockResolvedValue({count:0})}};const result=await applyPixPaymentStatusInTransaction(tx,'p','completed',1500);expect(result.applied).toBe(false);expect(tx.pixPayment.updateMany).toHaveBeenCalledTimes(1)});
  it('não ativa cobrança com valor divergente', async()=>{const tx:any={pixPayment:{findUnique:vi.fn().mockResolvedValue({id:'p',userId:'u',amountCents:BigInt("1500"),status:'pending',purpose:'topup'}),updateMany:vi.fn()}};const result=await applyPixPaymentStatusInTransaction(tx,'p','completed',1499);expect(result.status).toBe('amount_mismatch');expect(tx.pixPayment.updateMany).not.toHaveBeenCalled()});
});
