// Tela do totem de ponto: tablet fixo que só mostra os dois QR codes.
// Não usa conta de ninguém: o aparelho tem uma chave própria que só serve para isto.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MonitorX } from 'lucide-react';
import { esquecerChaveTotem, guardarChaveTotem, lerChaveTotem, useEnderecoPonto } from '@/lib/ponto';
import { Spinner } from '@/components/ui/Feedback';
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
  const [chave] = useState(chaveInicial);
  const codigos = useCodigos(chave ?? undefined);
  const { base } = useEnderecoPonto();
  const agora = useAgora();

  // Link de ativação aberto com esta tela já aberta: recarrega para usar a chave nova
  useEffect(() => {
    const f = () => { if (/VCT1-[0-9a-f]{64}/.test(window.location.hash)) window.location.reload(); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  useEffect(() => { const antes = document.title; document.title = 'Ponto — Vacuum Center'; return () => { document.title = antes; }; }, []);

  const desativado = codigos.error instanceof TotemDesativado;
  useEffect(() => { if (desativado) esquecerChaveTotem(); }, [desativado]);

  if (!chave || desativado) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#0b1226] p-8 text-center text-white">
        <MonitorX className="h-14 w-14 text-blue-300" aria-hidden />
        <h1 className="text-2xl font-semibold">{desativado ? 'Este totem foi desativado' : 'Este aparelho não é um totem de ponto'}</h1>
        <p className="max-w-md text-blue-100">
          Para ativar, a Administração ou a TI entram no sistema neste aparelho e vão em <b>Funcionários › Ponto › Totens</b>.
        </p>
        <Link to="/login" className="mt-2 rounded-lg bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20">Entrar no sistema</Link>
      </div>
    );
  }

  if (!codigos.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#0b1226] p-8 text-center text-white">
        {codigos.error
          ? <><h1 className="text-xl font-semibold">Sem conexão com o sistema</h1><p className="text-blue-100">Tentando de novo sozinho…</p></>
          : <Spinner label="Carregando o ponto…" className="text-white" />}
      </div>
    );
  }

  return (
    <TelaDoPonto codigos={codigos.data} agora={agora} link={(c) => `${base}/ponto/marcar?c=${c}`}
      rodape={<><br /><span className="text-xs text-blue-300/80">Totem: {(codigos.data as { nome?: string }).nome}{codigos.error ? ' · sem conexão, tentando de novo' : ''}</span></>} />
  );
}
