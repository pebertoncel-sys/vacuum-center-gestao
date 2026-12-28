// Ponto eletrônico por QR code: tipos, textos e consultas.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { toIsoDate } from '@/lib/format';
import type { Tone } from '@/lib/labels';

export type TipoMarcacao = 'ENTRADA' | 'INICIO_INTERVALO' | 'FIM_INTERVALO' | 'SAIDA';
export type SituacaoDia = 'OK' | 'FALTA' | 'INCOMPLETO' | 'TRABALHANDO' | 'EM_INTERVALO' | 'PENDENTE' | 'FOLGA' | 'EXTRA';

export interface Marcacao {
  id: string;
  kind: TipoMarcacao;
  at: string;
  source: 'QR' | 'MANUAL' | 'NFC';
  original_at: string | null;
  original_kind: TipoMarcacao | null;
  note: string | null;
  anulada: boolean;
  void_reason: string | null;
}

export interface DiaPonto {
  employee_id: string;
  full_name: string;
  dia: string;
  esperado: boolean;
  minutos_esperados: number;
  minutos_trabalhados: number;
  minutos_intervalo: number;
  entrada: string | null;
  saida: string | null;
  situacao: SituacaoDia;
  marcacoes: Marcacao[];
}

export const TIPO_MARCACAO: Record<TipoMarcacao, { label: string; tone: Tone }> = {
  ENTRADA: { label: 'Entrada', tone: 'success' },
  INICIO_INTERVALO: { label: 'Início do intervalo', tone: 'warning' },
  FIM_INTERVALO: { label: 'Volta do intervalo', tone: 'info' },
  SAIDA: { label: 'Saída', tone: 'neutral' },
};

export const SITUACAO_DIA: Record<SituacaoDia, { label: string; tone: Tone }> = {
  OK: { label: 'Completo', tone: 'success' },
  FALTA: { label: 'Falta', tone: 'danger' },
  INCOMPLETO: { label: 'Faltou marcar', tone: 'warning' },
  TRABALHANDO: { label: 'Trabalhando', tone: 'info' },
  EM_INTERVALO: { label: 'Em intervalo', tone: 'warning' },
  PENDENTE: { label: 'Ainda não marcou', tone: 'neutral' },
  FOLGA: { label: 'Folga', tone: 'neutral' },
  EXTRA: { label: 'Dia extra', tone: 'accent' },
};

/** 125 → "2h05"; negativos com sinal (saldo). */
export function formatarMinutos(min: number, sinal = false): string {
  const neg = min < 0;
  const a = Math.abs(Math.round(min));
  const t = `${Math.floor(a / 60)}h${String(a % 60).padStart(2, '0')}`;
  return neg ? `−${t}` : sinal && a > 0 ? `+${t}` : t;
}

export const hora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';

export const diaSemana = (dia: string) => {
  const d = new Date(`${dia}T12:00:00`);
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
};

/** Pega o código do ponto de dentro do texto lido (link inteiro ou só o código). */
export function extrairCodigo(texto: string): string | null {
  return texto.match(/VCP1-[TI]-\d+-[0-9a-f]{20}|VCPN-[TI]-[0-9a-f]{12}-[0-9a-f]{20}/)?.[0] ?? null;
}

export interface ResultadoPonto { id: string; kind: TipoMarcacao; punched_at: string; nome: string }
/** Bate o ponto com o conteúdo cifrado da etiqueta NFC (o banco abre e confere). */
export async function registrarPontoCifrado(dados: string, serial: string | null): Promise<ResultadoPonto> {
  return unwrap(await supabase.rpc('registrar_ponto_nfc_cifrado', { p_dados: dados, p_serial: serial })) as ResultadoPonto;
}
export async function registrarPonto(codigo: string, peloAppNfc = false): Promise<ResultadoPonto> {
  if (codigo.startsWith('VCPN-')) {
    return unwrap(await supabase.rpc('registrar_ponto_nfc', { p_codigo: codigo, p_pelo_app: peloAppNfc })) as ResultadoPonto;
  }
  return unwrap(await supabase.rpc('registrar_ponto', { p_codigo: codigo })) as ResultadoPonto;
}

export function usePontoDias(inicio: string, fim: string, funcionario?: string | null, ativo = true) {
  return useQuery({
    queryKey: ['ponto-dias', inicio, fim, funcionario ?? 'todos'],
    enabled: ativo,
    refetchInterval: 60_000,
    queryFn: async () =>
      unwrap(await supabase.rpc('ponto_dias', { p_inicio: inicio, p_fim: fim, p_employee: funcionario || null })) as DiaPonto[],
  });
}

/** Totais de um funcionário no período. */
export function resumir(dias: DiaPonto[]) {
  const trabalhados = dias.filter((d) => d.marcacoes.some((m) => !m.anulada));
  const minutos = dias.reduce((s, d) => s + d.minutos_trabalhados, 0);
  const esperados = dias.filter((d) => d.situacao !== 'PENDENTE' && d.situacao !== 'TRABALHANDO' && d.situacao !== 'EM_INTERVALO')
    .reduce((s, d) => s + d.minutos_esperados, 0);
  const minutosFechados = dias.filter((d) => d.situacao !== 'PENDENTE' && d.situacao !== 'TRABALHANDO' && d.situacao !== 'EM_INTERVALO')
    .reduce((s, d) => s + d.minutos_trabalhados, 0);
  return {
    diasTrabalhados: trabalhados.length,
    faltas: dias.filter((d) => d.situacao === 'FALTA').length,
    incompletos: dias.filter((d) => d.situacao === 'INCOMPLETO').length,
    minutos,
    esperados,
    saldo: minutosFechados - esperados,
  };
}

/** Situação de agora a partir do dia de hoje. */
export function situacaoAgora(hoje?: DiaPonto) {
  const ativas = (hoje?.marcacoes ?? []).filter((m) => !m.anulada);
  const ultima = ativas[ativas.length - 1];
  if (!ultima || ultima.kind === 'SAIDA') return { estado: 'fora' as const, desde: ultima?.at ?? null };
  if (ultima.kind === 'INICIO_INTERVALO') return { estado: 'intervalo' as const, desde: ultima.at };
  return { estado: 'trabalhando' as const, desde: ultima.at };
}

/** Períodos prontos para os filtros. */
export function periodo(tipo: 'mes' | 'mes-passado' | 'semana' | 'hoje'): { inicio: string; fim: string } {
  const h = new Date();
  if (tipo === 'hoje') return { inicio: toIsoDate(h), fim: toIsoDate(h) };
  if (tipo === 'semana') {
    const i = new Date(h); i.setDate(h.getDate() - ((h.getDay() + 6) % 7));
    return { inicio: toIsoDate(i), fim: toIsoDate(h) };
  }
  if (tipo === 'mes-passado') {
    const i = new Date(h.getFullYear(), h.getMonth() - 1, 1);
    const f = new Date(h.getFullYear(), h.getMonth(), 0);
    return { inicio: toIsoDate(i), fim: toIsoDate(f) };
  }
  return { inicio: toIsoDate(new Date(h.getFullYear(), h.getMonth(), 1)), fim: toIsoDate(h) };
}

/** Endereço que vai dentro do QR: o link público (https) se houver; senão o endereço desta tela. */
export function useEnderecoPonto() {
  const proprio = window.location.protocol === 'https:' ? window.location.origin : null;
  const [base, setBase] = useState<string>(proprio ?? window.location.origin);
  const [publico, setPublico] = useState<boolean>(!!proprio);
  useEffect(() => {
    if (proprio || import.meta.env.MODE !== 'offline') return;
    let vivo = true;
    fetch('/__vc/link-app').then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (vivo && j?.publico) { setBase(j.publico); setPublico(true); } }).catch(() => {});
    return () => { vivo = false; };
  }, [proprio]);
  return { base, publico, local: /\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base) };
}

// ---- Totem de ponto (tablet fixo, sem login) ----
const CHAVE_TOTEM = 'vc-totem';
export const lerChaveTotem = () => { try { return localStorage.getItem(CHAVE_TOTEM); } catch { return null; } };
export const guardarChaveTotem = (c: string) => { try { localStorage.setItem(CHAVE_TOTEM, c); } catch { /* sem armazenamento */ } };
export const esquecerChaveTotem = () => { try { localStorage.removeItem(CHAVE_TOTEM); } catch { /* sem armazenamento */ } };
