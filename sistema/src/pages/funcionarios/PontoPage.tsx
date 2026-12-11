// Funcionários › Ponto: bater o ponto pelo QR code e, para Administração/TI, os QR codes e as horas de todos.
import { useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Tabs } from '@/components/ui/Data';
import { PontoMenu } from './ponto/PontoMenu';
import { PontoHoras } from './ponto/PontoHoras';
import { PontoQr } from './ponto/PontoQr';
import { PontoTotens } from './ponto/PontoTotens';
import { AjustesGestor, useAjustes } from './ponto/PontoAjustes';

type Aba = 'horas' | 'ajustes' | 'qr' | 'totens' | 'meu';

export function PontoPage() {
  const { can } = useAuth();
  const gestor = can('timeclock.manage');
  const params = new URLSearchParams(window.location.search);
  const lerAoAbrir = params.get('ler') === '1';
  const [aba, setAba] = useState<Aba>(() => {
    const a = params.get('aba') as Aba | null;
    if (!gestor || lerAoAbrir) return 'meu';
    return a === 'qr' || a === 'meu' || a === 'totens' || a === 'ajustes' ? a : 'horas';
  });
  const ajustes = useAjustes(null);
  const abertos = (ajustes.data ?? []).filter((x) => x.status === 'AUTORIZADO' && gestor).length;

  return (
    <>
      <PageHeader eyebrow="Funcionários" title="Ponto"
        description={gestor
          ? 'Registro de presença por QR code: entrada, intervalo e saída de cada funcionário, com horas trabalhadas, dias e faltas.'
          : 'Escolha o que quer fazer: entrada ou saída, intervalo ou consultar suas horas.'} />
      {gestor && (
        <div className="mb-5">
          <Tabs value={aba} onChange={setAba} tabs={[
            { id: 'horas', label: 'Horas e faltas' },
            { id: 'ajustes', label: 'Ajustes', count: abertos || undefined },
            { id: 'qr', label: 'QR codes do ponto' },
            { id: 'totens', label: 'Totens' },
            { id: 'meu', label: 'Meu ponto' },
          ]} />
        </div>
      )}
      {aba === 'horas' && gestor && <PontoHoras />}
      {aba === 'ajustes' && gestor && <AjustesGestor />}
      {aba === 'qr' && gestor && <PontoQr />}
      {aba === 'totens' && gestor && <PontoTotens />}
      {(aba === 'meu' || !gestor) && <PontoMenu />}
    </>
  );
}
