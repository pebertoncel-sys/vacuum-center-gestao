// Aberta pelo QR code do ponto (câmera do celular): registra a marcação e mostra o resultado grande.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
import { extrairCodigo, hora, registrarPonto, TIPO_MARCACAO, type ResultadoPonto } from '@/lib/ponto';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Feedback';

export function MarcarPontoPage() {
  const qc = useQueryClient();
  const feito = useRef(false);
  const [res, setRes] = useState<ResultadoPonto | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (feito.current) return;
    feito.current = true;
    const codigo = extrairCodigo(window.location.search);
    // tira o código do endereço: recarregar a página não marca de novo
    window.history.replaceState(window.history.state, '', '/ponto/marcar');
    if (!codigo) { setErro('Link do ponto incompleto. Leia de novo o QR code da tela do ponto.'); return; }
    registrarPonto(codigo)
      .then((r) => { setRes(r); navigator.vibrate?.([40, 60, 40]); void qc.invalidateQueries({ queryKey: ['ponto-dias'] }); })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : 'Não foi possível registrar o ponto.'));
  }, [qc]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-5 px-4 text-center">
      {!res && !erro && <Spinner label="Registrando o ponto…" />}
      {res && (
        <>
          <CheckCircle2 className="h-20 w-20 text-emerald-600" aria-hidden />
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-steel-500">Ponto registrado</p>
            <h1 className="mt-1 text-3xl font-semibold text-steel-900">{TIPO_MARCACAO[res.kind].label}</h1>
            <p className="mt-2 text-5xl font-semibold tabular-nums text-steel-900">{hora(res.punched_at)}</p>
            <p className="mt-3 text-steel-600">{res.nome}</p>
          </div>
        </>
      )}
      {erro && (
        <>
          <XCircle className="h-20 w-20 text-red-600" aria-hidden />
          <div>
            <h1 className="text-2xl font-semibold text-steel-900">Ponto não registrado</h1>
            <p className="mt-2 text-steel-600">{erro}</p>
          </div>
        </>
      )}
      {(res || erro) && (
        <Link to="/funcionarios/ponto" className="w-full sm:w-auto"><Button className="w-full">Ver meu ponto</Button></Link>
      )}
    </div>
  );
}
