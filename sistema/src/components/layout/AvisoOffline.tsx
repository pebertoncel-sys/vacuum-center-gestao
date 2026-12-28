import { useEffect, useRef, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { estaSemConexao } from '@/lib/offline';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

/** Uma vez por abertura do app (ou nova entrada): avisa que o banco está fora do ar e que quem está conectado tem prioridade. */
export function AvisoOffline() {
  const { semBanco } = useAuth();
  const [aberto, setAberto] = useState(false);
  const jaAvisou = useRef(false);
  useEffect(() => {
    const avisar = () => { if (!jaAvisou.current) { jaAvisou.current = true; setAberto(true); } };
    if (semBanco || estaSemConexao()) avisar();
    window.addEventListener('vc-sem-conexao', avisar); window.addEventListener('offline', avisar);
    return () => { window.removeEventListener('vc-sem-conexao', avisar); window.removeEventListener('offline', avisar); };
  }, [semBanco]);
  if (!aberto) return null;
  return (
    <Modal open onClose={() => setAberto(false)} title="Banco de dados fora do ar" footer={<Button onClick={() => setAberto(false)}>Entendi</Button>}>
      <div className="flex gap-3 text-sm leading-6 text-steel-700">
        <CloudOff className="mt-1 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
        <div className="space-y-3">
          <p>Você está vendo os dados guardados neste aparelho. Pode continuar trabalhando: o que lançar é enviado quando a conexão voltar.</p>
          <p><b>O que você mudar agora pode não bater com o sistema depois.</b> As máquinas conectadas ao banco sempre têm prioridade. Entre dois aparelhos sem conexão, vale o do responsável pelo setor.</p>
          <p>Se algo seu não for aceito, o app mostra o que foi e o motivo.</p>
        </div>
      </div>
    </Modal>
  );
}
