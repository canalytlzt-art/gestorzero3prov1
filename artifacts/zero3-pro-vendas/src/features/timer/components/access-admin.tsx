import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import { ROLE_LABELS, WEEKDAY_SHORT } from '@workspace/timer-engine';
import { timerKeys, useTimer } from '../context';
import type { AccessRequest, FutureClasses, Member } from '../backend/types';
import { Card, ConfirmButton, ErrorNote } from './ui';

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const accessKey = (kind: string) => ['timer', kind, 'access-requests'] as const;

/** Cadastros recebidos do Clerk aguardando aprovação (somente administrador). */
export function PendingAccessCard() {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const requests = useQuery({ queryKey: accessKey(backend.kind), queryFn: () => backend.listAccessRequests('pending'), refetchInterval: 30_000 });
  const [roles, setRoles] = useState<Record<string, Member['role'] | 'student'>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: accessKey(backend.kind) });
    void qc.invalidateQueries({ queryKey: timerKeys.members(backend.kind) });
  };
  const approve = useMutation({ mutationFn: (r: AccessRequest) => backend.approveAccessRequest(r.clerkUserId, { role: roles[r.clerkUserId] ?? 'coach', displayName: names[r.clerkUserId] ?? null }), onSuccess: refresh });
  const dismiss = useMutation({ mutationFn: (r: AccessRequest) => backend.dismissAccessRequest(r.clerkUserId), onSuccess: refresh });
  const list = requests.data ?? [];
  return (
    <Card data-testid="pending-access">
      <p className="flex items-center gap-2 font-bold"><ShieldCheck size={16} /> Cadastros pendentes {list.length ? <span className="rounded-full bg-[var(--z3-select)] px-2 text-xs text-white">{list.length}</span> : null}</p>
      <p className="mt-1 text-xs text-[var(--z3-text-3)]">Quem cria a conta no login entra aqui. Só o administrador aprova e escolhe o cargo; o vínculo é pela conta Clerk (não pelo nome ou e-mail digitado).</p>
      <ErrorNote error={requests.error ?? approve.error ?? dismiss.error} />
      {requests.isLoading ? <div className="skeleton mt-3 h-14 rounded-xl" /> : null}
      {!requests.isLoading && list.length === 0 ? <p className="mt-3 text-sm text-[var(--z3-text-3)]">Nenhum cadastro aguardando.</p> : null}
      <ul className="mt-3 space-y-2">
        {list.map((r) => (
          <li key={r.clerkUserId} className="rounded-xl border border-[var(--z3-border)] p-3" data-testid={`pending-${r.clerkUserId}`}>
            <div className="grid gap-1 text-sm sm:grid-cols-4">
              <span><span className="block text-[11px] uppercase text-[var(--z3-text-3)]">Nome</span><b>{r.fullName ?? '—'}</b></span>
              <span><span className="block text-[11px] uppercase text-[var(--z3-text-3)]">E-mail</span>{r.email ?? '—'}</span>
              <span><span className="block text-[11px] uppercase text-[var(--z3-text-3)]">Usuário</span>{r.username ?? '—'}</span>
              <span><span className="block text-[11px] uppercase text-[var(--z3-text-3)]">Cadastro</span>{fmtDate(r.signedUpAt)}</span>
            </div>
            {r.clerkDeleted ? <p className="mt-2 text-xs font-semibold text-red-700">Conta apagada no Clerk.</p> : (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="text-xs font-semibold">Nome exibido
                  <input className="z3-input mt-1 !min-h-9 w-48" placeholder={r.fullName ?? r.username ?? ''} value={names[r.clerkUserId] ?? ''} onChange={(e) => setNames({ ...names, [r.clerkUserId]: e.target.value })} />
                </label>
                <label className="text-xs font-semibold">Cargo
                  <select className="z3-input mt-1 !min-h-9" value={roles[r.clerkUserId] ?? 'coach'} onChange={(e) => setRoles({ ...roles, [r.clerkUserId]: e.target.value as Member['role'] | 'student' })} data-testid="pending-role">
                    {(['coach', 'head_coach'] as const).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                    <option value="student">Aluno</option>
                  </select>
                </label>
                <button className="z3-btn z3-btn-primary !min-h-9" disabled={approve.isPending} onClick={() => approve.mutate(r)} data-testid="button-approve-access"><Check size={15} /> Aprovar e liberar acesso</button>
                <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9" confirmLabel="Recusar cadastro" onConfirm={() => dismiss.mutate(r)}>Recusar</ConfirmButton>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function FutureNotice({ future }: { future: FutureClasses }) {
  const total = future.instances.length + future.slots.length;
  if (!total) return <p className="mt-2 text-xs text-[var(--z3-text-3)]">Sem aulas futuras com este professor.</p>;
  return (
    <div className="mt-2 rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs text-amber-900" data-testid="needs-substitute">
      <p className="font-bold">Aulas futuras precisam de substituto ({total}):</p>
      <ul className="mt-1 list-disc pl-4">
        {future.slots.map((s) => <li key={s.id}>Toda {WEEKDAY_SHORT[s.weekday]} {s.startTime} · {s.title} (grade)</li>)}
        {future.instances.slice(0, 10).map((c) => <li key={c.id}>{c.date.split('-').reverse().join('/')} {c.startTime} · {c.title}</li>)}
      </ul>
      <p className="mt-1">No calendário essas aulas aparecem como “Precisa de substituto”.</p>
    </div>
  );
}

const STATUS_LABEL: Record<NonNullable<Member['accessStatus']>, string> = { active: 'Ativo', blocked: 'Bloqueado', deleted: 'Excluído' };

/** Tabela de profissionais com cargo e ações de acesso (bloquear reversível; excluir definitivo). */
export function MembersAccessTable({ members, onSaveRole }: { members: Member[]; onSaveRole: (m: Member, role: Member['role']) => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; text: string } | null>(null);
  const [future, setFuture] = useState<{ id: string; data: FutureClasses } | null>(null);
  const access = useMutation({
    mutationFn: ({ id, status, confirm }: { id: string; status: 'active' | 'blocked' | 'deleted'; confirm?: string }) => backend.setMemberAccess(id, status, confirm),
    onSuccess: (result) => {
      setConfirmDelete(null);
      setFuture(result.future ? { id: result.memberId, data: result.future } : null);
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
    },
  });
  const visible = members.filter((m) => m.accessStatus !== 'deleted');
  const deleted = members.filter((m) => m.accessStatus === 'deleted');
  return (
    <div>
      <ErrorNote error={access.error} />
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm" data-testid="members-table">
          <thead><tr className="text-left text-xs text-[var(--z3-text-3)]"><th className="py-1">Nome</th><th>E-mail / conta</th><th>Cargo</th><th>Situação</th><th className="text-right">Ações</th></tr></thead>
          <tbody>
            {visible.map((m) => {
              const status = m.accessStatus ?? 'active';
              return (
                <tr key={m.id} className="border-t border-[var(--z3-border)] align-top">
                  <td className="py-2 font-semibold">{m.displayName}</td>
                  <td className="py-2 text-[var(--z3-text-2)]">{m.email || <span className="text-[var(--z3-text-3)]">sem e-mail</span>}{m.clerkUserId ? <span className="block text-[11px] text-[var(--z3-text-3)]">vinculado ao Clerk</span> : null}</td>
                  <td className="py-2"><select className="z3-input !min-h-8" value={m.role} disabled={status !== 'active'} onChange={(e) => onSaveRole(m, e.target.value as Member['role'])} aria-label="Cargo">{(['head_coach', 'coach'] as const).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></td>
                  <td className="py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${status === 'active' ? 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]' : 'bg-amber-100 text-amber-900'}`}>{STATUS_LABEL[status]}</span></td>
                  <td className="py-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      {status === 'active'
                        ? <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => access.mutate({ id: m.id, status: 'blocked' })} data-testid={`button-block-${m.id}`}><Ban size={14} /> Bloquear</button>
                        : <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => access.mutate({ id: m.id, status: 'active' })} data-testid={`button-unblock-${m.id}`}><UserCheck size={14} /> Desbloquear</button>}
                      <button className="z3-btn z3-btn-ghost !min-h-8 text-red-700" onClick={() => setConfirmDelete({ id: m.id, text: '' })} data-testid={`button-delete-${m.id}`}><Trash2 size={14} /> Excluir</button>
                    </div>
                    {confirmDelete?.id === m.id ? (
                      <div className="mt-2 rounded-xl border border-red-300 bg-red-50 p-2 text-xs text-red-900">
                        <p>Excluir tira <b>{m.displayName}</b> dos selecionáveis e encerra o acesso. O histórico (aulas e autoria) é mantido. Não pode ser desfeito. Digite <b>EXCLUIR</b>:</p>
                        <div className="mt-1 flex gap-1">
                          <input className="z3-input !min-h-8" value={confirmDelete.text} onChange={(e) => setConfirmDelete({ id: m.id, text: e.target.value })} aria-label="Confirmação" data-testid="input-confirm-delete" />
                          <button className="z3-btn z3-btn-danger !min-h-8" disabled={confirmDelete.text !== 'EXCLUIR' || access.isPending} onClick={() => access.mutate({ id: m.id, status: 'deleted', confirm: confirmDelete.text })} data-testid="button-confirm-delete"><UserX size={14} /> Excluir</button>
                          <button className="z3-btn z3-btn-ghost !min-h-8" onClick={() => setConfirmDelete(null)}>Cancelar</button>
                        </div>
                      </div>
                    ) : null}
                    {future?.id === m.id ? <FutureNotice future={future.data} /> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {future && !visible.some((m) => m.id === future.id) ? <FutureNotice future={future.data} /> : null}
      {deleted.length ? <p className="mt-2 text-xs text-[var(--z3-text-3)]">Excluídos (histórico preservado): {deleted.map((m) => m.displayName).join(', ')}.</p> : null}
    </div>
  );
}
