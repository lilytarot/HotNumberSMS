'use client';

import { useEffect, useState } from 'react';
import { Check, Clock3, Mail, ShieldCheck } from 'lucide-react';

type Result = { status: 'waiting' | 'ready' | 'expired'; product_label?: string; code?: string; received_at?: string };

export default function EmailCodeClient({ token }: { token: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch(`/api/email-code/${encodeURIComponent(token)}`, { cache: 'no-store' });
        const body = await response.json().catch(() => ({}));
        if (!active) return;
        if (body.data) setResult(body.data);
        if (!response.ok && response.status !== 410) setError(body.error || 'Não foi possível consultar o código.');
        else setError('');
      } catch { if (active) setError('Não foi possível consultar o código. Tente novamente.'); }
    };
    void poll();
    const timer = window.setInterval(() => { if (active && result?.status !== 'ready' && result?.status !== 'expired') void poll(); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [token, result?.status]);
  return <main className="email-code-page"><section className="email-code-card"><div className="email-code-brand"><Mail size={21}/><span>HOTNUMBER · CÓDIGO DE ATIVAÇÃO</span></div><h1>{result?.status === 'ready' ? 'Código recebido' : result?.status === 'expired' ? 'Link expirado' : 'Aguardando código'}</h1><p>{result?.product_label ? `Ativação: ${result.product_label}` : 'Este acesso mostra somente o código vinculado a esta ativação.'}</p>{result?.status === 'ready' && result.code ? <div className="email-code-value" aria-live="polite"><strong>{result.code}</strong><span><Check size={15}/> Código de verificação / 2FA</span>{result.received_at&&<small>Recebido em {new Date(result.received_at).toLocaleString('pt-BR')}</small>}</div> : result?.status === 'expired' ? <div className="email-code-state expired"><Clock3 size={18}/> Peça um novo link ao suporte.</div> : <div className="email-code-state"><span className="email-code-spinner"/> O código aparecerá aqui quando chegar ao e-mail.</div>}{error&&<div className="email-code-error" role="alert">{error}</div>}<div className="email-code-privacy"><ShieldCheck size={17}/><span>O link é individual, expira em 30 dias e não permite navegar pela caixa de e-mail. Ele disponibiliza apenas um código.</span></div></section></main>;
}
