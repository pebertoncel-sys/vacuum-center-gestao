// Interruptor animado do tema da Vacuum Center: claro ↔ escuro.
import { useRef } from 'react';
import { Moon, Sun } from 'lucide-react';
import { trocarTema, useTema } from '@/lib/tema';

export function TemaToggle() {
  const tema = useTema();
  const escuro = tema === 'escuro';
  const botao = useRef<HTMLButtonElement>(null);
  const alternar = () => {
    const r = botao.current?.getBoundingClientRect();
    navigator.vibrate?.(8);
    trocarTema(escuro ? 'vacuum' : 'escuro', r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined);
  };
  const rotulo = escuro ? 'Modo escuro. Tocar para o modo claro' : 'Modo claro. Tocar para o modo escuro';
  return (
    <button ref={botao} type="button" role="switch" aria-checked={escuro} aria-label={rotulo} title={escuro ? 'Modo escuro' : 'Modo claro'}
      onClick={alternar} className={`tema-toggle ${escuro ? 'is-escuro' : ''}`}>
      <span className="tema-toggle-fundo" aria-hidden>
        <Sun className="tema-toggle-sol" />
        <Moon className="tema-toggle-lua" />
      </span>
      <span className="tema-toggle-bola" aria-hidden>
        <Sun className="tema-toggle-icone-sol" />
        <Moon className="tema-toggle-icone-lua" />
      </span>
    </button>
  );
}
