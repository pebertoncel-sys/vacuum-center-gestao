import { type ReactNode } from 'react';
import { LockKeyhole } from 'lucide-react';
import { FolhaMarca } from '@/components/visual/FolhaMarca';
import { Brand } from './Brand';
import { ReplayOpening } from './BrandEntrance';

export function AuthLayout({ title, subtitle, children, replay }: { title: string; subtitle?: string; children: ReactNode; replay?: () => void }) {
  return <div className="grid min-h-screen bg-white lg:grid-cols-[5fr_7fr]" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
    <main className="flex flex-col justify-between gap-10 px-6 py-8 sm:px-[12%]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Brand />
        {replay && <ReplayOpening onClick={replay} />}
      </div>
      <div className="auth-form w-full max-w-md">
        <h1 className="text-4xl font-semibold tracking-[-.05em]">{title}</h1>
        {subtitle && <p className="mt-3 text-sm leading-6 text-steel-500">{subtitle}</p>}
        <div className="mt-8">{children}</div>
      </div>
      <p className="flex items-center gap-2 text-xs text-steel-500"><LockKeyhole size={15}/> Acesso por convite</p>
    </main>
    <aside className="order-first min-w-0 lg:order-none"><FolhaMarca className="folha-entrada" /></aside>
  </div>;
}
