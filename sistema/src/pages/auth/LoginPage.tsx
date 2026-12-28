import { useRef, useState } from 'react';
import { Fingerprint, MonitorSmartphone } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { cancelarBiometria, conferirBiometria } from '@/lib/biometria';
import { conferirEntrada, conferirPin, contasSalvas, lembrarEntrada, type ContaSalva } from '@/lib/entradaOffline';
import { loginSchema } from '@/lib/validation';
import { useAuth } from '@/auth/AuthProvider';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { BrandEntrance } from '@/components/layout/BrandEntrance';
import { EscolherConta, iniciais } from '@/components/layout/ContaSalva';
import { Field, Input } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';

type FormData = z.infer<typeof loginSchema>;

function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('banned')) return 'Seu acesso está suspenso ou arquivado. Procure a administração.';
  if (m.includes('email not confirmed')) return 'E-mail ainda não confirmado.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  if (m.includes('fetch')) return 'Sem conexão com o servidor. Verifique sua internet.';
  return 'Não foi possível entrar. Tente novamente.';
}

export function LoginPage() {
  const { session, signOutReason, clearSignOutReason, entrarSemBanco, entrarDireto } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string; notice?: string } | null)?.from ?? '/';
  const notice = (location.state as { notice?: string } | null)?.notice;
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(loginSchema) });

  // Contas salvas neste aparelho: lista, depois biometria, PIN ou senha.
  const [contas, setContas] = useState(contasSalvas);
  const [passo, setPasso] = useState<'lista' | 'pin' | 'senha'>(() => (contasSalvas().length ? 'lista' : 'senha'));
  const [conta, setConta] = useState<ContaSalva | null>(null);
  const [pin, setPin] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [lendo, setLendo] = useState(false);   // o leitor aberto não trava o PIN

  const leitura = useRef(0);
  const largarLeitor = () => { leitura.current++; cancelarBiometria(); };
  async function escolher(c: ContaSalva) {
    setError(null); setConta(c); setPin('');
    setValue('email', c.email); setValue('password', '');
    if (!c.bio && !c.temPin) { setPasso('senha'); return; }
    setPasso('pin');
    if (c.bio) await entrarComBiometria(c);   // já abre o leitor, sem outro toque
  }
  async function entrar(c: ContaSalva) {
    setOcupado(true);
    try {
      if (await entrarDireto(c) === 'ok') { clearSignOutReason(); navigate(from, { replace: true }); return; }
      setPasso('senha');
      setError('Digite a senha só desta vez. Nas próximas, você entra direto.');
    } finally { setOcupado(false); }
  }
  async function entrarComBiometria(c: ContaSalva) {
    if (!c.bio || ocupado || lendo) return;
    const minha = ++leitura.current;
    setError(null); setLendo(true);
    const ok = await conferirBiometria(c.bio);
    setLendo(false);
    if (minha !== leitura.current) return;   // já usou o PIN, a senha ou outra conta
    if (ok) await entrar(c);
    else setError(c.temPin ? 'A biometria não foi confirmada. Tente de novo ou use o PIN.' : 'A biometria não foi confirmada. Tente de novo ou use a senha.');
  }
  async function entrarComPin(valor: string) {
    if (!conta || ocupado) return;
    largarLeitor();
    setError(null); setOcupado(true);
    const r = await conferirPin(conta.id, valor);
    setOcupado(false); setPin('');
    if (r === 'ok') { await entrar(conta); return; }
    if (r === 'errado') { setError('PIN incorreto.'); return; }
    const lista = contasSalvas(), atual = lista.find((x) => x.id === conta.id) ?? null;
    setContas(lista); setConta(atual); setPasso(atual?.bio ? 'pin' : 'senha');
    setError(`PIN errado muitas vezes. Entre com a ${atual?.bio ? 'biometria ou a ' : ''}senha.`);
  }
  const voltarLista = () => { largarLeitor(); setError(null); setConta(null); setValue('email', ''); setPasso('lista'); };

  if (session) return <Navigate to={from} replace />;

  const onSubmit = async (data: FormData) => {
    setError(null);
    clearSignOutReason();
    const { data: entrou, error: authError } = await supabase.auth.signInWithPassword(data);
    if (authError) {
      // Banco fora do ar: confere a senha com a impressão guardada neste aparelho e entra com os dados dele.
      if (isAuthRetryableFetchError(authError)) {
        const pessoa = await conferirEntrada(data.email, data.password);
        if (pessoa && pessoa !== 'sem-registro') {
          entrarSemBanco(pessoa, data.password);
          navigate(from, { replace: true });
          return;
        }
        setError(pessoa === 'sem-registro'
          ? 'O banco de dados está fora do ar agora. Para entrar mesmo assim, esta conta precisa ter entrado neste aparelho pelo menos uma vez com o banco no ar. Tente de novo em alguns minutos: o sistema religa o banco sozinho.'
          : 'E-mail ou senha incorretos.');
        return;
      }
      setError(translateAuthError(authError.message));
      return;
    }
    // Guarda a impressão da senha neste aparelho para poder entrar quando o banco estiver fora do ar.
    const u = entrou.user;
    if (u?.email) void lembrarEntrada({ id: u.id, email: u.email, nome: (u.user_metadata?.full_name as string | undefined) ?? null }, data.password).catch(() => {});
    navigate(from, { replace: true });
  };

  return (
    <BrandEntrance edition="login">{replay =>
    <AuthLayout title="Bem-vindo de volta." subtitle={passo === 'lista' && contas.length ? 'Escolha sua conta.' : 'Use seu e-mail para acessar o painel.'} replay={replay}>
      <div className="mb-5 space-y-5 empty:hidden">
        {signOutReason && <Alert tone="info">{signOutReason}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      {passo === 'lista' && contas.length > 0 ? (
        <EscolherConta contas={contas} ocupado={ocupado} onEscolher={(c) => void escolher(c)} onOutra={() => { setError(null); setPasso('senha'); }}
          onRemovida={() => { const r = contasSalvas(); setContas(r); if (!r.length) setPasso('senha'); }} />
      ) : passo === 'pin' && conta ? (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (pin.length === 4) void entrarComPin(pin); }}>
          <p className="flex items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-steel-900 text-lg font-semibold text-white">{iniciais(conta.nome ?? conta.email)}</span><b className="min-w-0 truncate">{conta.nome ?? conta.email}</b></p>
          {conta.bio && <Button className="w-full" loading={ocupado || lendo} icon={<Fingerprint className="h-5 w-5" aria-hidden />} onClick={() => void entrarComBiometria(conta)}>Entrar com biometria</Button>}
          {conta.temPin && <Field label={conta.bio ? 'Ou use o PIN' : 'PIN de 4 números'}>
            <Input autoFocus={!conta.bio} inputMode="numeric" autoComplete="off" maxLength={4} value={pin} disabled={ocupado} style={{ WebkitTextSecurity: 'disc' } as React.CSSProperties}
              onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setPin(v); if (v.length === 4) void entrarComPin(v); }} />
          </Field>}
          {conta.temPin && <Button type="submit" variant={conta.bio ? 'secondary' : 'primary'} className="w-full" loading={ocupado} disabled={pin.length !== 4}>Entrar com PIN</Button>}
          <div className="flex justify-between text-sm font-medium text-steel-700">
            <button type="button" className="underline-offset-4 hover:underline" onClick={voltarLista}>Trocar de conta</button>
            <button type="button" className="underline-offset-4 hover:underline" onClick={() => { largarLeitor(); setError(null); setPasso('senha'); }}>Usar a senha</button>
          </div>
        </form>
      ) : (
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {contas.length > 0 && <button type="button" className="text-sm font-medium text-steel-700 underline-offset-4 hover:underline" onClick={voltarLista}>Ver contas salvas</button>}

        <Field label="E-mail" error={errors.email?.message} required>
          <Input type="email" autoComplete="username" inputMode="email" placeholder="seu@email.com" {...register('email')} />
        </Field>

        <Field label="Senha" error={errors.password?.message} required>
          <PasswordInput autoComplete="current-password" {...register('password')} />
        </Field>

        <div className="flex justify-end">
          <Link to="/esqueci-senha" className="text-sm font-medium text-steel-700 underline-offset-4 hover:underline">
            Esqueci minha senha
          </Link>
        </div>

        <Button type="submit" className="w-full" loading={isSubmitting}>
          Acessar meu painel
        </Button>

        <Link to="/totem" className="vc-button flex h-11 w-full items-center justify-center gap-2 rounded-md border border-steel-300 bg-white px-4 text-sm font-medium text-steel-800 hover:bg-steel-50">
          <MonitorSmartphone className="h-4 w-4" aria-hidden /> Entrar como totem
        </Link>

        <p className="text-center text-xs text-steel-500">
          Não tem acesso? Solicite um convite à administração da Vacuum Center.
        </p>
      </form>
      )}
    </AuthLayout>}</BrandEntrance>
  );
}

