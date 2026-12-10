// Interruptor animado do tema: Vacuum Center (claro, azul) ↔ SENAI (escuro, preto e vermelho).
import { useRef } from 'react';
import { Moon, Sun } from 'lucide-react';
import { trocarTema, useTema } from '@/lib/tema';

export function TemaToggle() {
  const tema = useTema();
  const escuro = tema === 'senai';
  const botao = useRef<HTMLButtonElement>(null);
  const alternar = () => {
    const r = botao.current?.getBoundingClientRect();
    navigator.vibrate?.(8);
    trocarTema(escuro ? 'vacuum' : 'senai', r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined);
  };
  const rotulo = escuro ? 'Tema SENAI (escuro). Tocar para o tema Vacuum Center (claro)' : 'Tema Vacuum Center (claro). Tocar para o tema SENAI (escuro)';
  return (
    <button ref={botao} type="button" role="switch" aria-checked={escuro} aria-label={rotulo} title={escuro ? 'Tema SENAI' : 'Tema Vacuum Center'}
      onClick={alternar} className={`tema-toggle ${escuro ? 'is-senai' : ''}`}>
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
