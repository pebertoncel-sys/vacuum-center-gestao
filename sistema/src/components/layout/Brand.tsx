import clsx from 'clsx';
import { useTema } from '@/lib/tema';

const SENAI_NOME = 'Serviço Nacional de Aprendizagem Industrial';

/** Logo que acompanha o tema: Vacuum Center no claro, SENAI no escuro. */
export function MarcaLogo({ className, branca = false, comNome = false }: { className?: string; branca?: boolean; comNome?: boolean }) {
  const tema = useTema();
  if (tema === 'senai') {
    const img = <img src="/brand/senai.svg" alt="SENAI" width="573" height="140" className={clsx('logo-troca h-auto', className)} />;
    // No topo do celular o nome completo vai logo abaixo da logo, em duas linhas
    return comNome
      ? <span className="logo-troca flex flex-col items-start">{img}<span className="senai-nome mt-0.5 block max-w-[8.5rem] text-[7.5px] font-semibold uppercase leading-[1.15] tracking-[0.04em] text-white/85">{SENAI_NOME}</span></span>
      : img;
  }
  return <img src="/brand/vacuum-center.svg" alt="Vacuum Center" width="573" height="103" className={clsx('logo-troca h-auto', className, branca && 'brightness-0 invert')} />;
}

export function Brand({ dark = false }: { dark?: boolean }) {
  const tema = useTema();
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <MarcaLogo className="w-44" branca={dark} />
      <span className={clsx('text-[9px] font-semibold uppercase tracking-[0.26em]', dark ? 'text-blue-200' : 'text-steel-500',
        tema === 'senai' && 'max-w-44 !tracking-[0.06em] leading-snug !text-white/85')}>
        {tema === 'senai' ? SENAI_NOME : 'Gestão industrial integrada'}
      </span>
    </div>
  );
}
