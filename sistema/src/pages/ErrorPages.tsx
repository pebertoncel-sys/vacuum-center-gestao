import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

export function ForbiddenPage() {
  return (
    <div className="card mx-auto mt-10 max-w-lg p-8 text-center">
      <ShieldAlert className="mx-auto h-10 w-10 text-heat-500" aria-hidden />
      <h1 className="mt-4 text-xl font-semibold">Acesso não permitido</h1>
      <p className="mt-2 text-sm text-steel-500">
        Seu perfil não tem permissão para este módulo. Se precisar dele, solicite à administração a revisão do seu acesso.
      </p>
      <Link to="/" className="alvo-toque mt-6 inline-block text-sm font-medium text-steel-800 hover:underline">
        Voltar ao início
      </Link>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="card mx-auto mt-10 max-w-lg p-8 text-center">
      <p className="font-mono text-sm text-heat-600">404</p>
      <h1 className="mt-2 text-xl font-semibold">Página não encontrada</h1>
      <p className="mt-2 text-sm text-steel-500">O endereço não existe ou foi movido.</p>
      <Link to="/" className="alvo-toque mt-6 inline-block text-sm font-medium text-steel-800 hover:underline">
        Voltar ao início
      </Link>
    </div>
  );
}
