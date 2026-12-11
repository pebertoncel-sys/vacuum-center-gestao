// Horas, dias e faltas de todos os funcionários (Administração e TI), com correção de marcações.
import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Download } from 'lucide-react';
import { toIsoDate } from '@/lib/format';
import { downloadCsv, toCsv } from '@/lib/report';
import {
  formatarMinutos, hora, periodo, resumir, SITUACAO_DIA, situacaoAgora, TIPO_MARCACAO, usePontoDias,
  type DiaPonto, type Marcacao,
} from '@/lib/ponto';
import { Card, StatCard, StatusBadge, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { AdicionarModal, CorrigirModal, DiasTabela, FiltroPeriodo } from './PontoComum';

type Filtro = 'todos' | 'trabalhando' | 'faltas' | 'incompletos';

export function PontoHoras() {
  const [per, setPer] = useState(() => periodo('mes'));
  const [func, setFunc] = useState(() => new URLSearchParams(window.location.search).get('funcionario') ?? '');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [aberto, setAberto] = useState<string | null>(null);
  const dias = usePontoDias(per.inicio, per.fim, null);
  const hojeIso = toIsoDate(new Date());

  const porFunc = useMemo(() => {
    const m = new Map<string, DiaPonto[]>();
    for (const d of dias.data ?? []) m.set(d.employee_id, [...(m.get(d.employee_id) ?? []), d]);
    return [...m.entries()].map(([id, ds]) => ({
      id, nome: ds[0].full_name, dias: ds, total: resumir(ds), agora: situacaoAgora(ds.find((d) => d.dia === hojeIso)),
    }));
  }, [dias.data, hojeIso]);

  const nomes = useMemo(() => porFunc.map((f) => ({ id: f.id, nome: f.nome })), [porFunc]);
  const lista = porFunc
    .filter((f) => !func || f.id === func)
    .filter((f) => filtro === 'todos' || (filtro === 'trabalhando' && f.agora.estado !== 'fora')
      || (filtro === 'faltas' && f.total.faltas > 0) || (filtro === 'incompletos' && f.total.incompletos > 0));

  const trabalhando = porFunc.filter((f) => f.agora.estado === 'trabalhando').length;
  const intervalo = porFunc.filter((f) => f.agora.estado === 'intervalo').length;
  const faltas = porFunc.reduce((s, f) => s + f.total.faltas, 0);
  const incompletos = porFunc.reduce((s, f) => s + f.total.incompletos, 0);
  const alternar = (f: Filtro) => setFiltro((v) => (v === f ? 'todos' : f));

  const exportar = () => {
    const linhas = (dias.data ?? []).filter((d) => !func || d.employee_id === func).map((d) => ({
      funcionario: d.full_name, dia: d.dia,
      marcacoes: d.marcacoes.filter((m) => !m.anulada).map((m) => `${hora(m.at)} ${TIPO_MARCACAO[m.kind].label}`).join(' | '),
      trabalhado: (d.minutos_trabalhados / 60).toFixed(2), intervalo: (d.minutos_intervalo / 60).toFixed(2),
      previsto: (d.minutos_esperados / 60).toFixed(2), situacao: SITUACAO_DIA[d.situacao].label,
    }));
    downloadCsv(`ponto-${per.inicio}-a-${per.fim}.csv`, toCsv([
      { key: 'funcionario', label: 'Funcionário' }, { key: 'dia', label: 'Dia', kind: 'date' }, { key: 'marcacoes', label: 'Marcações' },
      { key: 'trabalhado', label: 'Horas trabalhadas', kind: 'number' }, { key: 'intervalo', label: 'Horas de intervalo', kind: 'number' },
      { key: 'previsto', label: 'Horas previstas', kind: 'number' }, { key: 'situacao', label: 'Situação' },
    ], linhas));
  };

  const selecionado = porFunc.find((f) => f.id === aberto);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Trabalhando agora" value={trabalhando} tone="success" hint={intervalo ? `${intervalo} em intervalo` : 'ninguém em intervalo'} onClick={() => alternar('trabalhando')} ativo={filtro === 'trabalhando'} />
        <StatCard label="Faltas no período" value={faltas} tone={faltas ? 'danger' : 'neutral'} onClick={() => alternar('faltas')} ativo={filtro === 'faltas'} />
        <StatCard label="Faltou marcar" value={incompletos} tone={incompletos ? 'warning' : 'neutral'} hint="dias sem saída ou sem volta" onClick={() => alternar('incompletos')} ativo={filtro === 'incompletos'} />
        <StatCard label="Horas no período" value={formatarMinutos(porFunc.reduce((s, f) => s + f.total.minutos, 0))} hint={`${porFunc.length} funcionário(s)`} />
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-steel-100 p-4">
          <FiltroPeriodo valor={per} onChange={setPer} />
          <label className="text-xs font-medium text-steel-600">Funcionário
            <Select className="mt-1 w-56" value={func} onChange={(e) => setFunc(e.target.value)}>
              <option value="">Todos</option>
              {nomes.map((n) => <option key={n.id} value={n.id}>{n.nome}</option>)}
            </Select>
          </label>
          <Button variant="secondary" className="ml-auto" icon={<Download className="h-4 w-4" aria-hidden />} onClick={exportar} disabled={!dias.data?.length}>Exportar planilha</Button>
        </div>
        <QueryState isLoading={dias.isLoading} error={dias.error} isEmpty={!lista.length} emptyTitle="Nenhum funcionário neste filtro">
          <Table caption="Horas por funcionário" head={<>
            <th className="th">Funcionário</th><th className="th">Agora</th><th className="th text-right">Dias trabalhados</th>
            <th className="th text-right">Faltas</th><th className="th text-right">Horas</th><th className="th text-right">Previsto</th>
            <th className="th text-right">Saldo</th><th className="th" />
          </>}>
            {lista.map((f) => (
              <tr key={f.id}>
                <td className="td font-medium">{f.nome}</td>
                <td className="td">
                  {f.agora.estado === 'fora'
                    ? <span className="text-steel-500">Fora</span>
                    : <span className={clsx('font-medium', f.agora.estado === 'trabalhando' ? 'text-emerald-700' : 'text-amber-700')}>
                        {f.agora.estado === 'trabalhando' ? 'Trabalhando' : 'Em intervalo'} desde {hora(f.agora.desde)}
                      </span>}
                </td>
                <td className="td text-right tabular-nums">{f.total.diasTrabalhados}</td>
                <td className={clsx('td text-right tabular-nums', f.total.faltas > 0 && 'font-semibold text-red-700')}>{f.total.faltas}
                  {f.total.incompletos > 0 && <span className="block text-xs font-normal text-amber-700">{f.total.incompletos} incompleto(s)</span>}</td>
                <td className="td text-right tabular-nums">{formatarMinutos(f.total.minutos)}</td>
                <td className="td text-right tabular-nums text-steel-600">{formatarMinutos(f.total.esperados)}</td>
                <td className={clsx('td text-right font-medium tabular-nums', f.total.saldo < 0 ? 'text-amber-700' : 'text-emerald-700')}>{formatarMinutos(f.total.saldo, true)}</td>
                <td className="td text-right"><Button size="sm" variant="secondary" data-principal onClick={() => setAberto(f.id)}>Ver dias</Button></td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>

      {selecionado && <DetalheFuncionario nome={selecionado.nome} id={selecionado.id} dias={selecionado.dias} onClose={() => setAberto(null)} />}
    </div>
  );
}

export function DetalheFuncionario({ id, nome, dias, onClose, diaInicial }: { id: string; nome: string; dias: DiaPonto[]; onClose: () => void; diaInicial?: string }) {
  const [corrigindo, setCorrigindo] = useState<Marcacao | null>(null);
  const [lancando, setLancando] = useState<string | null>(null);
  const t = resumir(dias);
  const ordenados = [...dias].reverse();
  // ao corrigir, a lista do período se atualiza sozinha; a marcação aberta vem da versão nova
  const marcacaoAtual = corrigindo && dias.flatMap((d) => d.marcacoes).find((m) => m.id === corrigindo.id);

  return (
    <Modal open onClose={onClose} size="lg" title={`Ponto de ${nome}`}
      description={`${t.diasTrabalhados} dia(s) trabalhado(s) · ${t.faltas} falta(s) · ${formatarMinutos(t.minutos)} trabalhadas · saldo ${formatarMinutos(t.saldo, true)}`}
      footer={<>
        <Button variant="secondary" className="mr-auto" onClick={() => setLancando(diaInicial ?? toIsoDate(new Date()))}>Lançar marcação</Button>
        <Button onClick={onClose}>Fechar</Button>
      </>}>
      <div className="space-y-3">
        <Alert tone="info">Toque numa marcação para corrigir o horário ou anular. Só dá para mudar dias que o funcionário <b>autorizou</b> (Ponto › Ajustes). A correção não muda o salário; o original e o motivo ficam guardados.</Alert>
        {ordenados.length
          ? <DiasTabela dias={ordenados} onMarcacao={(m) => setCorrigindo(m)} onAdicionar={(d) => setLancando(d.dia)} />
          : <p className="py-6 text-center text-sm text-steel-500">Nenhuma marcação no período.</p>}
        <p className="text-xs text-steel-500">
          Situações: {(['OK', 'FALTA', 'INCOMPLETO', 'EXTRA'] as const).map((s, i) => (
            <span key={s}>{i > 0 && ' · '}<StatusBadge map={SITUACAO_DIA} value={s} /></span>
          ))}. Faltas contam só nos dias da jornada cadastrada (padrão: segunda a sexta).
        </p>
      </div>
      {corrigindo && <CorrigirModal m={marcacaoAtual ?? corrigindo} nome={nome} onClose={() => setCorrigindo(null)} />}
      {lancando && <AdicionarModal funcionario={id} nome={nome} dia={lancando} onClose={() => setLancando(null)} />}
    </Modal>
  );
}

