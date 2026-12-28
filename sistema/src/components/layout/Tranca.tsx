import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Fingerprint, LockKeyhole } from 'lucide-react';
import { quemEstaDentro, useAuth } from '@/auth/AuthProvider';
import { biometriaAberta, cadastrarBiometria, cancelarBiometria, conferirBiometria, FIM_BIOMETRIA, situacaoBiometria, type SituacaoBiometria } from '@/lib/biometria';
import { ativarBiometria, conferirPin, contasSalvas, entraDireto } from '@/lib/entradaOffline';
import { Alert } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { Brand } from './Brand';
import { AvisoSemBiometria, iniciais } from './ContaSalva';

/**
 * Conta com PIN ou biometria: o app abre trancado e tranca de novo depois de 5 minutos fora da tela
 * (outro app ou tela apagada). Voltando antes disso, continua aberto.
 * O que a pessoa estava fazendo continua aberto por baixo (escondido, inclusive as janelas).
 */
export const TOLERANCIA = 5 * 60_000;
const SAIU = 'vc-saiu';   // só nesta janela: fechar o app de vez apaga
/** Voltou antes de 5 minutos? (relógio atrasado não vale) */
export function dentroDaTolerancia(id: string, agora = Date.now()): boolean {
  try { const v = JSON.parse(sessionStorage.getItem(SAIU) ?? 'null'); const fora = agora - v.em; return v.id === id && fora >= 0 && fora < TOLERANCIA; } catch { return false; }
}

export function Tranca({ children }: { children: ReactNode }) {
  const { session, loading, signOut } = useAuth();
  const [trancada, setTrancada] = useState<string | null>(() => { const id = quemEstaDentro(); return id && entraDireto(id) && !dentroDaTolerancia(id) ? id : null; });
  // Na abertura nada do sistema é montado antes de destrancar.
  const jaAbriu = useRef(!trancada);
  const userId = session?.user.id ?? null;
  const quem = useRef<string | null>(null);
  quem.current = userId ?? (loading ? quemEstaDentro() : null);

  // Sem ninguém dentro não há o que trancar: a tela de entrada já pede PIN, biometria ou senha.
  useEffect(() => { if (!loading && !userId) { jaAbriu.current = true; setTrancada(null); } }, [loading, userId]);

  const presa = useRef(trancada);
  presa.current = trancada;
  useEffect(() => {
    const raiz = document.getElementById('root');
    let t = 0;
    const trancar = (id: string) => { sessionStorage.removeItem(SAIU); flushSync(() => setTrancada(id)); };
    const mudou = () => {
      const id = quem.current;
      window.clearTimeout(t);
      if (document.hidden) {
        if (presa.current || !id || !entraDireto(id)) return;
        try { sessionStorage.setItem(SAIU, JSON.stringify({ id, em: Date.now() })); } catch { /* sem espaço: tranca ao voltar */ }
        // Fora da tela o conteúdo some: não fica na miniatura dos apps nem pisca antes de trancar.
        if (raiz) raiz.style.visibility = 'hidden';
        t = window.setTimeout(() => trancar(id), TOLERANCIA);
      } else {
        if (!presa.current && id && entraDireto(id) && !dentroDaTolerancia(id)) trancar(id);
        if (raiz) raiz.style.visibility = '';
      }
    };
    document.addEventListener('visibilitychange', mudou);
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', mudou); if (raiz) raiz.style.visibility = ''; };
  }, []);

  useLayoutEffect(() => {
    const raiz = document.getElementById('root');
    if (!trancada || !raiz) return;
    const y = window.scrollY;
    raiz.style.display = 'none';
    return () => { raiz.style.display = ''; window.scrollTo(0, y); };
  }, [trancada]);

  const abrir = useCallback(() => { jaAbriu.current = true; setTrancada(null); }, []);
  const sair = useCallback((motivo: string, semSessao: boolean) => {
    // PIN bloqueado: apaga a sessão já, para recarregar o app não servir de atalho.
    if (semSessao) { localStorage.removeItem('vc-gestao-auth'); sessionStorage.removeItem('vc-sem-banco'); }
    void signOut(motivo).finally(abrir);
  }, [signOut, abrir]);

  return <>
    {/* O <span> evita que recuperacao.ts ache que a página voltou vazia e recarregue. */}
    {jaAbriu.current || !trancada ? children : <span hidden />}
    {trancada && createPortal(<TelaTrancada key={trancada} id={trancada} onAbrir={abrir} onSair={sair} />, document.body)}
  </>;
}

const NAO_QUER = 'vc-bio-nao';
const naoQuer = (): string[] => { try { const v = JSON.parse(localStorage.getItem(NAO_QUER) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

function TelaTrancada({ id, onAbrir, onSair }: { id: string; onAbrir: () => void; onSair: (motivo: string, semSessao: boolean) => void }) {
  const [conta, setConta] = useState(() => contasSalvas().find((c) => c.id === id) ?? null);
  const [pin, setPin] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [lendo, setLendo] = useState(false);   // o leitor aberto não trava o PIN
  const bio = conta?.bio ?? null;
  const [situacao, setSituacao] = useState<SituacaoBiometria | null>(null);
  useEffect(() => { void situacaoBiometria().then(setSituacao); }, []);

  // Conta só com PIN em aparelho com leitor: depois do PIN certo, oferece ligar a biometria.
  const [oferta, setOferta] = useState(false);
  useEffect(() => {
    if (!oferta) return;
    let t = 0;
    // Saiu do app com a oferta aberta: volta a pedir o PIN.
    const saiu = () => { if (document.hidden && !biometriaAberta()) { setOferta(false); setOcupado(false); } };
    const depois = () => { window.clearTimeout(t); t = window.setTimeout(saiu, 1000); };
    document.addEventListener('visibilitychange', saiu); window.addEventListener(FIM_BIOMETRIA, depois);
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', saiu); window.removeEventListener(FIM_BIOMETRIA, depois); };
  }, [oferta]);
  async function ligarBiometria() {
    if (!conta || lendo) return;
    setErro(null); setLendo(true);
    try { ativarBiometria(id, await cadastrarBiometria(conta)); setLendo(false); if (document.hidden) { setConta(contasSalvas().find((c) => c.id === id) ?? null); setOferta(false); setOcupado(false); } else onAbrir(); }
    catch { setLendo(false); setErro('A biometria não foi confirmada. Tente de novo ou toque em "Agora não".'); }
  }
  function recusarOferta() {
    cancelarBiometria();
    try { localStorage.setItem(NAO_QUER, JSON.stringify([...new Set([...naoQuer(), id])])); } catch { /* sem espaço */ }
    onAbrir();
  }

  const usarBiometria = useCallback(async (sozinha: boolean) => {
    if (!bio || biometriaAberta()) return;
    setErro(null); setLendo(true);
    const ok = await conferirBiometria(bio);
    setLendo(false);
    if (ok) onAbrir();
    else if (!sozinha) setErro('A biometria não foi confirmada. Tente de novo.');
  }, [bio, onAbrir]);

  // O leitor abre sozinho quando o app volta para a tela; se a pessoa cancelar, fica o botão.
  useEffect(() => {
    let t = 0, fim = 0;
    const pedir = () => {
      window.clearTimeout(t);
      if (!document.hidden && Date.now() - fim > 1500) t = window.setTimeout(() => { if (!document.hidden) void usarBiometria(true); }, 300);
    };
    const acabou = () => { fim = Date.now(); };
    pedir();
    document.addEventListener('visibilitychange', pedir); window.addEventListener(FIM_BIOMETRIA, acabou);
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', pedir); window.removeEventListener(FIM_BIOMETRIA, acabou); };
  }, [usarBiometria]);

  async function usarPin(valor: string) {
    if (ocupado) return;
    setErro(null); setOcupado(true);
    const r = await conferirPin(id, valor);
    setPin('');
    if (r === 'ok') {
      cancelarBiometria();
      if (!bio && !naoQuer().includes(id) && await situacaoBiometria() === 'ok' && !document.hidden) { setOcupado(false); setOferta(true); return; }
      if (document.hidden) { setOcupado(false); return; }
      onAbrir(); return;
    }
    if (r === 'bloqueado' && !entraDireto(id)) { onSair('PIN errado muitas vezes. Entre com a sua senha.', true); return; }
    setOcupado(false);
    if (r === 'bloqueado') { setConta(contasSalvas().find((c) => c.id === id) ?? null); setErro('PIN errado muitas vezes. Use a biometria.'); }
    else setErro('PIN incorreto.');
  }

  const nome = conta?.nome ?? conta?.email ?? '';
  return (
    <div role="dialog" aria-modal="true" aria-label="Aplicativo trancado" className="fixed inset-0 z-[100] overflow-y-auto bg-white px-6"
      style={{ paddingTop: 'max(32px, env(safe-area-inset-top))', paddingBottom: 'max(32px, env(safe-area-inset-bottom))' }}>
      <div className="mx-auto flex min-h-full w-full max-w-sm flex-col gap-8">
        <Brand />
        <form className="my-auto space-y-5" onSubmit={(e) => { e.preventDefault(); if (pin.length === 4) void usarPin(pin); }}>
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-steel-900 text-2xl font-semibold text-white">{iniciais(nome)}</span>
            <h1 className="text-lg font-semibold text-steel-900">{nome}</h1>
            <p className="flex items-center gap-1.5 text-sm text-steel-500"><LockKeyhole className="h-4 w-4" aria-hidden /> Aplicativo trancado</p>
          </div>
          {erro && <Alert tone="error">{erro}</Alert>}
          {oferta ? <>
            <p className="text-center text-sm text-steel-600">Quer abrir com a digital ou o rosto já cadastrado neste aparelho? O PIN continua valendo.</p>
            <Button className="w-full" loading={lendo} icon={<Fingerprint className="h-5 w-5" aria-hidden />} onClick={() => void ligarBiometria()}>Ativar biometria</Button>
            <Button variant="secondary" className="w-full" onClick={recusarOferta}>Agora não</Button>
          </> : <>
          {bio && <Button className="w-full" loading={lendo} icon={<Fingerprint className="h-5 w-5" aria-hidden />} onClick={() => void usarBiometria(false)}>Abrir com biometria</Button>}
          {conta?.temPin && <>
            <Field label={bio ? 'Ou use o PIN' : 'PIN de 4 números'}>
              <Input autoFocus={!bio} inputMode="numeric" autoComplete="off" maxLength={4} value={pin} disabled={ocupado} style={{ WebkitTextSecurity: 'disc' } as CSSProperties}
                onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setPin(v); if (v.length === 4) void usarPin(v); }} />
            </Field>
            <Button type="submit" variant={bio ? 'secondary' : 'primary'} className="w-full" loading={ocupado} disabled={pin.length !== 4}>Abrir com PIN</Button>
          </>}
          {!bio && situacao === 'ok' && !naoQuer().includes(id) && <p className="text-center text-sm text-steel-600">Depois do PIN você pode ativar a biometria.</p>}
          {!bio && <AvisoSemBiometria situacao={situacao} />}
          <button type="button" className="block w-full text-center text-sm font-medium text-steel-700 underline-offset-4 hover:underline"
            onClick={() => { cancelarBiometria(); onSair('Escolha a conta e entre com a senha, o PIN ou a biometria.', false); }}>Usar a senha ou outra conta</button>
          </>}
        </form>
      </div>
    </div>
  );
}
