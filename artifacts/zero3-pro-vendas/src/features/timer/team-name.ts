/**
 * Nome da turma mostrado na TV ao concluir o treino (29/12/2026).
 * - Com descrição do horário (definida pelo coach): "Winx" → "Turma Winx"; "Turma das 6h 🔥" fica como está.
 * - Sem descrição: pelo horário da aula → "Turma das 6", "Turma das 7h30", "Turma da 1".
 * - Sem horário (cronômetro rápido): null.
 */
export function teamName(label: string | null | undefined, startTime: string | null | undefined): string | null {
  const text = label?.trim();
  if (text) return /^turma\b/i.test(text) ? text : `Turma ${text}`;
  if (!startTime || !/^\d{2}:\d{2}$/.test(startTime)) return null;
  const hour = Number(startTime.slice(0, 2));
  const minutes = startTime.slice(3, 5);
  const when = `${hour}${minutes === '00' ? '' : `h${minutes}`}`;
  if (hour === 0) return minutes === '00' ? 'Turma da meia-noite' : `Turma da 0h${minutes}`;
  return hour === 1 ? `Turma da ${when}` : `Turma das ${when}`;
}

/** Horário "HH:MM" do título da sessão ("06:00 · CrossFit"), quando houver. */
export function startTimeOfTitle(title: string | null | undefined): string | null {
  const match = /^(\d{2}:\d{2})\s·/.exec(title ?? '');
  return match ? match[1] : null;
}
