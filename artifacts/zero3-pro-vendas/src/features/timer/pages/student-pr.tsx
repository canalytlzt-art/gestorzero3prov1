import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, ChevronDown, Plus, Trash2, TrendingUp } from 'lucide-react';
import {
  PR_GROUP_LABELS, PR_GROUPS, PR_MOVEMENTS, PR_PERCENTS, PR_ROUNDING_STEPS, bestPrs, formatKg, gramsToKg, percentLoad, prMovement,
  type PrRecord, type PrRounding, zonedParts,
} from '@workspace/timer-engine';
import type { TimerBackend } from '../backend/types';
import { ErrorNote } from '../components/ui';
import { useStudentPrefs } from './student-prefs';

const fmtDate = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
const roundingLabel = (r: PrRounding) => (r === 1 ? '1 kg' : r === 0.5 ? '0,5 kg' : '2,5 kg');

export const studentPrKey = (kind: string) => ['student', kind, 'prs'] as const;

/**
 * PR do aluno (D8): registra a melhor carga (1RM e outras repetições) ou o máximo de repetições
 * (ginástica), acompanha a evolução e calcula a carga por porcentagem com o arredondamento escolhido.
 */
export function StudentPr({ backend }: { backend: TimerBackend }) {
  const qc = useQueryClient();
  const [prefs, setPrefs] = useStudentPrefs();
  const prs = useQuery({ queryKey: studentPrKey(backend.kind), queryFn: () => backend.studentPrs() });
  const best = useMemo(() => bestPrs(prs.data ?? []), [prs.data]);
  const [calcId, setCalcId] = useState<string>('');
  const withRm = PR_MOVEMENTS.filter((m) => m.kind === 'load' && best.get(m.id)?.oneRmKg != null);
  const calcMovement = prMovement(calcId) ?? (withRm[0] ?? null);
  const [baseText, setBaseText] = useState('');
  const base = Number(baseText.replace(',', '.')) || (calcMovement ? best.get(calcMovement.id)?.oneRmKg ?? 0 : 0);
  const [customPct, setCustomPct] = useState('');
  const custom = Number(customPct.replace(',', '.'));

  const save = (list: PrRecord[]) => qc.setQueryData(studentPrKey(backend.kind), list);
  const remove = useMutation({ mutationFn: (id: string) => backend.deleteStudentPr(id), onSuccess: save });

  return (
    <div className="space-y-4" data-testid="student-pr">
      <section className="rounded-2xl border border-[var(--z3-border)] bg-white p-4" data-testid="pr-calculator">
        <p className="flex items-center gap-2 text-sm font-extrabold"><Calculator size={16} className="text-[var(--z3-purple,#8455ea)]" /> Calculadora de PR</p>
        <p className="mt-1 text-xs text-[var(--z3-text-3)]">Escolha o movimento: a base é o seu melhor 1RM (você pode trocar o valor).</p>
        <div className="mt-3 grid grid-cols-[1fr_7rem] gap-2">
          <select className="z3-input" value={calcMovement?.id ?? ''} onChange={(e) => { setCalcId(e.target.value); setBaseText(''); }} aria-label="Movimento da calculadora" data-testid="pr-calc-movement">
            {!calcMovement ? <option value="">Escolha um movimento</option> : null}
            {PR_GROUPS.filter((g) => g !== 'ginastica').map((g) => (
              <optgroup key={g} label={PR_GROUP_LABELS[g]}>
                {PR_MOVEMENTS.filter((m) => m.group === g).map((m) => <option key={m.id} value={m.id}>{m.name}{best.get(m.id)?.oneRmKg != null ? ` · ${formatKg(best.get(m.id)!.oneRmKg!)}` : ''}</option>)}
              </optgroup>
            ))}
          </select>
          <label className="relative">
            <span className="sr-only">Carga base (kg)</span>
            <input className="z3-input pr-8" inputMode="decimal" placeholder={calcMovement && best.get(calcMovement.id)?.oneRmKg != null ? String(best.get(calcMovement.id)!.oneRmKg) : 'kg'} value={baseText} onChange={(e) => setBaseText(e.target.value)} data-testid="pr-calc-base" />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--z3-text-3)]">kg</span>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Arredondamento">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">Arredondar</span>
          {PR_ROUNDING_STEPS.map((r) => (
            <button key={r} type="button" className={`z3-chip ${prefs.rounding === r ? '!border-[var(--z3-purple,#8455ea)] !bg-[var(--z3-purple-soft,#f1ebfd)] !text-[var(--z3-purple-ink,#6a3bd6)]' : ''}`} aria-pressed={prefs.rounding === r} onClick={() => setPrefs({ rounding: r })} data-testid={`pr-rounding-${r}`}>{roundingLabel(r)}</button>
          ))}
        </div>
        {base > 0 ? (
          <>
            <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-4" data-testid="pr-calc-table">
              {PR_PERCENTS.map((p) => (
                <div key={p} className={`rounded-xl border px-2 py-2 text-center ${p === 100 ? 'border-[#9fe3f1] bg-[#ecfafd]' : 'border-[var(--z3-border)] bg-[var(--z3-bg,#f3f5f8)]'}`}>
                  <p className="text-[11px] font-bold text-[var(--z3-text-3)]">{p}%</p>
                  <p className="z3-digits text-lg font-extrabold leading-tight" data-testid={`pr-calc-${p}`}>{formatKg(percentLoad(base, p, prefs.rounding))}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <input className="z3-input !w-24" inputMode="decimal" placeholder="Outra %" value={customPct} onChange={(e) => setCustomPct(e.target.value)} aria-label="Outra porcentagem" data-testid="pr-calc-custom" />
              <span className="text-sm text-[var(--z3-text-2)]">{custom > 0 && custom <= 150 ? <>= <b className="z3-digits text-[var(--z3-text)]">{formatKg(percentLoad(base, custom, prefs.rounding))}</b></> : 'de ' + formatKg(base)}</span>
            </div>
          </>
        ) : <p className="mt-3 rounded-xl bg-[var(--z3-bg,#f3f5f8)] p-3 text-center text-xs text-[var(--z3-text-3)]">Registre um PR de 1 repetição ou digite a carga base.</p>}
      </section>

      <NewPrForm backend={backend} onSaved={save} />

      <section className="rounded-2xl border border-[var(--z3-border)] bg-white p-4" data-testid="pr-list">
        <p className="flex items-center gap-2 text-sm font-extrabold"><TrendingUp size={16} className="text-[var(--z3-cyan-ink,#056f83)]" /> Meus PRs e evolução</p>
        <ErrorNote error={prs.error ?? remove.error} />
        {prs.isLoading ? <div className="skeleton mt-3 h-24 rounded-xl" /> : null}
        {!prs.isLoading && !(prs.data ?? []).length ? <p className="mt-3 rounded-xl bg-[var(--z3-bg,#f3f5f8)] p-4 text-center text-xs text-[var(--z3-text-3)]">Nenhum PR ainda. Registre o primeiro acima.</p> : null}
        {PR_GROUPS.map((g) => {
          const moves = PR_MOVEMENTS.filter((m) => m.group === g && best.has(m.id));
          if (!moves.length) return null;
          return (
            <div key={g} className="mt-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">{PR_GROUP_LABELS[g]}</p>
              <ul className="mt-1.5 space-y-1.5">
                {moves.map((m) => <PrRow key={m.id} movementId={m.id} records={(prs.data ?? []).filter((r) => r.movementId === m.id)} onDelete={(id) => remove.mutate(id)} busy={remove.isPending} />)}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}

function PrRow({ movementId, records, onDelete, busy }: { movementId: string; records: PrRecord[]; onDelete: (id: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const m = prMovement(movementId)!;
  const b = bestPrs(records).get(movementId)!;
  const headline = m.kind === 'reps' ? (b.maxReps != null ? `${b.maxReps} reps` : '—') : b.oneRmKg != null ? formatKg(b.oneRmKg) : `${formatKg(gramsToKg(records[0]!.loadG ?? 0))} × ${records[0]!.reps}`;
  // Evolução do 1RM (ou das repetições) em ordem de data.
  const series = [...records].filter((r) => (m.kind === 'reps' ? r.loadG === null : r.reps === 1)).sort((x, y) => x.date.localeCompare(y.date));
  const first = series[0];
  const gain = first && series.length > 1 ? (m.kind === 'reps' ? (b.maxReps ?? 0) - first.reps : (b.oneRmKg ?? 0) - gramsToKg(first.loadG ?? 0)) : 0;
  return (
    <li className="rounded-xl border border-[var(--z3-border)]" data-testid={`pr-row-${movementId}`}>
      <button type="button" className="flex w-full items-center gap-3 px-3 py-2.5 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">{m.name}</span>
          <span className="block text-[11px] text-[var(--z3-text-3)]">{m.kind === 'reps' ? 'máx. de repetições' : '1RM'}{(m.kind === 'reps' ? b.maxRepsDate : b.oneRmDate) ? ` · ${fmtDate((m.kind === 'reps' ? b.maxRepsDate : b.oneRmDate)!)}` : ''} · {records.length} registro{records.length === 1 ? '' : 's'}</span>
        </span>
        {gain > 0 ? <span className="rounded-full bg-[#e6f8ee] px-2 py-0.5 text-[11px] font-bold text-[#17794a]">+{m.kind === 'reps' ? gain : formatKg(gain)}</span> : null}
        <span className="z3-digits text-xl font-extrabold" data-testid={`pr-best-${movementId}`}>{headline}</span>
        <ChevronDown size={16} className={`shrink-0 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <ol className="space-y-1 border-t border-[var(--z3-border)] px-3 py-2">
          {records.map((r) => (
            <li key={r.id} className="flex items-center gap-2 text-xs">
              <span className="w-16 shrink-0 text-[var(--z3-text-3)]">{fmtDate(r.date)}</span>
              <span className="flex-1 font-semibold">{r.loadG === null ? `${r.reps} repetições` : `${formatKg(gramsToKg(r.loadG))} × ${r.reps}`}{r.note ? <span className="font-normal text-[var(--z3-text-3)]"> · {r.note}</span> : null}</span>
              <button type="button" className="grid h-7 w-7 place-items-center rounded-full text-[var(--z3-text-3)] hover:bg-[var(--z3-bg,#f3f5f8)] hover:text-[#b42323]" disabled={busy} onClick={() => { if (window.confirm('Apagar este registro de PR?')) onDelete(r.id); }} aria-label="Apagar registro" data-testid="pr-delete"><Trash2 size={13} /></button>
            </li>
          ))}
        </ol>
      ) : null}
    </li>
  );
}

function NewPrForm({ backend, onSaved }: { backend: TimerBackend; onSaved: (list: PrRecord[]) => void }) {
  const today = zonedParts(Date.now()).date;
  const [movementId, setMovementId] = useState('back-squat');
  const [load, setLoad] = useState('');
  const [reps, setReps] = useState('1');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const m = prMovement(movementId);
  const add = useMutation({
    mutationFn: () => backend.addStudentPr({ movementId, loadKg: m?.kind === 'load' ? Number(load.replace(',', '.')) || null : null, reps: Number(reps) || 1, date, note: note.trim() }),
    onSuccess: (list) => {
      onSaved(list);
      setLoad('');
      setNote('');
      setReps(m?.kind === 'reps' ? '' : '1');
    },
  });
  return (
    <form className="rounded-2xl border border-[var(--z3-border)] bg-white p-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }} data-testid="pr-form">
      <p className="flex items-center gap-2 text-sm font-extrabold"><Plus size={16} className="text-[var(--z3-cyan-ink,#056f83)]" /> Novo PR</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <select className="z3-input col-span-2" value={movementId} onChange={(e) => { setMovementId(e.target.value); setReps(prMovement(e.target.value)?.kind === 'reps' ? '' : '1'); }} aria-label="Movimento" data-testid="pr-movement">
          {PR_GROUPS.map((g) => (
            <optgroup key={g} label={PR_GROUP_LABELS[g]}>
              {PR_MOVEMENTS.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </optgroup>
          ))}
        </select>
        {m?.kind === 'load' ? (
          <label className="relative">
            <span className="sr-only">Carga (kg)</span>
            <input className="z3-input pr-8" inputMode="decimal" placeholder="Carga" value={load} onChange={(e) => setLoad(e.target.value)} required data-testid="pr-load" />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--z3-text-3)]">kg</span>
          </label>
        ) : null}
        <label className={`relative ${m?.kind === 'reps' ? 'col-span-2' : ''}`}>
          <span className="sr-only">Repetições</span>
          <input className="z3-input pr-12" inputMode="numeric" placeholder={m?.kind === 'reps' ? 'Máximo de repetições' : 'Repetições'} value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ''))} required data-testid="pr-reps" />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--z3-text-3)]">reps</span>
        </label>
        <input className="z3-input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} aria-label="Data do PR" required data-testid="pr-date" />
        <input className="z3-input" placeholder="Obs. (opcional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Observação" />
      </div>
      <p className="mt-2 text-[11px] text-[var(--z3-text-3)]">{m?.kind === 'reps' ? 'Ginástica: registre o máximo de repetições sem parar.' : 'Com 1 repetição o registro vira a base da calculadora (1RM). Outras repetições ficam no histórico.'}</p>
      <ErrorNote error={add.error} />
      <button type="submit" className="z3-btn z3-btn-primary mt-3 w-full" disabled={add.isPending} data-testid="pr-save"><Plus size={16} /> Salvar PR</button>
    </form>
  );
}
