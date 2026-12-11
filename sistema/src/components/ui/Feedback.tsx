import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react';

export function Spinner({ label = 'Carregando…', className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={clsx('flex items-center gap-2 text-sm text-steel-500', className)}>
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function FullPageSpinner({ label }: { label?: string }) {
  // Nunca fica esperando para sempre: se demorar, oferece recarregar
  const [demorou, setDemorou] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setDemorou(true), 10_000); return () => window.clearTimeout(t); }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4">
      <Spinner label={label} />
      {demorou && (
        <button type="button" onClick={() => window.location.reload()}
          className="vc-button rounded-lg bg-steel-800 px-5 py-2.5 text-sm font-semibold text-white">
          Está demorando? Recarregar
        </button>
      )}
    </div>
  );
}

type AlertTone = 'info' | 'success' | 'warning' | 'error';
const alertStyles: Record<AlertTone, { box: string; icon: ReactNode }> = {
  info: { box: 'border-sky-200 bg-sky-50 text-sky-900', icon: <Info className="h-4 w-4 text-sky-600" aria-hidden /> },
  success: {
    box: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />,
  },
  warning: {
    box: 'border-amber-200 bg-amber-50 text-amber-900',
    icon: <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden />,
  },
  error: { box: 'border-red-200 bg-red-50 text-red-900', icon: <XCircle className="h-4 w-4 text-red-600" aria-hidden /> },
};

export function Alert({ tone = 'info', title, children, className }: { tone?: AlertTone; title?: string; children?: ReactNode; className?: string }) {
  const s = alertStyles[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx('flex gap-3 rounded-md border px-4 py-3 text-sm', s.box, className)}
    >
      <span className="mt-0.5 shrink-0">{s.icon}</span>
      <div className="space-y-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <p className="font-medium text-steel-800">{title}</p>
      {description && <p className="max-w-md text-sm text-steel-500">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Estado padrão de carregamento/erro/vazio para consultas. */
export function QueryState({
  isLoading,
  error,
  isEmpty,
  emptyTitle = 'Nada por aqui ainda',
  emptyDescription,
  emptyAction,
  children,
}: {
  isLoading: boolean;
  error: unknown;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  children: ReactNode;
}) {
  if (isLoading) return <Spinner className="px-4 py-10" />;
  if (error)
    return (
      <div className="p-4">
        <Alert tone="error" title="Não foi possível carregar os dados">
          {error instanceof Error ? error.message : 'Tente novamente em instantes.'}
        </Alert>
      </div>
    );
  if (isEmpty) return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  return <>{children}</>;
}
