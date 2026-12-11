import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import clsx from 'clsx';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, ListFilter } from 'lucide-react';
import type { Tone } from '@/lib/labels';

const toneClass: Record<Tone, string> = {
  neutral: 'bg-steel-100 text-steel-700 ring-steel-200',
  info: 'bg-sky-50 text-sky-800 ring-sky-200',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200',
  danger: 'bg-red-50 text-red-800 ring-red-200',
  accent: 'bg-heat-50 text-heat-800 ring-heat-200',
};

const dotClass: Record<Tone, string> = {
  neutral: 'bg-steel-400',
  info: 'bg-sky-500',
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-red-500',
  accent: 'bg-heat-500',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', toneClass[tone])}>
      <span className={clsx('h-1.5 w-1.5 rounded-full', dotClass[tone])} aria-hidden />
      {children}
    </span>
  );
}

/** Badge a partir de um mapa de rótulos (ex.: PRODUCTION_STATUS). */
export function StatusBadge<K extends string>({ map, value }: { map: Record<K, { label: string; tone: Tone }>; value: K }) {
  const entry = map[value] ?? { label: value, tone: 'neutral' as Tone };
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}

export function Card({ title, actions, children, className, bodyClassName }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={clsx('card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-steel-100 px-4 py-3">
          {title && <h2 className="text-sm font-semibold text-steel-900">{title}</h2>}
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function StatCard({ label, value, hint, tone = 'neutral', icon, className, to, onClick, ativo }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; icon?: ReactNode; className?: string; to?: string; onClick?: () => void; ativo?: boolean }) {
  const corpo = (
    <>
      <span className={clsx('absolute inset-y-0 left-0 w-1', dotClass[tone])} aria-hidden />
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-steel-500">{label}</p>
        {icon && <span className="text-steel-400">{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-steel-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-steel-500">{hint}</p>}
      {to && <ChevronRight className="stat-seta absolute bottom-3 right-3 h-4 w-4 text-steel-300" aria-hidden />}
      {onClick && <ListFilter className={clsx('stat-seta absolute bottom-3 right-3 h-4 w-4', ativo ? 'text-heat-600' : 'text-steel-300')} aria-hidden />}
    </>
  );
  // Com "to", o quadro inteiro vira um atalho para a página daquele número.
  // Com "onClick", o quadro filtra a lista da própria tela (toque de novo para tirar o filtro)
  if (onClick) {
    const filtrar = (ev: ReactMouseEvent<HTMLButtonElement>) => {
      onClick();
      // No celular, desce até a lista para mostrar o resultado do filtro
      if (window.matchMedia('(max-width: 1023px)').matches) {
        const card = ev.currentTarget;
        window.setTimeout(() => {
          const lista = [...document.querySelectorAll('.responsive-table, [data-lista]')]
            .find((el) => card.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
          lista?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }
    };
    return <button type="button" onClick={filtrar} aria-pressed={!!ativo} title={ativo ? 'Filtro ligado: toque para tirar' : 'Toque para filtrar a lista'}
      className={clsx('card stat-card stat-link relative block w-full overflow-hidden p-4 text-left', ativo && 'stat-ativo', className)}>{corpo}</button>;
  }
  return to
    ? <Link to={to} className={clsx('card stat-card stat-link relative block overflow-hidden p-4', className)}>{corpo}</Link>
    : <div className={clsx('card stat-card relative overflow-hidden p-4', className)}>{corpo}</div>;
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="page-heading mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="page-eyebrow text-xs font-semibold uppercase tracking-[0.14em] text-heat-600">{eyebrow}</p>}
        <h1 className="mt-1 text-2xl font-semibold text-steel-900">{title}</h1>
        {description && <p className="page-desc mt-1 max-w-2xl text-sm text-steel-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Dá a cada célula o nome da sua coluna: no celular as linhas viram cartões "Coluna: valor". */
function rotularCelulas(table: HTMLTableElement) {
  const nomes: string[] = [];
  table.querySelectorAll('thead tr:first-child > th').forEach((th) => {
    const span = (th as HTMLTableCellElement).colSpan || 1;
    const texto = (th.textContent ?? '').trim();
    for (let i = 0; i < span; i++) nomes.push(texto);
  });
  table.querySelectorAll('tbody > tr').forEach((tr) => {
    let col = 0;
    Array.from(tr.children).forEach((td) => {
      const cel = td as HTMLTableCellElement;
      const nome = nomes[col] ?? '';
      if (cel.getAttribute('data-label') !== nome) cel.setAttribute('data-label', nome);
      if (cel.colSpan > 1 && !cel.hasAttribute('data-full')) cel.setAttribute('data-full', '');
      col += cel.colSpan || 1;
    });
    // Linha que abre algo (detalhe, histórico ou página): fica clicável por inteiro
    const abre = alvoDaLinha(tr as HTMLTableRowElement) !== null;
    if (abre !== tr.classList.contains('linha-clicavel')) tr.classList.toggle('linha-clicavel', abre);
  });
}

/** O que tocar na linha abre: data-href da linha, o botão marcado data-principal ou o primeiro link interno. */
function alvoDaLinha(tr: HTMLTableRowElement): string | HTMLElement | null {
  if (tr.dataset.href) return tr.dataset.href;
  const principal = tr.querySelector<HTMLElement>('[data-principal]:not(:disabled)');
  if (principal) return principal;
  return tr.querySelector<HTMLAnchorElement>('a[href^="/"]');
}

const INTERATIVO = 'a, button, input, select, textarea, label, summary, [role=button], [role=checkbox], [role=switch], [contenteditable]';

export function Table({ head, children, caption }: { head: ReactNode; children: ReactNode; caption?: string }) {
  const ref = useRef<HTMLTableElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    rotularCelulas(t);
    const obs = new MutationObserver(() => rotularCelulas(t));
    obs.observe(t, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, []);
  return (
    <div className="overflow-x-auto">
      <table ref={ref} className="responsive-table min-w-full divide-y divide-steel-100">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="bg-steel-50/60">
          <tr>{head}</tr>
        </thead>
        <tbody className="divide-y divide-steel-100" onClick={(e) => {
          const el = e.target as HTMLElement;
          if (el.closest(INTERATIVO) || window.getSelection()?.toString()) return; // botões e textos selecionados seguem normais
          const tr = el.closest('tr');
          const alvo = tr && alvoDaLinha(tr);
          if (!alvo) return;
          if (typeof alvo === 'string') navigate(alvo);
          else alvo.click();
        }}>{children}</tbody>
      </table>
    </div>
  );
}

export function ProgressBar({ value, max, label }: { value: number; max: number; label?: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div
        className="h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-steel-100"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? 'Progresso'}
      >
        <div className="h-full rounded-full bg-heat-500 transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-steel-500">{pct}%</span>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-steel-200"
      onScroll={(e) => { const el = e.currentTarget; el.classList.toggle('fim', el.scrollLeft + el.clientWidth >= el.scrollWidth - 4); }}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={(e) => { onChange(t.id); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }}
          className={clsx(
            '-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
            value === t.id ? 'border-heat-500 text-steel-900' : 'border-transparent text-steel-500 hover:text-steel-800',
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded bg-steel-100 px-1.5 text-xs text-steel-600">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function DescriptionList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-xs font-medium uppercase tracking-wide text-steel-500">{i.label}</dt>
          <dd className="mt-0.5 text-sm text-steel-900">{i.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

