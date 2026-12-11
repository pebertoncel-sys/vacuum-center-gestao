import {
  AlertTriangle, BadgeCheck, BarChart3, Boxes, Building2, Calculator, CalendarClock, Clock, ClipboardCheck, ClipboardList, Factory,
  Gauge, LayoutDashboard, ListChecks, MessagesSquare, Network, Package, Receipt, ScrollText, Settings, ShieldCheck, ShoppingCart,
  Users, Wallet, Wrench, type LucideIcon,
} from 'lucide-react';
import type { IconName } from '@/lib/navigation';

export const ICONS: Record<IconName, LucideIcon> = {
  dashboard: LayoutDashboard, factory: Factory, gauge: Gauge, boxes: Boxes, alert: AlertTriangle,
  wrench: Wrench, cart: ShoppingCart, users: Users, building: Building2, cog: Settings,
  calendar: CalendarClock, shield: ShieldCheck, scroll: ScrollText, package: Package,
  clipboard: ClipboardList, network: Network, badge: BadgeCheck, wallet: Wallet, receipt: Receipt,
  calculator: Calculator, chart: BarChart3, tasks: ListChecks, approve: ClipboardCheck, chat: MessagesSquare, clock: Clock,
};
