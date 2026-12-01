import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'wouter';
import { BookCopy, CalendarPlus, KeyRound, Plus, Save, Star, Trash2, Volume2 } from 'lucide-react';
import { ROLE_LABELS, WEEKDAY_LABELS, zonedParts } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { useRoom } from '../live/use-room';
import { sharedAudio } from '../audio/audio-engine';
import { BlockView } from '../components/block-view';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader } from '../components/ui';
import type { Announcement, Member, Slot } from '../backend/types';

// ------------------------------------------------------------------ Áudio
export function AudioSettingsPage() {
  const me = useTimerMe();
  const roomId = me.data?.rooms[0]?.id ?? null;
  const { room, send } = useRoom(roomId);
  const audio = room?.audio;
  const [localTest, setLocalTest] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-[760px]">
      <PageHeader eyebrow="avisos sonoros" title="Configurações de áudio">Sons originais sintetizados (sem músicas). A TV toca os avisos; o celular apenas comanda.</PageHeader>
      {!audio ? <div className="skeleton h-40 rounded-3xl" /> : (
        <Card className="space-y-4">
          <label className="flex items-center justify-between gap-3 text-sm font-semibold">Silenciar avisos na sala
            <input type="checkbox" checked={audio.muted} onChange={(e) => void send({ type: 'audio.set', patch: { muted: e.target.checked } })} data-testid="toggle-room-mute" />
          </label>
          <Field label={`Volume (${Math.round(audio.volume * 100)}%)`}><input type="range" min={0} max={1} step={0.05} value={audio.volume} onChange={(e) => void send({ type: 'audio.set', patch: { volume: Number(e.target.value) } })} /></Field>
          <Field label="Perfil sonoro">
            <select className="z3-input" value={audio.profile} onChange={(e) => void send({ type: 'audio.set', patch: { profile: e.target.value as 'arena' | 'classic' | 'soft' } })}>
              <option value="arena">Arena (forte, para box cheio)</option>
              <option value="classic">Clássico (bipes limpos)</option>
              <option value="soft">Suave (aulas técnicas)</option>
            </select>
          </Field>
          <label className="flex items-center justify-between gap-3 text-sm font-semibold">Avisos por voz (quando suportado pelo navegador da TV)
            <input type="checkbox" checked={audio.voice} onChange={(e) => void send({ type: 'audio.set', patch: { voice: e.target.checked } })} />
          </label>
          <p className="rounded-xl bg-[var(--z3-surface-2)] p-3 text-xs text-[var(--z3-text-2)]">
            Dispositivo principal de som: <b>TV da sala</b>. Apenas um dispositivo toca os avisos para evitar eco e atraso. Navegadores bloqueiam áudio automático: na TV, toque em “Ativar som” uma vez (o celular não consegue liberar o áudio da TV remotamente).
          </p>
          <div className="flex flex-wrap gap-2">
            <button className="z3-btn z3-btn-dark" onClick={() => void send({ type: 'oneShot', kind: 'audio_test' }, { label: 'Teste de som na TV' })} data-testid="button-audio-test"><Volume2 size={15} /> Testar som na TV</button>
            <button className="z3-btn z3-btn-ghost" onClick={async () => { const ok = await sharedAudio.unlock(); sharedAudio.profile = audio.profile; sharedAudio.volume = audio.volume; sharedAudio.muted = false; setLocalTest(ok && sharedAudio.play('test') ? 'Tocando neste aparelho.' : 'Áudio indisponível neste aparelho.'); }}>Ouvir neste aparelho</button>
          </div>
          {localTest ? <p className="text-xs text-[var(--z3-text-3)]">{localTest}</p> : null}
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Biblioteca
export function LibraryPage() {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const canManage = useCan('library.manage');
  const canEdit = useCan('program.edit');
  const list = useQuery({ queryKey: timerKeys.templates(backend.kind), queryFn: () => backend.listTemplates() });
  const [targetDate, setTargetDate] = useState(zonedParts(Date.now()).date);
  const invalidate = () => qc.invalidateQueries({ queryKey: timerKeys.templates(backend.kind) });
  const toggleFav = useMutation({ mutationFn: (id: string) => { const t = list.data!.find((x) => x.id === id)!; return backend.saveTemplate({ ...t, favorite: !t.favorite }); }, onSuccess: invalidate });
  const remove = useMutation({ mutationFn: (id: string) => backend.deleteTemplate(id), onSuccess: invalidate });
  const use = useMutation({
    mutationFn: (id: string) => { const t = list.data!.find((x) => x.id === id)!; return backend.createProgram({ date: targetDate, title: t.name, content: { ...t.content, blocks: t.content.blocks.map((b) => ({ ...b, id: crypto.randomUUID() })) } }); },
    onSuccess: (p) => { void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) }); setLocation(`${base}/programa/${p.id}`); },
  });
  return (
    <div>
      <PageHeader eyebrow="opcional" title="Biblioteca de WODs">Só contém o que alguém salvou explicitamente. Programações e aulas realizadas não entram aqui automaticamente.</PageHeader>
      <ErrorNote error={list.error ?? use.error ?? remove.error} />
      {canEdit ? <div className="mb-3 flex items-center gap-2 text-sm"><span>Usar modelos na data</span><input type="date" className="z3-input !min-h-9 w-44" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} /></div> : null}
      {list.data?.length === 0 ? <EmptyState icon={<BookCopy size={20} />} title="Biblioteca vazia">Use “Salvar como modelo” no editor ou “Favoritar” no cronômetro rápido.</EmptyState> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {(list.data ?? []).map((t) => (
          <Card key={t.id}>
            <div className="flex items-start justify-between gap-2">
              <div><p className="font-bold">{t.name}</p><p className="text-xs text-[var(--z3-text-3)]">{t.kind === 'quick_timer' ? 'Favorito de cronômetro' : 'Modelo de treino'} · {t.description}</p></div>
              <button className="z3-chip" onClick={() => toggleFav.mutate(t.id)} aria-pressed={t.favorite} aria-label="Favoritar"><Star size={13} fill={t.favorite ? 'currentColor' : 'none'} /> {t.favorite ? 'Favorito' : 'Favoritar'}</button>
            </div>
            <div className="mt-3 space-y-2">{t.content.blocks.slice(0, 2).map((b) => <BlockView key={b.id} block={b} compact />)}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              {canEdit && t.kind === 'workout' ? <button className="z3-btn z3-btn-dark" disabled={use.isPending} onClick={() => use.mutate(t.id)}><CalendarPlus size={15} /> Clonar para {targetDate.split('-').reverse().join('/')}</button> : null}
              {canManage || t.ownerId ? <ConfirmButton confirmLabel="Excluir modelo" onConfirm={() => remove.mutate(t.id)}><Trash2 size={15} /> Excluir</ConfirmButton> : null}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Salas, dispositivos e grade
export function DevicesPage() {
  const { backend, tvPath } = useTimer();
  const qc = useQueryClient();
  const canRooms = useCan('rooms.manage');
  const canAssign = useCan('class.assign');
  const rooms = useQuery({ queryKey: ['timer', backend.kind, 'rooms'], queryFn: () => backend.listRooms() });
  const devices = useQuery({ queryKey: timerKeys.devices(backend.kind), queryFn: () => backend.listDevices(), enabled: canRooms });
  const slots = useQuery({ queryKey: timerKeys.slots(backend.kind), queryFn: () => backend.listSlots() });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const [roomName, setRoomName] = useState('');
  const [pair, setPair] = useState({ code: '', name: 'TV do box', roomId: '' });
  const [slot, setSlot] = useState<Omit<Slot, 'id'>>({ roomId: '', weekday: 1, startTime: '06:00', durationMin: 60, title: 'CrossFit', defaultCoachId: null, active: true });
  const inv = () => qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
  const addRoom = useMutation({ mutationFn: () => backend.saveRoom({ name: roomName.trim(), active: true }), onSuccess: () => { setRoomName(''); void qc.invalidateQueries({ queryKey: ['timer', backend.kind] }); } });
  const claim = useMutation({ mutationFn: () => backend.claimPairing(pair.code, pair.roomId || rooms.data?.[0]?.id || '', pair.name), onSuccess: () => { setPair({ ...pair, code: '' }); void inv(); } });
  const revoke = useMutation({ mutationFn: (id: string) => backend.revokeDevice(id), onSuccess: inv });
  const saveSlot = useMutation({ mutationFn: (s: Omit<Slot, 'id'> & { id?: string }) => backend.saveSlot({ ...s, roomId: s.roomId || rooms.data?.[0]?.id || '' }), onSuccess: inv });
  const memberName = (id: string | null) => members.data?.find((m) => m.id === id)?.displayName ?? '—';

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="configuração" title="Salas e dispositivos">A TV fica vinculada a uma sala e só lê conteúdo publicado. Hoje há uma sala; o modelo já suporta várias (um Durable Object por sala).</PageHeader>
      <ErrorNote error={addRoom.error ?? claim.error ?? revoke.error ?? saveSlot.error} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <p className="font-bold">Salas</p>
          <ul className="mt-2 space-y-1 text-sm">{(rooms.data ?? []).map((r) => <li key={r.id} className="flex justify-between"><span>{r.name}</span><a className="text-xs underline" href={`${tvPath}?sala=${r.id}`} target="_blank" rel="noreferrer">abrir TV</a></li>)}</ul>
          {canRooms ? (
            <div className="mt-3 flex gap-2"><input className="z3-input" placeholder="Nome da sala" value={roomName} onChange={(e) => setRoomName(e.target.value)} /><button className="z3-btn z3-btn-dark" disabled={!roomName.trim() || addRoom.isPending} onClick={() => addRoom.mutate()}><Plus size={15} /> Sala</button></div>
          ) : null}
        </Card>
        {canRooms ? (
          <Card>
            <p className="flex items-center gap-2 font-bold"><KeyRound size={16} /> Parear TV</p>
            <p className="mt-1 text-xs text-[var(--z3-text-3)]">Abra <code>{tvPath}</code> no navegador da TV e digite o código exibido. O código expira em 10 minutos.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <input className="z3-input z3-digits text-xl uppercase tracking-[0.2em]" maxLength={6} placeholder="CÓDIGO" value={pair.code} onChange={(e) => setPair({ ...pair, code: e.target.value.toUpperCase() })} aria-label="Código de pareamento" data-testid="input-pairing-code" />
              <input className="z3-input" value={pair.name} onChange={(e) => setPair({ ...pair, name: e.target.value })} aria-label="Nome do dispositivo" />
              <select className="z3-input" value={pair.roomId} onChange={(e) => setPair({ ...pair, roomId: e.target.value })} aria-label="Sala">{(rooms.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            </div>
            <button className="z3-btn z3-btn-primary mt-3" disabled={pair.code.length !== 6 || claim.isPending} onClick={() => claim.mutate()}>Confirmar pareamento</button>
            {claim.isSuccess ? <p className="mt-2 text-xs text-[var(--z3-cyan-ink)]">TV pareada. Ela entra sozinha em alguns segundos.</p> : null}
            <ul className="mt-4 space-y-1 text-sm">
              {(devices.data ?? []).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--z3-border)] px-3 py-2">
                  <span>{d.name}<span className="block text-xs text-[var(--z3-text-3)]">{d.revokedAt ? 'revogada' : d.lastSeenAt ? `visto ${new Date(d.lastSeenAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : 'nunca conectada'}</span></span>
                  {!d.revokedAt ? <ConfirmButton confirmLabel="Revogar" onConfirm={() => revoke.mutate(d.id)}>Revogar</ConfirmButton> : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>
      <Card>
        <p className="font-bold">Grade semanal de aulas</p>
        <p className="mt-1 text-xs text-[var(--z3-text-3)]">Horários fixos. Cada data gera uma aula independente; trocas pontuais de coach são feitas na própria aula.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs text-[var(--z3-text-3)]"><th className="py-1">Dia</th><th>Horário</th><th>Aula</th><th>Coach padrão</th><th>Ativa</th></tr></thead>
            <tbody>
              {(slots.data ?? []).map((s) => (
                <tr key={s.id} className="border-t border-[var(--z3-border)]">
                  <td className="py-1.5">{WEEKDAY_LABELS[s.weekday]}</td>
                  <td className="z3-digits text-lg font-bold">{s.startTime}</td>
                  <td>{s.title} · {s.durationMin} min</td>
                  <td>
                    {canAssign ? (
                      <select className="z3-input !min-h-8" value={s.defaultCoachId ?? ''} onChange={(e) => saveSlot.mutate({ ...s, defaultCoachId: e.target.value || null })} aria-label="Coach padrão">
                        <option value="">—</option>
                        {(members.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
                      </select>
                    ) : memberName(s.defaultCoachId)}
                  </td>
                  <td><input type="checkbox" disabled={!canAssign} checked={s.active} onChange={(e) => saveSlot.mutate({ ...s, active: e.target.checked })} aria-label="Ativa" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canAssign ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-6">
            <select className="z3-input" value={slot.weekday} onChange={(e) => setSlot({ ...slot, weekday: Number(e.target.value) })} aria-label="Dia">{WEEKDAY_LABELS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
            <input type="time" className="z3-input" value={slot.startTime} onChange={(e) => setSlot({ ...slot, startTime: e.target.value })} aria-label="Horário" />
            <input type="number" className="z3-input" min={5} max={240} value={slot.durationMin} onChange={(e) => setSlot({ ...slot, durationMin: Number(e.target.value) || 60 })} aria-label="Duração" />
            <input className="z3-input" value={slot.title} onChange={(e) => setSlot({ ...slot, title: e.target.value })} aria-label="Nome da aula" />
            <select className="z3-input" value={slot.defaultCoachId ?? ''} onChange={(e) => setSlot({ ...slot, defaultCoachId: e.target.value || null })} aria-label="Coach">{[<option key="" value="">Coach</option>, ...(members.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)]}</select>
            <button className="z3-btn z3-btn-dark" disabled={saveSlot.isPending} onClick={() => saveSlot.mutate(slot)}><Plus size={15} /> Horário</button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Administração
export function AdminPage() {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const canMembers = useCan('members.manage');
  const canSettings = useCan('settings.manage');
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const [form, setForm] = useState<Omit<Member, 'id'>>({ email: '', displayName: '', role: 'coach', active: true });
  const [announcements, setAnnouncements] = useState<Announcement[] | null>(null);
  const [institutional, setInstitutional] = useState<string | null>(null);
  const saveMember = useMutation({ mutationFn: (m: Omit<Member, 'id'> & { id?: string }) => backend.saveMember(m), onSuccess: () => { setForm({ email: '', displayName: '', role: 'coach', active: true }); void qc.invalidateQueries({ queryKey: timerKeys.members(backend.kind) }); } });
  const saveSettings = useMutation({
    mutationFn: async () => {
      if (announcements) await backend.putSetting('announcements', announcements.filter((a) => a.text.trim()));
      if (institutional !== null) await backend.putSetting('institutional', { message: institutional });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.settings(backend.kind) }),
  });
  const ann = announcements ?? settings.data?.announcements ?? [];
  if (!canMembers && !canSettings) return <EmptyState title="Acesso restrito">Somente administradores alteram estas configurações.</EmptyState>;
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="administração" title="Configurações do Timer">Perfis do Timer não liberam vendas, financeiro ou ocupação. Administradores continuam definidos pela allowlist existente.</PageHeader>
      <ErrorNote error={saveMember.error ?? saveSettings.error} />
      {canMembers ? (
        <Card>
          <p className="font-bold">Profissionais e perfis</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-left text-xs text-[var(--z3-text-3)]"><th className="py-1">Nome</th><th>E-mail (login Clerk)</th><th>Perfil</th><th>Ativo</th></tr></thead>
              <tbody>
                {(members.data ?? []).map((m) => (
                  <tr key={m.id} className="border-t border-[var(--z3-border)]">
                    <td className="py-1.5 font-semibold">{m.displayName}</td>
                    <td className="text-[var(--z3-text-2)]">{m.email}</td>
                    <td><select className="z3-input !min-h-8" value={m.role} onChange={(e) => saveMember.mutate({ ...m, role: e.target.value as Member['role'] })} aria-label="Perfil">{(['head_coach', 'coach'] as const).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></td>
                    <td><input type="checkbox" checked={m.active} onChange={(e) => saveMember.mutate({ ...m, active: e.target.checked })} aria-label="Ativo" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-4">
            <input className="z3-input" placeholder="Nome" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
            <input className="z3-input" type="email" placeholder="E-mail verificado no Clerk" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <select className="z3-input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Member['role'] })}>{(['coach', 'head_coach'] as const).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>
            <button className="z3-btn z3-btn-dark" disabled={!form.displayName || !form.email.includes('@') || saveMember.isPending} onClick={() => saveMember.mutate(form)}><Plus size={15} /> Adicionar</button>
          </div>
        </Card>
      ) : null}
      {canSettings ? (
        <Card className="space-y-3">
          <p className="font-bold">Avisos e mensagem institucional (TV)</p>
          {ann.map((a, i) => (
            <div key={a.id} className="flex gap-2">
              <input className="z3-input" value={a.text} maxLength={160} onChange={(e) => setAnnouncements(ann.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} aria-label={`Aviso ${i + 1}`} />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={a.active} onChange={(e) => setAnnouncements(ann.map((x, j) => (j === i ? { ...x, active: e.target.checked } : x)))} /> ativo</label>
              <button className="z3-btn z3-btn-ghost !px-3" onClick={() => setAnnouncements(ann.filter((_, j) => j !== i))} aria-label="Remover aviso"><Trash2 size={14} /></button>
            </div>
          ))}
          <button className="z3-btn z3-btn-ghost" disabled={ann.length >= 6} onClick={() => setAnnouncements([...ann, { id: crypto.randomUUID(), text: '', active: true }])}><Plus size={15} /> Aviso</button>
          <Field label="Mensagem institucional (tela de espera)"><input className="z3-input" maxLength={160} value={institutional ?? settings.data?.institutional?.message ?? ''} onChange={(e) => setInstitutional(e.target.value)} /></Field>
          <button className="z3-btn z3-btn-dark" disabled={saveSettings.isPending} onClick={() => saveSettings.mutate()}><Save size={15} /> Salvar configurações</button>
          {saveSettings.isSuccess ? <p className="text-xs text-[var(--z3-cyan-ink)]">Configurações salvas.</p> : null}
        </Card>
      ) : null}
      <Card>
        <p className="font-bold">Retenção de dados (proposta para aprovação)</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--z3-text-2)]">
          <li>Programação diária e aulas: mantidas para planejamento; arquivadas após 12 meses.</li>
          <li>Registro de sessões (início/fim, sem resultados de atletas): 90 dias.</li>
          <li>Códigos de pareamento: removidos ao expirar (10 min) ou após uso.</li>
          <li>Biblioteca: só o que for salvo explicitamente; exclusão a qualquer momento.</li>
        </ul>
        <p className="mt-2 text-xs text-[var(--z3-text-3)]">A limpeza automática ainda não está implementada — aguarda aprovação.</p>
      </Card>
    </div>
  );
}
