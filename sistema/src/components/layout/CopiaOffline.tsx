import { useEffect, useState } from 'react';
import { CheckCircle2, CloudDownload, TriangleAlert } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { estaSemConexao } from '@/lib/offline';
import { prepararCopia, situacaoCopia } from '@/lib/copiaOffline';
import { Card } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';

const INTERVALO = 15 * 60_000;
export const quandoFoi = (em: number) => new Date(em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function useSituacaoCopia() {
  const { access } = useAuth();
  const [, mudou] = useState(0);
  useEffect(() => {
    const f = () => mudou((n) => n + 1);
    window.addEventListener('vc-copia', f);
    return () => window.removeEventListener('vc-copia', f);
  }, []);
  return situacaoCopia(access?.profile.id ?? '-');
}

/** Mantém a cópia deste aparelho em dia: ao abrir, quando a conexão volta e a cada 15 minutos. */
export function useManterCopia() {
  const { access, semBanco } = useAuth();
  const id = access?.profile.id;
  useEffect(() => {
    if (!access || semBanco) return;
    const fazer = (idade = INTERVALO) => {
      const { em, dados, telas } = situacaoCopia(access.profile.id);
      if (!document.hidden && !(em && dados && telas && Date.now() - em < idade)) void prepararCopia(access);
    };
    const t = window.setTimeout(() => fazer(60_000), 4_000), i = window.setInterval(() => fazer(), 60_000);
    const volta = () => window.setTimeout(() => fazer(), 5_000);
    window.addEventListener('vc-com-conexao', volta);
    return () => { window.clearTimeout(t); window.clearInterval(i); window.removeEventListener('vc-com-conexao', volta); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, semBanco]);
}

/** Meu perfil: mostra se este aparelho está pronto para abrir sem conexão. */
export function CartaoCopiaOffline() {
  const { access } = useAuth();
  const c = useSituacaoCopia();
  const seguro = window.isSecureContext;
  const pronta = !!c.em && c.dados && c.telas;
  return (
    <Card title="Usar sem conexão">
      <div className="space-y-4 p-4 text-sm text-steel-700">
        {pronta ? (
          <p className="flex gap-2"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
            <span><b className="text-steel-900">Cópia pronta neste aparelho.</b> Atualizada em {quandoFoi(c.em!)}. O app abre e mostra esses dados mesmo com o banco desligado.</span></p>
        ) : (
          <p className="flex gap-2"><TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <span><b className="text-steel-900">{c.preparando ? 'Preparando a cópia…' : 'Este aparelho ainda não está pronto.'}</b>{' '}
              {!seguro ? 'Neste endereço o celular não consegue guardar o app. Abra pelo link seguro (https) e instale o app por ele.'
                : c.em && !c.telas ? 'Os dados foram guardados, mas faltam arquivos do app. Toque em atualizar com o banco no ar.'
                  : 'Deixe o app aberto por um minuto, com o banco no ar.'}</span></p>
        )}
        <p>O que você lançar sem conexão existe só neste aparelho até ser enviado. <b>Se o celular quebrar, for trocado, ou o app ou os dados dele forem apagados antes disso, esses lançamentos se perdem.</b></p>
        <Button variant="secondary" loading={c.preparando} disabled={!access || estaSemConexao()} icon={<CloudDownload className="h-4 w-4" aria-hidden />}
          onClick={() => { if (access) void prepararCopia(access); }}>Atualizar cópia agora</Button>
      </div>
    </Card>
  );
}
