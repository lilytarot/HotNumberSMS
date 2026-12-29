'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { Activity, Check, Code2, Copy, ExternalLink, KeyRound, LogOut, ShieldCheck, Trash2 } from 'lucide-react';

type ApiKey = { id: string; label: string; prefix: string; created_at: string; last_used_at: string | null };

export default function AdminPanel({ email, onSignOut }: { email: string; onSignOut: () => Promise<void> }) {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [newKey, setNewKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const baseUrl = 'https://www.hotnumbersms.shop/api/v1';

  const request = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a solicitação.');
    return data;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [result, health] = await Promise.all([
        request('/api/heating/muse-keys'),
        fetch(`${baseUrl}/health`, { cache: 'no-store' }),
      ]);
      setKeys(result.data || []);
      setApiOnline(health.ok);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível carregar a integração.');
      setApiOnline(false);
    }
  }, [request]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function createKey() {
    setBusy(true); setError('');
    try {
      const result = await request('/api/heating/muse-keys', { method: 'POST', body: JSON.stringify({ label: 'Muse' }) });
      setNewKey(result.api_key);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível gerar a chave.');
    } finally { setBusy(false); }
  }

  async function revokeKey(id: string) {
    if (!window.confirm('Revogar esta chave? O Muse deixará de conseguir usá-la.')) return;
    setBusy(true); setError('');
    try { await request(`/api/heating/muse-keys/${id}`, { method: 'DELETE' }); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível revogar a chave.'); }
    finally { setBusy(false); }
  }

  async function copy(value: string, isKey = false) {
    try {
      await navigator.clipboard.writeText(value);
      if (isKey) setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { setError('Não foi possível copiar. Selecione e copie o texto manualmente.'); }
  }

  return <main className="admin-console">
    <aside className="admin-console-sidebar">
      <div className="admin-console-brand"><Image src="/logotipo-oficial.png" alt="HotNumber" width={220} height={110} priority /></div>
      <div className="admin-console-label">PAINEL ADMINISTRATIVO</div>
      <button type="button" className="admin-console-nav active"><Code2 size={18} /> API</button>
      <div className="admin-console-account"><span>{email}</span><button type="button" onClick={() => void onSignOut()} aria-label="Sair"><LogOut size={17} /> Sair</button></div>
    </aside>
    <section className="admin-console-content">
      <header className="admin-console-header"><div><small>PAINEL ADMINISTRATIVO</small><h1>API</h1><p>Gerencie o acesso do Muse à API do HotNumber.</p></div><span className={'admin-api-status ' + (apiOnline ? 'online' : apiOnline === false ? 'offline' : '')}><i />{apiOnline === null ? 'Verificando API' : apiOnline ? 'API operacional' : 'API indisponível'}</span></header>
      {error && <div className="admin-console-error" role="alert">{error}</div>}
      <div className="admin-api-grid">
        <section className="admin-console-card admin-api-main">
          <div className="admin-card-heading"><div className="admin-card-icon"><Code2 size={20} /></div><div><h2>Integração Muse</h2><p>Base, documentação e credenciais de produção.</p></div></div>
          <label className="admin-field-label" htmlFor="muse-api-base">URL base</label>
          <div className="admin-copy-field"><input id="muse-api-base" readOnly value={baseUrl} /><button type="button" onClick={() => void copy(baseUrl)} aria-label="Copiar URL base"><Copy size={16} /></button></div>
          <a className="admin-doc-link" href="/docs/muse-v1.yaml" target="_blank" rel="noreferrer"><span><strong>Especificação OpenAPI</strong><small>Endpoints, autenticação e formatos de requisição</small></span><ExternalLink size={17} /></a>
          <a className="admin-doc-link" href={`${baseUrl}/health`} target="_blank" rel="noreferrer"><span><strong>Verificar disponibilidade</strong><small>Endpoint público de status da API</small></span><Activity size={17} /></a>
        </section>
        <section className="admin-console-card admin-api-keys">
          <div className="admin-card-heading"><div className="admin-card-icon"><KeyRound size={20} /></div><div><h2>Chaves de API</h2><p>A chave completa aparece somente ao ser criada.</p></div></div>
          <button type="button" className="admin-api-create" disabled={busy} onClick={() => void createKey()}><KeyRound size={17} />{busy ? 'Processando…' : 'Gerar chave de produção'}</button>
          {newKey && <div className="admin-new-key" role="status"><strong>Copie agora — não será exibida novamente.</strong><div><code>{newKey}</code><button type="button" onClick={() => void copy(newKey, true)} aria-label="Copiar chave">{copied ? <Check size={17} /> : <Copy size={17} />}</button></div><small>Guarde como segredo e envie ao Muse por canal privado.</small></div>}
          {keys.length ? <div className="admin-key-list">{keys.map(key => <div className="admin-key-row" key={key.id}><div><strong>{key.label}</strong><code>{key.prefix}••••••••••••</code><small>{key.last_used_at ? `Usada em ${new Date(key.last_used_at).toLocaleString('pt-BR')}` : `Criada em ${new Date(key.created_at).toLocaleDateString('pt-BR')}`}</small></div><button type="button" disabled={busy} onClick={() => void revokeKey(key.id)} title="Revogar chave" aria-label={`Revogar chave ${key.label}`}><Trash2 size={16} /></button></div>)}</div> : <div className="admin-key-empty"><ShieldCheck size={19} /><span>Nenhuma chave ativa. Gere uma chave para conectar o Muse.</span></div>}
        </section>
      </div>
      <p className="admin-console-security"><ShieldCheck size={16} /> As chaves são armazenadas como hash. O HotNumber não consegue mostrá-las novamente após a criação.</p>
    </section>
  </main>;
}
