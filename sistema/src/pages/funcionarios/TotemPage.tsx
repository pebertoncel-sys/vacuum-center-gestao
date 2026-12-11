// Tela do totem de ponto: tablet fixo que só mostra os dois QR codes.
// Não usa conta de ninguém: entra só com a senha do totem (definida pela Administração/TI)
// e recebe uma chave própria que só serve para mostrar os QR codes.
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { MonitorSmartphone } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { esquecerChaveTotem, guardarChaveTotem, lerChaveTotem, useEnderecoPonto } from '@/lib/ponto';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Field, Select } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Alert, Spinner } from '@/components/ui/Feedback';
import { TelaDoPonto, TotemDesativado, useAgora, useCodigos } from './ponto/PontoQr';

function chaveInicial() {
  const doLink = window.location.hash.match(/VCT1-[0-9a-f]{64}/)?.[0];
  if (doLink) {
    guardarChaveTotem(doLink);
    // tira a chave do endereço (não fica no histórico nem aparece na tela)
    window.history.replaceState(null, '', '/totem');
  }
  return doLink ?? lerChaveTotem();
}

export function TotemPage() {
  const [chave, setChave] = useState(chaveInicial);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const f = () => { if (/VCT1-[0-9a-f]{64}/.test(window.location.hash)) window.location.reload(); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  useEffect(() => { const antes = document.title; document.title = 'Ponto — Vacuum Center'; return () => { document.title = antes; }; }, []);

  if (!chave) return <EntrarComoTotem aviso={aviso} onEntrou={(c) => { guardarChaveTotem(c); setAviso(null); setChave(c); }} />;
  return (
    <TotemLigado key={chave} chave={chave} onSaiu={() => {
      esquecerChaveTotem();
      setAviso('Este totem saiu: a senha dele mudou ou ele foi desativado. Entre de novo com a senha do totem.');
      setChave(null);
    }} />
  );
}

function TotemLigado({ chave, onSaiu }: { chave: string; onSaiu: () => void }) {
  const codigos = useCodigos(chave);
  const { base } = useEnderecoPonto();
  const agora = useAgora();
  const saiu = codigos.error instanceof TotemDesativado;
  useEffect(() => { if (saiu) onSaiu(); }, [saiu, onSaiu]);

  if (!codigos.data || saiu) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#0b1226] p-8 text-center text-white">
        {codigos.error && !saiu
          ? <><h1 className="text-xl font-semibold">Sem conexão com o sistema</h1><p className="text-blue-100">Tentando de novo sozinho…</p>
              <p className="max-w-md text-sm text-blue-200/80">
                Confira se este aparelho está no Wi-Fi da empresa{location.hostname.endsWith('.ts.net') ? ' ou se o link pela internet do sistema continua ligado (Configurações › Rede e celulares)' : ' e se o computador do sistema está ligado'}.
              </p></>
          : <Spinner label="Carregando o ponto…" className="text-white" />}
      </div>
    );
  }
  return (
    <TelaDoPonto codigos={codigos.data} agora={agora} link={(c) => `${base}/ponto/marcar?c=${c}`}
      rodape={<><br /><span className="text-xs text-blue-300/80">Totem: {(codigos.data as { nome?: string }).nome}{codigos.error ? ' · sem conexão, tentando de novo' : ''}</span></>} />
  );
}

function EntrarComoTotem({ aviso, onEntrou }: { aviso: string | null; onEntrou: (chave: string) => void }) {
  const [totem, setTotem] = useState(() => { try { return localStorage.getItem('vc-totem-ultimo') ?? ''; } catch { return ''; } });
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);
  const lista = useQuery({
    queryKey: ['totens-para-entrar'],
    queryFn: async () => unwrap(await supabase.rpc('ponto_totens_para_entrar')) as { id: string; nome: string }[],
  });
  // Um só totem: já vem escolhido. Totem lembrado que sumiu: limpa a escolha.
  useEffect(() => {
    if (!lista.data) return;
    if (lista.data.length === 1) setTotem(lista.data[0].id);
    else if (totem && !lista.data.some((t) => t.id === totem)) setTotem('');
  }, [lista.data, totem]);

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    if (!totem) { setErro('Escolha qual totem é este aparelho.'); return; }
    if (!senha) { setErro('Digite a senha do totem.'); return; }
    setEntrando(true); setErro(null);
    try {
      // O tablet não pode ficar com a conta de ninguém aberta
      const { data } = await supabase.auth.getSession();
      if (data.session) await supabase.auth.signOut();
      const r = unwrap(await supabase.rpc('ponto_totem_entrar', { p_totem: totem, p_senha: senha })) as { chave?: string; erro?: string };
      if (!r.chave) { setErro(r.erro ?? 'Senha do totem incorreta.'); setSenha(''); void lista.refetch(); return; }
      try { localStorage.setItem('vc-totem-ultimo', totem); } catch { /* sem armazenamento */ }
      onEntrou(r.chave);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível entrar. Tente de novo.');
    } finally {
      setEntrando(false);
    }
  };

  return (
    <AuthLayout title="Entrar como totem" subtitle="Tablet fixo para bater o ponto. Escolha qual totem é este aparelho e digite a senha dele: não precisa de e-mail.">
      <form onSubmit={entrar} noValidate className="space-y-5">
        {aviso && <Alert tone="warning">{aviso}</Alert>}
        {erro && <Alert tone="error">{erro}</Alert>}
        <Field label="Qual totem?" required>
          {lista.isLoading ? <p className="py-2 text-sm text-steel-500">Carregando os totens…</p>
            : !lista.data?.length ? (
              <Alert tone="warning">Nenhum totem com senha ainda. A Administração ou a TI criam em Funcionários › Ponto › Totens (ou Configurações › Segurança).</Alert>
            ) : (
              <Select value={totem} onChange={(e) => { setTotem(e.target.value); setErro(null); }}>
                <option value="">Escolha o totem…</option>
                {lista.data.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
              </Select>
            )}
        </Field>
        <Field label="Senha do totem" required hint="Quem define a senha é a Administração ou a TI, em Funcionários › Ponto › Totens.">
          <PasswordInput autoComplete="off" value={senha} disabled={!lista.data?.length} onChange={(e) => setSenha(e.target.value)} />
        </Field>
        <Button type="submit" className="w-full" loading={entrando} icon={<MonitorSmartphone className="h-4 w-4" aria-hidden />}>
          Entrar como totem
        </Button>
        <p className="text-center text-sm text-steel-600">
          O totem só mostra os QR codes do ponto. <Link to="/login" className="font-medium text-steel-800 underline-offset-4 hover:underline">Entrar com e-mail</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
