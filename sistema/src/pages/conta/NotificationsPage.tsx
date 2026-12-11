import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCheck } from 'lucide-react';
import { formatDateTime, relativeFromNow } from '@/lib/format';
import { NOTIFICATION_CATEGORY } from '@/lib/labels';
import { useMarkRead, useNotifications } from '@/lib/notifications';
import { Card, PageHeader, StatusBadge, Tabs } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { QueryState } from '@/components/ui/Feedback';
import clsx from 'clsx';

export function NotificationsPage() {
  const notifications = useNotifications();
  const markRead = useMarkRead();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'unread' | 'all'>('unread');
  const all = notifications.data ?? [];
  const unread = all.filter((n) => !n.read_at).length;
  const rows = useMemo(() => all.filter((n) => tab === 'all' || !n.read_at), [all, tab]);

  return (
    <>
      <PageHeader
        eyebrow="Conta"
        title="Notificações"
        description="Avisos de estoque, requisições, pagamentos e administração gerados automaticamente pelo sistema."
        actions={<Button variant="secondary" icon={<CheckCheck className="h-4 w-4" aria-hidden />} disabled={!unread} loading={markRead.isPending} onClick={() => markRead.mutate('all')}>Marcar todas como lidas</Button>}
      />
      <Card>
        <div className="border-b border-steel-100 px-4 pt-3">
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'unread', label: 'Não lidas', count: unread }, { id: 'all', label: 'Todas' }]} />
        </div>
        <QueryState isLoading={notifications.isLoading} error={notifications.error} isEmpty={!rows.length} emptyTitle={tab === 'unread' ? 'Tudo em dia' : 'Nenhuma notificação'} emptyDescription="Avisaremos você quando houver uma atualização nos seus módulos.">
          <ul className="divide-y divide-steel-100">
            {rows.map((n) => (
              <li key={n.id} className={clsx('flex gap-4 px-4 py-3', !n.read_at && 'bg-heat-50/40', n.link && 'linha-clicavel')}
                onClick={(ev) => { if (!n.link || (ev.target as HTMLElement).closest('a, button')) return; if (!n.read_at) markRead.mutate([n.id]); navigate(n.link); }}>
                <span className={clsx('mt-2 h-2 w-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-heat-500')} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-steel-900">{n.title}</p>
                    <StatusBadge map={NOTIFICATION_CATEGORY} value={n.category} />
                  </div>
                  <p className="text-sm text-steel-600">{n.message}</p>
                  <p className="mt-1 text-xs text-steel-400" title={formatDateTime(n.created_at)}>{relativeFromNow(n.created_at)}</p>
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  {n.link && (
                    <Link to={n.link} onClick={() => !n.read_at && markRead.mutate([n.id])} className="rounded px-2 py-1 text-sm font-medium text-steel-700 hover:bg-steel-100">Abrir</Link>
                  )}
                  {!n.read_at && (
                    <Button size="sm" variant="ghost" onClick={() => markRead.mutate([n.id])}>Marcar lida</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </QueryState>
      </Card>
    </>
  );
}
