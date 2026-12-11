// Se alguma tela der erro, mostra um aviso com "Recarregar" em vez de deixar a tela branca.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ehErroDeArquivo, recarregarUmaVez } from '@/lib/recuperacao';

export class ErroGeral extends Component<{ children: ReactNode; tela?: boolean }, { erro: Error | null }> {
  state = { erro: null as Error | null };

  static getDerivedStateFromError(erro: Error) {
    return { erro };
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error('Erro na tela:', erro, info.componentStack);
    // Arquivo de versão antiga: recarrega sozinho (uma vez)
    if (ehErroDeArquivo(erro)) recarregarUmaVez();
  }

  render() {
    if (!this.state.erro) return this.props.children;
    return (
      // tela: erro só dentro de uma tela (o menu e as barras continuam funcionando)
      <div className={this.props.tela ? 'flex items-center justify-center py-16' : 'flex min-h-screen items-center justify-center p-6'} style={this.props.tela ? undefined : { paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="card w-full max-w-sm p-6 text-center">
          <p className="text-lg font-semibold text-steel-900">{this.props.tela ? 'Esta tela não carregou direito' : 'Algo não carregou direito'}</p>
          <p className="mt-2 text-sm text-steel-500">
            Pode ter saído uma atualização do sistema enquanto o app estava aberto. Toque em recarregar para abrir a versão atual.
          </p>
          <button type="button" onClick={() => window.location.reload()}
            className="vc-button mt-5 w-full rounded-lg bg-steel-800 px-4 py-2.5 text-sm font-semibold text-white">
            Recarregar
          </button>
          <button type="button" onClick={() => { window.location.href = '/'; }}
            className="mt-2 w-full rounded-lg px-4 py-2 text-sm font-medium text-steel-600">
            Voltar ao Painel
          </button>
        </div>
      </div>
    );
  }
}
