'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import QRCode from 'qrcode';
import HeatingPanel from './heating-panel';
import SupportPanel from './support-panel';
import { Activity, Check, Code2, Copy, ExternalLink, KeyRound, LogOut, ShieldCheck, Trash2, RefreshCw, Plus, Smartphone, Image as ImageIcon, Eye, LayoutDashboard, Users, DollarSign, ShoppingBag, CircleDollarSign, Ticket, UserPlus, Pause, Play, Ban, RotateCcw, Search, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

type ApiKey = { id: string; label: string; prefix: string; created_at: string; last_used_at: string | null };
type Sender = { id:string;label:string;provider_name:string;number:string|null;country_code:string;language:string;status:string;daily_limit:number;sends_paused:boolean;typing_enabled:boolean;typing_max_seconds:number;last_synced_at:string|null;last_error:string|null };
type MediaItem = {id:string;media_type:string;mimetype:string;size:number;original_name:string;duration_seconds:number|null;created_at:string;preview_url:string|null};
type MediaDiagnostic = {status:'ready'|'unavailable';cause?:string;message:string;bucket?:string;credential_kind?:string;project_host?:string};
type Customer={id:string;email:string;balance_cents:number;created_at:string;is_active:boolean;suspended_until:string|null;email_verified:boolean};
type SoldActivation={id:string;customer_email:string;phone:string;service:string;country:number;country_name:string;provider_cost_cents:number;charge_cents:number;status:string;cancellation_reason:string|null;created_at:string};
type DashboardMetrics={sales_count:number;gross_cents:number;net_cents:number;stock_whatsapp:number;stock_telegram:number;stock_available:boolean;tickets_open:number;tickets_closed:number;sales_by_day:Array<{date:string;sales:number;gross_cents:number;net_cents:number}>};
type CustomerDialog={action:'create'|'credit'|'suspend';customer?:Customer}|null;

export default function AdminPanel({ email, onSignOut }: { email: string; onSignOut: () => Promise<void> }) {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [newKey, setNewKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  useEffect(() => { const sync = () => { if (window.innerWidth <= 760) setSidebarCollapsed(false); }; sync(); window.addEventListener('resize', sync); return () => window.removeEventListener('resize', sync); }, []);
  const [tab,setTab]=useState<'dashboard'|'clients'|'senders'|'numbers'|'heating'|'tickets'|'api'|'media'>('dashboard');
  const [customers,setCustomers]=useState<Customer[]>([]); const [soldActivations,setSoldActivations]=useState<SoldActivation[]>([]); const [metrics,setMetrics]=useState<DashboardMetrics|null>(null); const [customerSearch,setCustomerSearch]=useState(''); const [customerDialog,setCustomerDialog]=useState<CustomerDialog>(null); const [customerEmail,setCustomerEmail]=useState(''); const [customerValue,setCustomerValue]=useState(''); const [suspendDays,setSuspendDays]=useState('7');
  const [senders,setSenders]=useState<Sender[]>([]);
  const [media,setMedia]=useState<MediaItem[]>([]);
  const [mediaDiagnostic,setMediaDiagnostic]=useState<MediaDiagnostic|null>(null);
  const [senderDialog,setSenderDialog]=useState<'import'|'create'|null>(null);
  const [senderName,setSenderName]=useState(''); const [senderLabel,setSenderLabel]=useState(''); const [senderCountry,setSenderCountry]=useState('BR'); const [senderLanguage,setSenderLanguage]=useState('pt-BR'); const [senderBrand,setSenderBrand]=useState('HotNumber'); const [senderLimit,setSenderLimit]=useState('50');
  const [qrData,setQrData]=useState(''); const [qrSenderId,setQrSenderId]=useState('');
  const baseUrl = 'https://www.hotnumbersms.shop/api/v1';

  const request = useCallback(async (path: string, init?: RequestInit) => {
    const response = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : data.error?.message || 'Não foi possível concluir a solicitação.');
    return data;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [result, senderResult, mediaResult, health, adminResult] = await Promise.all([
        request('/api/heating/muse-keys'),
        request('/api/heating/senders'),
        request('/api/heating/media'),
        fetch(`${baseUrl}/health`, { cache: 'no-store' }),
        request('/api/admin'),
      ]);
      setKeys(result.data || []);
      setSenders(senderResult.data || []);
      setMedia(mediaResult.data || []);
      setApiOnline(health.ok);
      setCustomers(adminResult.data||[]);
      setSoldActivations(adminResult.activations||[]);
      setMetrics(adminResult.metrics||null);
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

  async function addSender(event:React.FormEvent<HTMLFormElement>) { event.preventDefault(); if(!senderDialog)return;setBusy(true);setError('');try{const result=await request('/api/heating/senders',{method:'POST',body:JSON.stringify({action:senderDialog,provider_name:senderName.trim(),label:senderLabel.trim(),country_code:senderCountry,language:senderLanguage,brand:senderBrand,daily_limit:Number(senderLimit)})});await refresh();setSenderDialog(null);if(result.data?.qr_code){const value=String(result.data.qr_code);setQrData(value.startsWith('data:image')?value:await QRCode.toDataURL(value));setQrSenderId(result.data.id)}else if(senderDialog==='import')setError('Instância importada e conectada.');}catch(cause){setError(cause instanceof Error?cause.message:'Falha ao adicionar remetente.')}finally{setBusy(false)} }
  async function syncSender(id:string){try{await request(`/api/heating/senders/${id}`);await refresh()}catch(cause){setError(cause instanceof Error?cause.message:'Evolution indisponível; exibindo o último estado salvo.')}}
  async function updateSender(id:string,body:object){try{await request(`/api/heating/senders/${id}`,{method:'PATCH',body:JSON.stringify(body)});await refresh()}catch(cause){setError(cause instanceof Error?cause.message:'Falha ao atualizar remetente.')}}
  async function removeSender(id:string){if(!window.confirm('Remover apenas o registro do painel? A instância da Evolution será preservada.'))return;try{await request(`/api/heating/senders/${id}`,{method:'DELETE'});await refresh()}catch(cause){setError(cause instanceof Error?cause.message:'Falha ao remover registro.')}}
  async function reconnectSender(id:string){try{const result=await request(`/api/heating/senders/${id}`,{method:'POST',body:JSON.stringify({action:'reconnect'})});const value=result.data?.qr_code;if(value){setQrData(String(value).startsWith('data:image')?String(value):await QRCode.toDataURL(String(value)));setQrSenderId(id)}else setError('A Evolution não retornou QR Code. Atualize o status e tente novamente.')}catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível solicitar outro QR.')}}
  async function deleteMedia(id:string){if(!window.confirm('Apagar esta mídia da biblioteca? Mensagens enviadas preservam o histórico.'))return;try{await request(`/api/heating/media?id=${encodeURIComponent(id)}`,{method:'DELETE'});await refresh()}catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível apagar a mídia.')}}
  async function diagnoseMedia(){try{const result=await request('/api/heating/media/diagnostics',{method:'POST'});setMediaDiagnostic(result.data)}catch(cause){setMediaDiagnostic({status:'unavailable',message:cause instanceof Error?cause.message:'Falha ao consultar o diagnóstico.'})}}
  async function submitCustomerDialog(event:React.FormEvent<HTMLFormElement>){event.preventDefault();if(!customerDialog)return;setBusy(true);setError('');try{const body=customerDialog.action==='create'?{action:'create',email:customerEmail}:{action:customerDialog.action,user_id:customerDialog.customer?.id,...customerDialog.action==='credit'?{amount_brl:Number(customerValue)}:{days:Number(suspendDays)}};await request('/api/admin',{method:'POST',body:JSON.stringify(body)});setCustomerDialog(null);setCustomerEmail('');setCustomerValue('');await refresh()}catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível concluir a ação.')}finally{setBusy(false)}}
  async function customerAction(customer:Customer,action:'status'|'unsuspend'|'reset_password',isActive?:boolean){if(action==='status'&&!window.confirm(`${isActive?'Ativar':'Inativar'} a conta de ${customer.email}?`))return;if(action==='reset_password'&&!window.confirm(`Enviar um link seguro de redefinição de senha para ${customer.email}?`))return;setBusy(true);setError('');try{await request('/api/admin',{method:'POST',body:JSON.stringify({action,user_id:customer.id,...(action==='status'?{is_active:isActive}: {})})});await refresh()}catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível atualizar a conta.')}finally{setBusy(false)}}
  const formatMoney=(cents:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100);
  const formatSize=(bytes:number)=>bytes<1024*1024?`${(bytes/1024).toFixed(0)} KB`:`${(bytes/1024/1024).toFixed(1)} MB`;

  return <main className={sidebarCollapsed?"admin-console admin-console-collapsed":"admin-console"}>
    <aside className="admin-console-sidebar">
      <div className="admin-console-brand"><Image src={sidebarCollapsed?"/iconeoculto.png":"/logonovo.png"} alt="HotNumber" width={sidebarCollapsed?42:220} height={sidebarCollapsed?42:110} priority /><button type="button" className="admin-sidebar-toggle" onClick={()=>setSidebarCollapsed(value=>!value)} title={sidebarCollapsed?"Expandir menu":"Recolher menu"} aria-label={sidebarCollapsed?"Expandir menu":"Recolher menu"}>{sidebarCollapsed?<PanelLeftOpen size={17}/>:<PanelLeftClose size={17}/>}</button></div>
      <div className="admin-console-label">PAINEL ADMINISTRATIVO</div>
      <button type="button" className={'admin-console-nav '+(tab==='dashboard'?'active':'')} onClick={()=>setTab('dashboard')}><LayoutDashboard size={18} /> Dashboard</button>
      <button type="button" className={'admin-console-nav '+(tab==='clients'?'active':'')} onClick={()=>setTab('clients')}><Users size={18} /> Clientes</button>
      <button type="button" className={'admin-console-nav '+(tab==='senders'?'active':'')} onClick={()=>setTab('senders')}><Smartphone size={18} /> Remetentes</button>
      <button type="button" className={'admin-console-nav '+(tab==='numbers'?'active':'')} onClick={()=>setTab('numbers')}><ShoppingBag size={18} /> Números vendidos</button>
      <button type="button" className={'admin-console-nav '+(tab==='heating'?'active':'')} onClick={()=>setTab('heating')}><Activity size={18} /> Aquecimentos</button>
      <button type="button" className={'admin-console-nav '+(tab==='tickets'?'active':'')} onClick={()=>setTab('tickets')}><Ticket size={18} /> Tickets</button>
      <button type="button" className={'admin-console-nav '+(tab==='api'?'active':'')} onClick={()=>setTab('api')}><Code2 size={18} /> API</button>
      <button type="button" className={'admin-console-nav '+(tab==='media'?'active':'')} onClick={()=>setTab('media')}><ImageIcon size={18} /> Mídias</button>
      <div className="admin-console-account"><span>{email}</span><button type="button" onClick={() => void onSignOut()} aria-label="Sair"><LogOut size={17} /> Sair</button></div>
    </aside>
    <section className="admin-console-content">
      <header className="admin-console-header"><div><small>PAINEL ADMINISTRATIVO</small><h1>{tab==='dashboard'?'Dashboard':tab==='clients'?'Clientes':tab==='numbers'?'Números vendidos':tab==='tickets'?'Tickets':tab==='heating'?'Aquecimentos':tab==='api'?'API':tab==='senders'?'Remetentes':'Biblioteca de mídias'}</h1><p>{tab==='dashboard'?'Vendas, receita e disponibilidade da loja em um só lugar.':tab==='clients'?'Gerencie cadastros, saldo e acesso dos clientes.':tab==='numbers'?'Histórico de ativações, resultados e justificativas de cancelamento.':tab==='tickets'?'Atenda as solicitações enviadas pelos clientes.':tab==='heating'?'Acompanhe os planos e períodos de aquecimento.':tab==='api'?'Gerencie o acesso do Muse à API do HotNumber.':tab==='senders'?'Instâncias conectadas e remetentes disponíveis para a Muse.':'Arquivos privados enviados pela Muse, com prévia temporária e histórico preservado.'}</p></div>{tab==='api'&&<span className={'admin-api-status ' + (apiOnline ? 'online' : apiOnline === false ? 'offline' : '')}><i />{apiOnline === null ? 'Verificando API' : apiOnline ? 'API operacional' : 'API indisponível'}</span>}</header>
      {tab==='dashboard'&&metrics&&<>
        <div className="admin-dashboard-grid">
          <article className="admin-stat-card"><span><ShoppingBag size={18}/> VENDAS REALIZADAS</span><strong>{metrics.sales_count}</strong><small>Ativações não canceladas</small></article>
          <article className="admin-stat-card"><span><DollarSign size={18}/> VALOR BRUTO</span><strong>{formatMoney(metrics.gross_cents)}</strong><small>Total cobrado em ativações</small></article>
          <article className="admin-stat-card"><span><CircleDollarSign size={18}/> VALOR LÍQUIDO</span><strong>{formatMoney(metrics.net_cents)}</strong><small>Após custo do fornecedor</small></article>
          <article className="admin-stat-card"><span><Smartphone size={18}/> ESTOQUE WHATSAPP</span><strong>{metrics.stock_available?metrics.stock_whatsapp.toLocaleString('pt-BR'):'—'}</strong><small>{metrics.stock_available?'Números disponíveis agora':'Fornecedor indisponível'}</small></article>
          <article className="admin-stat-card"><span><Smartphone size={18}/> ESTOQUE TELEGRAM</span><strong>{metrics.stock_available?metrics.stock_telegram.toLocaleString('pt-BR'):'—'}</strong><small>{metrics.stock_available?'Números disponíveis agora':'Fornecedor indisponível'}</small></article>
          <article className="admin-stat-card"><span><Ticket size={18}/> CHAMADOS ABERTOS</span><strong>{metrics.tickets_open}</strong><small>Precisam de resposta do suporte</small></article>
          <article className="admin-stat-card"><span><Check size={18}/> CHAMADOS CONCLUÍDOS</span><strong>{metrics.tickets_closed}</strong><small>Encerrados pelo suporte</small></article>
        </div>
        <section className="admin-console-card admin-sales-report"><div className="admin-media-heading"><div><h2>Relatório de vendas</h2><p>Últimos 14 dias · valor líquido considera o custo registrado do fornecedor.</p></div><button type="button" onClick={()=>void refresh()}><RefreshCw size={15}/> Atualizar</button></div><div className="admin-sales-chart">{metrics.sales_by_day.map(day=>{const max=Math.max(1,...metrics.sales_by_day.map(item=>item.gross_cents));return <div className="admin-sales-day" key={day.date} title={`${new Date(day.date+'T12:00:00').toLocaleDateString('pt-BR')}: ${day.sales} venda(s), ${formatMoney(day.gross_cents)} bruto`}><div className="admin-sales-bar-wrap"><i style={{height:`${Math.max(3,day.gross_cents/max*100)}%`}}/></div><small>{new Date(day.date+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})}</small></div>})}</div></section>
      </>}
      {tab==='clients'&&<section className="admin-console-card admin-customers"><div className="admin-customers-head"><div><h2>Clientes e leads</h2><p>{customers.length} conta(s) listada(s)</p></div><div className="admin-customers-tools"><label><Search size={16}/><input value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)} placeholder="Buscar e-mail"/></label><button className="admin-api-create" onClick={()=>{setCustomerDialog({action:'create'});setCustomerEmail('')}}><UserPlus size={16}/> Criar usuário</button></div></div><div className="admin-customer-table"><div className="admin-customer-table-head"><span>CLIENTE</span><span>SALDO</span><span>STATUS</span><span>AÇÕES</span></div>{customers.filter(customer=>customer.email.toLowerCase().includes(customerSearch.trim().toLowerCase())).map(customer=>{const suspended=Boolean(customer.suspended_until&&new Date(customer.suspended_until)>new Date());return <article className="admin-customer-row" key={customer.id}><div><strong>{customer.email}</strong><small>Cadastro em {new Date(customer.created_at).toLocaleDateString('pt-BR')} · {customer.email_verified?'e-mail confirmado':'e-mail pendente'}</small></div><b>{formatMoney(customer.balance_cents)}</b><span className={'admin-customer-state '+(!customer.is_active?'inactive':suspended?'suspended':'active')}>{!customer.is_active?'Inativo':suspended?'Suspenso até '+new Date(customer.suspended_until!).toLocaleDateString('pt-BR'):'Ativo'}</span><div className="admin-customer-actions"><button title="Adicionar crédito" aria-label={`Adicionar crédito para ${customer.email}`} onClick={()=>{setCustomerDialog({action:'credit',customer});setCustomerValue('')}}><CircleDollarSign size={17}/></button><button title={customer.is_active?'Inativar conta':'Ativar conta'} aria-label={customer.is_active?'Inativar conta':'Ativar conta'} onClick={()=>void customerAction(customer,'status',!customer.is_active)}>{customer.is_active?<Ban size={16}/>:<Play size={16}/>}</button><button title={suspended?'Remover suspensão':'Suspender conta'} aria-label={suspended?'Remover suspensão':'Suspender conta'} onClick={()=>suspended?void customerAction(customer,'unsuspend'):setCustomerDialog({action:'suspend',customer})}>{suspended?<RotateCcw size={16}/>:<Pause size={16}/>}</button><button title="Enviar link para alterar senha" aria-label="Enviar link para alterar senha" onClick={()=>void customerAction(customer,'reset_password')}><KeyRound size={16}/></button></div></article>})}{customers.filter(customer=>customer.email.toLowerCase().includes(customerSearch.trim().toLowerCase())).length===0&&<div className="admin-key-empty">Nenhum cliente encontrado.</div>}</div></section>}
      {tab==='numbers'&&<section className="admin-console-card admin-customers"><div className="admin-customers-head"><div><h2>Histórico de números vendidos</h2><p>{soldActivations.length} ativação(ões) recentes</p></div><button className="admin-api-create" type="button" onClick={()=>void refresh()}><RefreshCw size={16}/> Atualizar</button></div><div className="admin-sold-list">{soldActivations.length?soldActivations.map(item=><article className="admin-sold-row" key={item.id}><div><strong>{item.customer_email}</strong><span>{item.service==='wa'?'WhatsApp':item.service==='tg'?'Telegram':item.service} · {item.country_name} · +{item.phone.replace(/\D/g,'')}</span><small>{new Date(item.created_at).toLocaleString('pt-BR')}</small></div><b>{formatMoney(item.charge_cents)}</b><span className={'admin-customer-state '+(item.status==='cancelled'?'inactive':item.status==='finished'?'active':'suspended')}>{item.status==='cancelled'?'Cancelado':item.status==='finished'?'Concluído':item.status==='received'?'Código recebido':'Ativo'}</span>{item.cancellation_reason&&<p><strong>Motivo:</strong> {item.cancellation_reason}</p>}</article>):<div className="admin-key-empty">Ainda não há ativações registradas.</div>}</div></section>}
      {tab==='heating'&&<HeatingPanel isAdmin initialPlan={undefined}/>}
      {tab==='tickets'&&<SupportPanel isAdmin/>}
      {tab==='media'&&<section className="admin-console-card"><div className="admin-media-heading"><div><h2>Mídias enviadas</h2><p>{media.length} arquivo(s) disponível(is) para o Muse reutilizar.</p></div><div className="admin-media-tools"><button type="button" onClick={()=>void diagnoseMedia()}><Activity size={15}/> Testar armazenamento</button><button type="button" onClick={()=>void refresh()}><RefreshCw size={15}/> Atualizar</button></div></div>{mediaDiagnostic&&<div className={'admin-media-diagnostic '+(mediaDiagnostic.status==='ready'?'ready':'unavailable')}><strong>{mediaDiagnostic.status==='ready'?'Storage conectado':'Storage indisponível'}</strong><span>{mediaDiagnostic.message}</span>{mediaDiagnostic.status==='ready'&&<small>{mediaDiagnostic.project_host} · bucket privado “{mediaDiagnostic.bucket}” · credencial {mediaDiagnostic.credential_kind}</small>}{mediaDiagnostic.status==='unavailable'&&mediaDiagnostic.cause&&<small>Código: {mediaDiagnostic.cause}</small>}</div>}{media.length? <div className="admin-media-grid">{media.map(item=><article className="admin-media-card" key={item.id}><div className="admin-media-preview">{item.preview_url&&item.media_type==='image'?<Image unoptimized width={200} height={135} src={item.preview_url} alt={item.original_name}/>:item.preview_url&&item.media_type==='video'?<video src={item.preview_url} controls preload="metadata"/>:item.preview_url&&item.media_type==='audio'?<audio src={item.preview_url} controls preload="metadata"/>:<ImageIcon size={27}/>}</div><div className="admin-media-meta"><strong title={item.original_name}>{item.original_name}</strong><span>{item.media_type.toUpperCase()} · {formatSize(item.size)}{item.duration_seconds?` · ${Math.round(item.duration_seconds)} s`:''}</span><small>{new Date(item.created_at).toLocaleString('pt-BR')}</small></div><div className="admin-media-actions">{item.preview_url&&<a href={item.preview_url} target="_blank" rel="noreferrer" title="Abrir prévia privada"><Eye size={16}/></a>}<button type="button" onClick={()=>void deleteMedia(item.id)} title="Apagar mídia"><Trash2 size={16}/></button></div></article>)}</div>:<div className="admin-key-empty">Nenhuma mídia enviada pela Muse.</div>}</section>}
      {error && <div className="admin-console-error" role="alert">{error}</div>}
      {tab==='senders'&&<section className="admin-console-card"><div className="admin-sender-actions"><button className="admin-api-create" onClick={()=>{setSenderDialog('import');setSenderName('');setSenderLabel('')}}><Plus size={16}/> Importar instância existente</button><button className="admin-api-create" onClick={()=>{setSenderDialog('create');setSenderName('');setSenderLabel('')}}><Plus size={16}/> Criar nova instância</button></div>{senders.length?senders.map(s=><div className="admin-sender-row" key={s.id}><div className="admin-sender-details"><strong>{s.label} · {s.provider_name}</strong><code>{s.number?`${s.number.slice(0,4)}••••${s.number.slice(-3)}`:'Número não informado'} · {s.country_code} · {s.language} · limite {s.daily_limit}/dia</code><small><b className={'sender-state '+(s.status==='connected'?'connected':'')}>{s.status}</b> · sincronizado {s.last_synced_at?new Date(s.last_synced_at).toLocaleString('pt-BR'):'ainda não'}{s.last_error?' · DESATUALIZADO: '+s.last_error:''}</small><div className="admin-typing-settings"><label><input type="checkbox" checked={s.typing_enabled} onChange={event=>void updateSender(s.id,{typing_enabled:event.target.checked})}/> Mostrar “escrevendo…”</label><label>Máximo<select aria-label={`Tempo máximo de digitação para ${s.label}`} value={s.typing_max_seconds} onChange={event=>void updateSender(s.id,{typing_max_seconds:Number(event.target.value)})}>{Array.from({length:9},(_,index)=>index+2).map(seconds=><option key={seconds} value={seconds}>{seconds} s</option>)}</select></label></div></div><div className="admin-sender-buttons"><button title="Atualizar status" onClick={()=>void syncSender(s.id)}><RefreshCw size={16}/></button>{s.status!=='connected'&&<button title="Mostrar QR novamente" onClick={()=>void reconnectSender(s.id)}>QR</button>}<button title={s.sends_paused?'Ativar remetente':'Desativar remetente'} onClick={()=>void updateSender(s.id,{sends_paused:!s.sends_paused})}>{s.sends_paused?'Ativar':'Desativar'}</button><button title="Remover somente do painel" onClick={()=>void removeSender(s.id)}><Trash2 size={16}/></button></div></div>):<div className="admin-key-empty">Nenhum remetente cadastrado. Importe a instância Evolution já conectada.</div>}</section>}
      {senderDialog&&<div className="admin-modal-backdrop"><form className="admin-modal" onSubmit={addSender}><button type="button" className="admin-modal-close" onClick={()=>setSenderDialog(null)}>×</button><small>EVOLUTION API · REMETENTES</small><h2>{senderDialog==='import'?'Importar instância existente':'Criar nova instância'}</h2><p>{senderDialog==='import'?'Informe o nome exato da instância já conectada. A importação não recria nem desconecta o aparelho.':'A Evolution criará uma instância e o painel mostrará o QR para conectar.'}</p><label>Nome exato da instância<input required value={senderName} onChange={e=>setSenderName(e.target.value)} placeholder="Ex.: Saudação Musa"/></label><label>Rótulo interno<input required value={senderLabel} onChange={e=>setSenderLabel(e.target.value)} placeholder="Nome para identificar no painel"/></label><div className="admin-modal-row"><label>País<input required maxLength={2} value={senderCountry} onChange={e=>setSenderCountry(e.target.value.toUpperCase())}/></label><label>Idioma<input required value={senderLanguage} onChange={e=>setSenderLanguage(e.target.value)}/></label></div><div className="admin-modal-row"><label>Marca<input required value={senderBrand} onChange={e=>setSenderBrand(e.target.value)}/></label><label>Limite diário<input required type="number" min="1" max="10000" value={senderLimit} onChange={e=>setSenderLimit(e.target.value)}/></label></div><div className="admin-modal-actions"><button type="button" onClick={()=>setSenderDialog(null)}>Cancelar</button><button className="admin-api-create" disabled={busy}>{busy?'Consultando…':senderDialog==='import'?'Verificar e importar':'Criar e gerar QR'}</button></div></form></div>}
      {qrData&&<div className="admin-modal-backdrop"><section className="admin-modal admin-qr-modal"><button type="button" className="admin-modal-close" onClick={()=>{setQrData('');setQrSenderId('')}}>×</button><small>VINCULAR WHATSAPP</small><h2>Escaneie o QR Code</h2><p>No celular, abra WhatsApp → Aparelhos conectados → Conectar aparelho.</p><img src={qrData} alt="QR Code para conectar remetente"/><button className="admin-api-create" onClick={()=>void syncSender(qrSenderId)}>Verificar conexão</button></section></div>}
      {customerDialog&&<div className="admin-modal-backdrop"><form className="admin-modal admin-customer-dialog" onSubmit={submitCustomerDialog}><button type="button" className="admin-modal-close" onClick={()=>setCustomerDialog(null)} aria-label="Fechar">×</button><small>GESTÃO DE CLIENTES</small><h2>{customerDialog.action==='create'?'Criar usuário':customerDialog.action==='credit'?'Adicionar crédito':'Suspender cliente'}</h2><p>{customerDialog.action==='create'?'Vamos criar a conta e enviar ao cliente um link seguro para definir a senha.':customerDialog.action==='credit'?`O crédito será adicionado ao saldo de ${customerDialog.customer?.email}.`:`O acesso será bloqueado pelo período escolhido.`}</p>{customerDialog.action==='create'?<label>E-mail do cliente<input type="email" required autoComplete="email" value={customerEmail} onChange={e=>setCustomerEmail(e.target.value)} placeholder="cliente@exemplo.com"/></label>:customerDialog.action==='credit'?<label>Valor do crédito em reais<input type="number" required min="0.01" max="100000" step="0.01" inputMode="decimal" value={customerValue} onChange={e=>setCustomerValue(e.target.value)} placeholder="0,00"/></label>:<label>Suspender por quantos dias?<input type="number" required min="1" max="365" value={suspendDays} onChange={e=>setSuspendDays(e.target.value)}/></label>}<div className="admin-modal-actions"><button type="button" onClick={()=>setCustomerDialog(null)}>Fechar</button><button className="admin-api-create" disabled={busy}>{busy?'Salvando…':customerDialog.action==='create'?'Criar e enviar link':customerDialog.action==='credit'?'Adicionar crédito':'Suspender'}</button></div></form></div>}
      {tab==='api'&&<>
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
      </>}
    </section>
  </main>;
}
