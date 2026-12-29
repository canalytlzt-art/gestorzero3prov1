import { useCallback, useEffect, useState } from 'react';
import type { PrRounding } from '@workspace/timer-engine';

/** Preferências do aluno neste aparelho (sem dados pessoais): arredondamento do PR, cor e som do cronômetro. */
export interface StudentPrefs {
  rounding: PrRounding;
  colorFlow: 'roxo' | 'azul' | 'cinza';
  sound: boolean;
}

const KEY = 'zero3-student-prefs-v1';
const DEFAULTS: StudentPrefs = { rounding: 1, colorFlow: 'roxo', sound: true };

function read(): StudentPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<StudentPrefs>;
    return {
      rounding: raw.rounding === 0.5 || raw.rounding === 2.5 ? raw.rounding : 1,
      colorFlow: raw.colorFlow === 'azul' || raw.colorFlow === 'cinza' ? raw.colorFlow : 'roxo',
      sound: raw.sound !== false,
    };
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<(p: StudentPrefs) => void>();

export function useStudentPrefs(): [StudentPrefs, (patch: Partial<StudentPrefs>) => void] {
  const [prefs, setPrefs] = useState<StudentPrefs>(read);
  useEffect(() => {
    listeners.add(setPrefs);
    return () => void listeners.delete(setPrefs);
  }, []);
  const update = useCallback((patch: Partial<StudentPrefs>) => {
    const next = { ...read(), ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // armazenamento bloqueado: vale só nesta tela
    }
    for (const l of listeners) l(next);
  }, []);
  return [prefs, update];
}
