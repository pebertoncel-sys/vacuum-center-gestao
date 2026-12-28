import { useEffect, useRef, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { estaSemConexao } from '@/lib/offline';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { quandoFoi, useSituacaoCopia } from './CopiaOffline';

/** Uma vez por abertura do app (ou nova entrada): avisa que o banco está fora do ar e que quem está conectado tem prioridade. */
export function AvisoOffline() {
  const { semBanco } = useAuth();
  const [aberto, setAberto] = useState(false);
  const jaAvisou = useRef(false);
  const { em } = useSituacaoCopia();
  useEffect(() => {
    const avisar = () => { if (!jaAvisou.current) { jaAvisou.current = true; setAberto(true); } };
    if (semBanco || estaSemConexao()) avisar();
    window.addEventListener('vc-sem-conexao', avisar); window.addEventListener('offline', avisar);
    return () => { window.removeEventListener('vc-sem-conexao', avisar); window.removeEventListener('offline', avisar); };
  }, [semBanco]);
  if (!aberto) return null;
  return (
    <Modal open onClose={() => setAberto(false)} title="Banco de dados fora do ar" footer={<Button onClick={() => setAberto(false)}>Estou ciente</Button>}>
      <div className="flex gap-3 text-sm leading-6 text-steel-700">
        <CloudOff className="mt-1 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
        <div className="space-y-3">
          <p>Você está usando a cópia guardada neste aparelho{em ? <>, de <b>{quandoFoi(em)}</b></> : null}. Pode continuar trabalhando: o que lançar é enviado quando a conexão voltar e o app estiver aberto.</p>
          <p><b>Os dados lançados agora podem ser perdidos.</b> Até serem enviados, eles existem só neste aparelho: somem se ele quebrar ou se o app ou os dados dele forem apagados.</p>
          <div>
            <p>Se outra pessoa mexer no mesmo dado enquanto você está sem conexão:</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>do <b>mesmo setor</b>: vale o de quem está conectado;</li>
              <li>de <b>setores diferentes</b>: vale o de quem é do setor, ou responsável, por aquele dado;</li>
              <li>se <b>ninguém mexeu</b>, o seu entra normalmente.</li>
            </ul>
          </div>
          <p>Se algo seu não for aceito, o app mostra o que foi e o motivo.</p>
        </div>
      </div>
    </Modal>
  );
}
