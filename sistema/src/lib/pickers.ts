// Consultas reutilizadas pelos formulários (listas de seleção).
import { useQuery } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import type { Department, EmployeeRow, JobFunction, PickerMaterial, PickerOrder, StaffMember } from '@/types/domain';

export function useDepartments(enabled = true) {
  return useQuery({
    queryKey: ['departments'],
    enabled,
    queryFn: async () =>
      unwrap(await supabase.from('departments').select('*').order('name')) as Department[],
  });
}

export function useJobFunctions(enabled = true) {
  return useQuery({
    queryKey: ['job-functions'],
    enabled,
    queryFn: async () => unwrap(await supabase.from('job_functions').select('*').order('name')) as JobFunction[],
  });
}

export function useEmployees(enabled = true) {
  return useQuery({
    queryKey: ['employees'],
    enabled,
    queryFn: async () => unwrap(await supabase.rpc('list_employees')) as EmployeeRow[],
  });
}

/** Funcionários ativos (somente id/nome) para listas de seleção. */
export function useStaff(enabled = true) {
  return useQuery({
    queryKey: ['staff'],
    enabled,
    queryFn: async () => unwrap(await supabase.rpc('list_staff')) as StaffMember[],
  });
}

export function useOpenOrders(enabled = true) {
  return useQuery({
    queryKey: ['open-production-orders'],
    enabled,
    queryFn: async () => unwrap(await supabase.rpc('open_production_order_picker')) as PickerOrder[],
  });
}

export function useMaterialPicker(enabled = true) {
  return useQuery({
    queryKey: ['material-picker'],
    enabled,
    queryFn: async () => unwrap(await supabase.rpc('request_material_picker')) as PickerMaterial[],
  });
}

/** Converte '' em null (selects opcionais e campos de texto vazios). */
export const orNull = <T extends string | undefined | null>(v: T) => (v ? v : null);
