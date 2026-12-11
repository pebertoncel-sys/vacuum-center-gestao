// Texto de busca de uma lista que também vem do endereço (?busca=…).
// Assim a busca rápida do topo consegue abrir a lista já filtrada, mesmo se a tela já estiver aberta.
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

export function useBuscaDaUrl(): [string, (v: string) => void] {
  const { search } = useLocation();
  const daUrl = new URLSearchParams(search).get('busca') ?? '';
  const [busca, setBusca] = useState(daUrl);
  useEffect(() => { if (daUrl) setBusca(daUrl); }, [daUrl]);
  return [busca, setBusca];
}
