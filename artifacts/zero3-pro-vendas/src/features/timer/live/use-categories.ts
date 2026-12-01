import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { timerKeys, useCan, useTimer } from '../context';

/** Categorias personalizadas reutilizáveis (timer_settings.categories). */
export function useCustomCategories() {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const canSave = useCan('program.edit');
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const categories = (settings.data?.categories ?? []).filter((c): c is string => typeof c === 'string');
  const save = useMutation({
    mutationFn: (name: string) => backend.putSetting('categories', [...new Set([...categories, name])].slice(0, 40)),
    onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.settings(backend.kind) }),
  });
  return { categories, save: canSave ? (name: string) => save.mutate(name) : undefined, error: save.error };
}
