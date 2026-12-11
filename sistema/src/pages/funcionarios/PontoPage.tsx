// Funcionários › Ponto: bater o ponto pelo QR code e, para Administração/TI, os QR codes e as horas de todos.
import { useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Tabs } from '@/components/ui/Data';
import { MeuPonto } from './ponto/MeuPonto';
import { PontoHoras } from './ponto/PontoHoras';
import { PontoQr } from './ponto/PontoQr';
import { PontoTotens } from './ponto/PontoTotens';

type Aba = 'horas' | 'qr' | 'totens' | 'meu';

export function PontoPage() {
  const { can } = useAuth();
  const gestor = can('timeclock.manage');
  const params = new URLSearchParams(window.location.search);
  const lerAoAbrir = params.get('ler') === '1';
  const [aba, setAba] = useState<Aba>(() => {
    const a = params.get('aba') as Aba | null;
    if (!gestor || lerAoAbrir) return 'meu';
    return a === 'qr' || a === 'meu' || a === 'totens' ? a : 'horas';
  });

  return (
    <>
      <PageHeader eyebrow="Funcionários" title="Ponto"
        description={gestor
          ? 'Registro de presença por QR code: entrada, intervalo e saída de cada funcionário, com horas trabalhadas, dias e faltas.'
          : 'Bata o ponto lendo o QR code da tela do ponto: entrada, intervalo, volta e saída.'} />
      {gestor && (
        <div className="mb-5">
          <Tabs value={aba} onChange={setAba} tabs={[
            { id: 'horas', label: 'Horas e faltas' },
            { id: 'qr', label: 'QR codes do ponto' },
            { id: 'totens', label: 'Totens' },
            { id: 'meu', label: 'Meu ponto' },
          ]} />
        </div>
      )}
      {aba === 'horas' && gestor && <PontoHoras />}
      {aba === 'qr' && gestor && <PontoQr />}
      {aba === 'totens' && gestor && <PontoTotens />}
      {(aba === 'meu' || !gestor) && <MeuPonto lerAoAbrir={lerAoAbrir} />}
    </>
  );
}
