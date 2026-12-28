import { useEffect, useState } from 'react';
import { BadgeCheck, Fingerprint, KeyRound, X } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { contaSalva, entraDireto, esquecerEntrada, salvarConta, type ContaSalva as Conta } from '@/lib/entradaOffline';
import { cadastrarBiometria, situacaoBiometria, type SituacaoBiometria } from '@/lib/biometria';
import { limparDadosOffline } from '@/lib/offline';
import { ehIOS } from '@/lib/instalarApp';
import { AuthLayout } from './AuthLayout';
import { useLinkApp } from '@/components/ui/BaixarApp';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Data';
import { Field, Input } from '@/components/ui/Form';
import { useConfirmar } from '@/components/ui/Confirmar';
import { useToast } from '@/components/ui/Toast';

export const aparelhoMovel = () => ehIOS() || /android/i.test(navigator.userAgent);
export const iniciais = (nome: string) => nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';

/** Diz por que a biometria não aparece e o que fazer. */
export function AvisoSemBiometria({ situacao }: { situacao: SituacaoBiometria | null }) {
  const link = useLinkApp();
  if (!situacao || situacao === 'ok') return null;
  return (
    <div className="rounded-lg border border-steel-200 bg-steel-50 p-3 text-sm text-steel-700">
      {situacao === 'endereco' ? <>
        <p><b>Biometria indisponível neste endereço.</b> O celular só libera a digital ou o rosto pelo link seguro (https). {link ? 'Abra por ele, entre com a sua senha e instale o app de novo.' : 'Peça o link ao administrador.'}</p>
        {link && <a href={link} target="_blank" rel="noreferrer" className="mt-2 inline-block py-1 font-semibold text-steel-900 underline underline-offset-4">Abrir o link seguro</a>}
      </> : <p><b>Biometria não encontrada.</b> Cadastre a digital ou o rosto nas configurações do aparelho, feche o app e abra de novo.</p>}
    </div>
  );
}

/** Escolha entre biometria e PIN: a mesma no perfil e na tela obrigatória. */
function useSalvarConta(onSalva: () => void) {
  const { access } = useAuth();
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [situacao, setSituacao] = useState<SituacaoBiometria | null>(null);
  const [modo, setModo] = useState<'bio' | 'pin'>('pin');
  useEffect(() => { void situacaoBiometria().then((s) => { setSituacao(s); if (s === 'ok') setModo('bio'); }); }, []);
  const p = access!.profile;
  async function salvar() {
    // Na biometria o PIN é reserva (pode ficar vazio); no modo PIN ele é obrigatório.
    if (salvando) return;
    if (pin.length !== 4 && (modo === 'pin' || pin)) { setErro('O PIN tem 4 números.'); return; }
    const pessoa = { id: p.id, email: p.email, nome: p.full_name };
    setErro(null); setSalvando(true);
    let bio: string | undefined;
    if (modo === 'bio') {
      try { bio = await cadastrarBiometria(pessoa); }
      catch { setSalvando(false); setErro('A biometria não foi confirmada. Tente de novo ou escolha PIN.'); return; }
    }
    await salvarConta(pessoa, pin || undefined, bio);
    setSalvando(false);
    if (!entraDireto(p.id)) { setErro('Não foi possível guardar neste aparelho. Libere espaço e tente de novo.'); return; }
    toast.success('Conta salva neste aparelho.');
    onSalva();
  }
  const campos = (
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-lg border border-steel-200 p-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-steel-900 text-lg font-semibold text-white">{iniciais(p.full_name)}</span>
          <span className="min-w-0"><b className="block truncate text-steel-900">{p.full_name}</b><span className="block truncate text-sm text-steel-500">{p.email}</span></span>
        </div>
        <p className="text-sm text-steel-600">Sua conta aparece na tela de entrada, e você entra direto, mesmo com o banco de dados fora do ar. O app pede a biometria ou o PIN ao abrir e depois de 5 minutos fora dele (em outro app ou com a tela apagada).</p>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-steel-800">Como quer entrar?</legend>
          <div className="grid gap-2">
            {([['bio', 'Biometria do aparelho', 'Digital ou rosto já cadastrado', Fingerprint], ['pin', 'PIN', '4 números, só neste aparelho', KeyRound]] as const)
              .filter(([m]) => m !== 'bio' || situacao === 'ok').map(([m, nome, dica, Icone]) => (
                <label key={m} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${modo === m ? 'border-steel-900 bg-steel-50' : 'border-steel-200'}`}>
                  <input type="radio" name="modo-entrada" checked={modo === m} onChange={() => { setModo(m); setErro(null); }} />
                  <Icone className="h-5 w-5 shrink-0 text-steel-700" aria-hidden />
                  <span><b className="block text-sm text-steel-900">{nome}</b><span className="block text-xs text-steel-500">{dica}</span></span>
                </label>
              ))}
          </div>
        </fieldset>
        <AvisoSemBiometria situacao={situacao} />
        <Field label={modo === 'bio' ? 'PIN reserva (opcional)' : 'PIN de 4 números'} error={erro ?? undefined} hint={modo === 'bio' ? 'Para quando o leitor não reconhecer você.' : undefined}>
          <Input inputMode="numeric" autoComplete="off" maxLength={4} value={pin} style={{ WebkitTextSecurity: 'disc' } as React.CSSProperties}
            onChange={(e) => { setErro(null); setPin(e.target.value.replace(/\D/g, '')); }} />
        </Field>
      </div>
  );
  return { campos, salvar, salvando };
}

function JanelaSalvar({ onClose, onSalva }: { onClose: () => void; onSalva: () => void }) {
  const { campos, salvar, salvando } = useSalvarConta(onSalva);
  return (
    <Modal open onClose={onClose} title="Biometria ou PIN"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={() => void salvar()} loading={salvando}>Salvar</Button></>}>
      {campos}
    </Modal>
  );
}

/** Celular ou tablet sem biometria nem PIN nesta conta: precisa configurar antes de usar o sistema. */
export const faltaProteger = (id: string) => aparelhoMovel() && !entraDireto(id);

export function ProtegerAcesso({ onPronto }: { onPronto: () => void }) {
  const { signOut } = useAuth();
  const { campos, salvar, salvando } = useSalvarConta(onPronto);
  return (
    <AuthLayout title="Proteja seu acesso" subtitle="Para usar o sistema neste aparelho, configure a biometria ou um PIN.">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
        {campos}
        <Button type="submit" className="w-full" loading={salvando}>Salvar e continuar</Button>
        <Button variant="ghost" className="w-full" disabled={salvando} onClick={() => void signOut()}>Sair</Button>
      </form>
    </AuthLayout>
  );
}

/** Apaga deste aparelho a conta salva e os dados guardados dela. */
export async function removerConta(id: string) {
  esquecerEntrada(id);
  await limparDadosOffline(id);
}

/** Cartão do perfil: salvar, trocar o PIN ou remover a conta deste aparelho. */
export function CartaoContaSalva() {
  const { access, signOut } = useAuth();
  const confirmar = useConfirmar();
  const [aberta, setAberta] = useState(false);
  const id = access?.profile.id;
  if (!id) return null;
  const salva = contaSalva(id);
  return (
    <Card title="Conta salva neste aparelho">
      <div className="space-y-4 p-4">
        <p className="flex items-start gap-2 text-sm text-steel-600">{salva ? <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
          {salva ? 'Sua conta aparece na tela de entrada deste aparelho, mesmo com o banco fora do ar.' : 'Salve para entrar direto com biometria ou PIN, mesmo com o banco de dados fora do ar.'}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setAberta(true)}>{salva ? 'Biometria ou PIN' : 'Salvar conta'}</Button>
          {salva && <Button variant="secondary" onClick={async () => {
            if (!(await confirmar({ titulo: 'Remover a conta deste aparelho?', mensagem: 'Os dados guardados aqui são apagados e você sai do sistema. Para entrar de novo aqui, use a senha e configure a biometria ou o PIN. Nada muda no banco de dados.', botao: 'Remover e sair' }))) return;
            await removerConta(id); await signOut();
          }}>Remover</Button>}
        </div>
      </div>
      {aberta && <JanelaSalvar onClose={() => setAberta(false)} onSalva={() => setAberta(false)} />}
    </Card>
  );
}

/** Tela de entrada: "quem está usando?", com as contas salvas neste aparelho. */
export function EscolherConta({ contas, onEscolher, onOutra, onRemovida, ocupado }: {
  contas: Conta[]; onEscolher: (c: Conta) => void; onOutra: () => void; onRemovida: () => void; ocupado: boolean;
}) {
  const confirmar = useConfirmar();
  return (
    <div className="space-y-5">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Contas salvas neste aparelho">
        {contas.map((c) => (
          <li key={c.id} className="relative">
            <button type="button" disabled={ocupado} onClick={() => onEscolher(c)}
              className="flex w-full flex-col items-center gap-2 rounded-xl border border-steel-200 bg-white px-3 py-5 text-center hover:border-steel-400 disabled:opacity-60">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-steel-900 text-2xl font-semibold text-white">{iniciais(c.nome ?? c.email)}</span>
              <span className="w-full truncate text-sm font-semibold text-steel-900">{c.nome ?? c.email}</span>
            </button>
            <button type="button" aria-label={`Remover ${c.nome ?? c.email} deste aparelho`} className="absolute right-0 top-0 p-3 text-steel-500 hover:text-steel-800"
              onClick={async () => {
                if (!(await confirmar({ titulo: 'Remover esta conta do aparelho?', mensagem: 'Os dados guardados aqui são apagados. Nada muda no banco de dados.', botao: 'Remover' }))) return;
                await removerConta(c.id); onRemovida();
              }}><X className="h-4 w-4" aria-hidden /></button>
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="w-full" onClick={onOutra}>Entrar com outra conta</Button>
    </div>
  );
}
