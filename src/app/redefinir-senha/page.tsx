'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from 'lucide-react';

export default function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => setToken(new URLSearchParams(window.location.search).get('token') || ''), []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) return setError('As senhas não conferem.');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível redefinir a senha.');
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível redefinir a senha.');
    } finally {
      setBusy(false);
    }
  };

  return <main className="auth reset-auth"><div className="reset-card">
    <div className="reset-logo"><Image src="/logotipo-oficial.png" alt="HotNumber — Números Aquecidos" width={280} height={140} priority/></div>
    {done ? <div className="reset-result"><div className="reset-success-icon"><ShieldCheck size={25}/></div><span className="auth-kicker">SENHA ATUALIZADA</span><h1>Tudo certo!</h1><p>Sua senha foi alterada. Agora você já pode entrar na sua conta.</p><Link className="primary full reset-login-link" href="/">Voltar para o login <span>→</span></Link></div> : <form onSubmit={submit}>
      <div className="auth-card-heading"><span className="auth-kicker">RECUPERAÇÃO DE CONTA</span><h1>Crie uma nova senha</h1><p>Escolha uma senha forte para proteger sua conta.</p></div>
      {!token&&<div className="error auth-error">O link não contém um token válido. Solicite outra recuperação de senha.</div>}
      <label htmlFor="reset-password">Nova senha</label><div className="auth-input-wrap"><LockKeyhole size={18}/><input id="reset-password" type={showPassword?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={72} autoComplete="new-password" placeholder="Use pelo menos 8 caracteres" required/><button type="button" className="password-toggle" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Ocultar senha':'Mostrar senha'}>{showPassword?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
      <label htmlFor="reset-confirm">Confirme a nova senha</label><div className="auth-input-wrap"><LockKeyhole size={18}/><input id="reset-confirm" type={showPassword?'text':'password'} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} minLength={8} maxLength={72} autoComplete="new-password" placeholder="Digite a senha novamente" required/></div>
      {error&&<div className="error auth-error" role="alert">{error}</div>}
      <button className="primary full auth-submit" type="submit" disabled={!token||busy||password.length<8||confirmPassword.length<8}>{busy?'Salvando…':'Salvar nova senha'} <span>→</span></button>
      <div className="auth-switch"><Link href="/">Voltar para entrar</Link></div>
      <div className="auth-safe"><ShieldCheck size={16}/> O link vale por 30 minutos e só pode ser usado uma vez</div>
    </form>}
  </div></main>;
}
