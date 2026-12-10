import clsx from 'clsx';

export function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <img src="/brand/vacuum-center.svg" alt="Vacuum Center" width="573" height="103" className={clsx('h-auto w-44', dark && 'brightness-0 invert')} />
      <span className={clsx('text-[9px] font-semibold uppercase tracking-[0.26em]', dark ? 'text-blue-200' : 'text-steel-500')}>Gestão industrial integrada</span>
    </div>
  );
}

