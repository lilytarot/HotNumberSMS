'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, ShieldCheck, Tag } from 'lucide-react';
import { trackMetaEvent } from './meta-pixel';

type PixPayment = {
  id: string;
  amount_cents: number;
  pix_code: string | null;
  status: string;
  status_checks: number;
  created_at: string;
};

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

export default function PixTopup({ onPaid }: { onPaid: () => void }) {
  const [amount, setAmount] = useState('');
  const [name, setName] = useState('');
  const [cpf, setCpf] = useState('');
  const [phone, setPhone] = useState('');
  const [payment, setPayment] = useState<PixPayment | null>(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch('/api/payments/pix').then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível carregar o Pix.');
      const latest = (data.data as PixPayment[]).find((item) => item.status === 'pending' && item.pix_code);
      if (mounted && latest) setPayment(latest);
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (!payment?.pix_code) { setQr(''); return; }
    QRCode.toDataURL(payment.pix_code, { width: 220, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#171717', light: '#ffffff' } })
      .then((url) => { if (mounted) setQr(url); })
      .catch(() => { if (mounted) setQr(''); });
    return () => { mounted = false; };
  }, [payment?.pix_code]);

  async function createPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/payments/pix', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount_brl: Number(amount), name, cpf, phone }),
      });
      const data = await response.json();
      if (data.data) setPayment(data.data as PixPayment);
      if (!response.ok) {
        if (data.uncertain) setNotice('A resposta da SyncPay ficou inconclusiva. Não crie outra cobrança agora; confira a carteira e o histórico antes de tentar novamente.');
        throw new Error(data.error || 'Não foi possível gerar o Pix.');
      }
      trackMetaEvent('InitiateCheckout', { content_name: 'Adicionar saldo via Pix', content_type: 'product', value: Number(data.data?.amount_cents ?? Math.round(Number(amount) * 100)) / 100, currency: 'BRL' });
      setNotice('Pix criado. Faça o pagamento e aguarde a confirmação automática.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível gerar o Pix.');
    } finally { setBusy(false); }
  }

  async function checkPayment() {
    if (!payment) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(`/api/payments/pix/${payment.id}/check`, { method: 'POST' });
      const data = await response.json();
      if (data.status) setPayment((current) => current ? { ...current, status: data.status, status_checks: data.status_checks ?? current.status_checks + 1 } : current);
      if (!response.ok && response.status !== 202) throw new Error(data.error || 'Não foi possível consultar o Pix.');
      if (data.status === 'completed') { setNotice('Pagamento confirmado. Seu saldo foi atualizado.'); onPaid(); }
      else if (data.status === 'pending') setNotice('Ainda aguardando a confirmação do pagamento.');
      else if (data.status && data.status !== 'pending') setNotice(`A cobrança foi atualizada: ${data.status}.`);
      else setNotice(data.error || 'A SyncPay ainda não confirmou esta cobrança.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível consultar o Pix.'); }
    finally { setBusy(false); }
  }

  async function copyPix() {
    if (!payment?.pix_code) return;
    await navigator.clipboard.writeText(payment.pix_code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return <section className="pix-topup" aria-labelledby="pix-topup-title">
    <div className="pix-topup-heading"><span className="pix-topup-icon"><QrCode size={19}/></span><div><h3 id="pix-topup-title">Adicionar saldo via Pix</h3><p>Pagamento confirmado automaticamente pela SyncPay.</p></div></div>
    <aside className="pix-coupon-note" aria-label="Informações do cupom BASEFY15"><span><Tag size={17}/></span><div><strong>Cupom BASEFY15</strong><p>Use o código na revisão da compra do número para receber 15% de desconto na primeira ativação. O desconto é aplicado ao número, não ao depósito Pix.</p></div></aside>
    {payment?.pix_code && payment.status === 'pending' ? <div className="pix-payment-view">
      <div className="pix-payment-summary"><span>Valor da cobrança</span><strong>{money(payment.amount_cents / 100)}</strong><span className="pix-pending"><i/> Aguardando pagamento</span></div>
      {qr && <img className="pix-qr" src={qr} width="220" height="220" alt="QR Code Pix para pagamento"/>}
      <p className="pix-qr-hint">Escaneie o QR Code no aplicativo do seu banco.</p>
      <button type="button" className="pix-copy" onClick={copyPix}><Copy size={16}/>{copied ? 'Código copiado' : 'Copiar Pix copia e cola'}{copied && <Check size={15}/>}</button>
      <button type="button" className="outline pix-check" onClick={checkPayment} disabled={busy || payment.status_checks >= 5}>{busy ? 'Consultando…' : 'Já paguei · verificar pagamento'}</button>
      <small className="pix-check-note">A confirmação também chega automaticamente. Consultas manuais disponíveis: {Math.max(0, 5 - payment.status_checks)}.</small>
    </div> : payment?.status === 'completed' ? <div className="pix-payment-view"><div className="pix-payment-summary pix-paid"><span>Pagamento confirmado</span><strong>{money(payment.amount_cents / 100)}</strong><span>O saldo já foi atualizado na carteira.</span></div><button className="outline pix-check" type="button" onClick={() => { setPayment(null); setNotice(''); setError(''); }}>Adicionar mais saldo</button></div> : <form className="pix-form" onSubmit={createPayment}>
      <label>Valor para adicionar <span>mínimo R$ 1,00</span></label>
      <div className="pix-amount-wrap"><span>R$</span><input type="number" min="1" max="10000" step="0.01" inputMode="decimal" required placeholder="25,00" value={amount} onChange={(event) => setAmount(event.target.value)}/></div>
      <label htmlFor="pix-name">Nome completo do pagador</label><input id="pix-name" autoComplete="name" maxLength={120} required value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome como aparece no banco"/>
      <div className="pix-form-row"><div><label htmlFor="pix-cpf">CPF</label><input id="pix-cpf" autoComplete="off" inputMode="numeric" maxLength={14} required value={cpf} onChange={(event) => setCpf(event.target.value)} placeholder="000.000.000-00"/></div><div><label htmlFor="pix-phone">Celular com DDD</label><input id="pix-phone" autoComplete="tel-national" inputMode="tel" maxLength={16} required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="11999999999"/></div></div>
      {error && <div className="pix-message pix-error" role="alert">{error}</div>}{notice && <div className="pix-message" role="status">{notice}</div>}
      <button className="primary pix-submit" type="submit" disabled={busy}>{busy ? 'Gerando Pix…' : 'Gerar cobrança Pix'} <span>→</span></button>
      <small className="pix-privacy"><ShieldCheck size={14}/> O documento e telefone são enviados à SyncPay para criar a cobrança e não ficam salvos na HotNumber.</small>
    </form>}
    {payment?.pix_code && (error || notice) && <div className={error ? 'pix-message pix-error' : 'pix-message'} role={error ? 'alert' : 'status'}>{error || notice}</div>}
  </section>;
}
