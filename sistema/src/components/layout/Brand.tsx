import clsx from 'clsx';
import { useTema } from '@/lib/tema';

/** Logo da Vacuum Center. No modo escuro (ou sobre fundo escuro) ela fica branca. */
export function MarcaLogo({ className, branca = false }: { className?: string; branca?: boolean }) {
  const escuro = useTema() === 'escuro';
  return <img src="/brand/vacuum-center.svg" alt="Vacuum Center" width="573" height="103" className={clsx('logo-troca h-auto', className, (branca || escuro) && 'brightness-0 invert')} />;
}

export function Brand({ dark = false }: { dark?: boolean }) {
  const escuro = useTema() === 'escuro';
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <MarcaLogo className="w-44" branca={dark} />
      <span className={clsx('text-[9px] font-semibold uppercase tracking-[0.26em]', dark || escuro ? 'text-blue-200' : 'text-steel-500')}>
        Gestão industrial integrada
      </span>
    </div>
  );
}
