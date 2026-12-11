// Pergunta de confirmação no visual do sistema (no lugar da janelinha cinza do navegador).
// Uso: const confirmar = useConfirmar(); if (await confirmar({ titulo, mensagem, botao: 'Excluir' })) { ... }
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';

export interface Pergunta {
  titulo: string;
  mensagem?: ReactNode;
  botao?: string;        // texto do botão de confirmar (padrão: "Confirmar")
  perigo?: boolean;      // botão vermelho (apagar, cancelar…). Padrão: true
  voltar?: string;       // texto do botão de desistir (padrão: "Voltar")
}

type Confirmar = (p: Pergunta) => Promise<boolean>;
const Ctx = createContext<Confirmar | null>(null);

export function ConfirmarProvider({ children }: { children: ReactNode }) {
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const resposta = useRef<(v: boolean) => void>();

  const confirmar = useCallback<Confirmar>((p) => {
    resposta.current?.(false);
    setPergunta(p);
    return new Promise<boolean>((r) => { resposta.current = r; });
  }, []);

  const fechar = (v: boolean) => {
    resposta.current?.(v);
    resposta.current = undefined;
    setPergunta(null);
  };

  const perigo = pergunta?.perigo ?? true;
  return (
    <Ctx.Provider value={confirmar}>
      {children}
      {pergunta && (
        <Modal open onClose={() => fechar(false)} title={pergunta.titulo}
          footer={<>
            <Button variant="secondary" onClick={() => fechar(false)}>{pergunta.voltar ?? 'Voltar'}</Button>
            <Button variant={perigo ? 'danger' : 'primary'} onClick={() => fechar(true)} autoFocus>{pergunta.botao ?? 'Confirmar'}</Button>
          </>}>
          <div className="flex gap-3">
            {perigo && <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600"><AlertTriangle className="h-5 w-5" aria-hidden /></span>}
            <div className="text-sm text-steel-600">{pergunta.mensagem ?? 'Deseja continuar?'}</div>
          </div>
        </Modal>
      )}
    </Ctx.Provider>
  );
}

export function useConfirmar(): Confirmar {
  const c = useContext(Ctx);
  if (!c) throw new Error('useConfirmar precisa do <ConfirmarProvider>');
  return c;
}
