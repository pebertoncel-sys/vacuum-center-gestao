import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';

/** Quantas mensagens ainda não foram lidas (contador do menu). */
export function useMensagensNaoLidas() {
  const { access } = useAuth();
  return useQuery({
    queryKey: ['conversas', 'nao-lidas'],
    enabled: !!access?.permissions.includes('messages.use'),
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('unread_messages_count');
      if (error) throw error;
      return Number(data ?? 0);
    },
  });
}
