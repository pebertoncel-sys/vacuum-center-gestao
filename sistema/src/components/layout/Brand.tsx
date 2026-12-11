import clsx from 'clsx';
import { useTema } from '@/lib/tema';

/** Logo que acompanha o tema: Vacuum Center no claro, SENAI no escuro. */
export function MarcaLogo({ className, branca = false }: { className?: string; branca?: boolean }) {
  const tema = useTema();
  return tema === 'senai'
    ? <img src="/brand/senai.svg" alt="SENAI" width="573" height="140" className={clsx('logo-troca h-auto', className)} />
    : <img src="/brand/vacuum-center.svg" alt="Vacuum Center" width="573" height="103" className={clsx('logo-troca h-auto', className, branca && 'brightness-0 invert')} />;
}

export function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <MarcaLogo className="w-44" branca={dark} />
      <span className={clsx('text-[9px] font-semibold uppercase tracking-[0.26em]', dark ? 'text-blue-200' : 'text-steel-500')}>Gestão industrial integrada</span>
    </div>
  );
}
