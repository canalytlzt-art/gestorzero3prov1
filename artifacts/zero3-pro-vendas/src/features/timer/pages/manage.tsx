import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { BookCopy, CalendarPlus, Copy, ExternalLink, KeyRound, MonitorPlay, Plus, Power, RefreshCw, Save, Star, Trash2, Volume2 } from 'lucide-react';
import { ROLE_LABELS, WEEKDAY_LABELS, zonedParts } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { useRoom } from '../live/use-room';
import { sharedAudio } from '../audio/audio-engine';
import { BlockView } from '../components/block-view';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader } from '../components/ui';
import type { Member, Room, Slot } from '../backend/types';
import { MembersAccessTable, PendingAccessCard } from '../components/access-admin';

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
          <p className="mt-1 text-xs text-[var(--z3-text-3)]">Cada sala é a categoria de local no calendário e na semana. Renomear mantém aulas, grade e TVs vinculadas (o vínculo é pelo ID).</p>
          <ul className="mt-2 space-y-1 text-sm">{(rooms.data ?? []).map((r) => <RoomRow key={r.id} room={r} canEdit={canRooms} tvHref={`${tvPath}?sala=${r.id}`} />)}</ul>
          {canRooms ? (
            <div className="mt-3 flex gap-2"><input className="z3-input" placeholder="Nome da sala" value={roomName} onChange={(e) => setRoomName(e.target.value)} /><button className="z3-btn z3-btn-dark" disabled={!roomName.trim() || addRoom.isPending} onClick={() => addRoom.mutate()}><Plus size={15} /> Sala</button></div>
          ) : null}
        </Card>
        {canRooms ? (
          <Card>
            <p className="flex items-center gap-2 font-bold"><KeyRound size={16} /> Parear TV por código (legado)</p>
            <p className="mt-1 text-xs text-[var(--z3-text-3)]">Prefira a <b>Tela da TV</b> de cada sala (link fixo, sem código). O pareamento continua valendo para as TVs que já funcionam: abra <code>{tvPath}</code> na TV e digite o código exibido (expira em 10 minutos).</p>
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

function RoomRow({ room, canEdit, tvHref }: { room: Room; canEdit: boolean; tvHref: string }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [name, setName] = useState<string | null>(null);
  const [tvOpen, setTvOpen] = useState(false);
  const save = useMutation({
    mutationFn: () => backend.saveRoom({ id: room.id, name: (name ?? room.name).trim(), active: room.active }),
    onSuccess: () => {
      setName(null);
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind] });
    },
  });
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--z3-border)] px-3 py-1.5" data-testid={`room-${room.id}`}>
      {name === null ? <span className="font-semibold">{room.name}</span> : (
        <input className="z3-input !min-h-8 flex-1" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Novo nome da sala" data-testid="input-room-name" />
      )}
      <span className="flex items-center gap-2">
        {canEdit && name === null ? <button className="text-xs font-semibold underline" onClick={() => setName(room.name)} data-testid="button-rename-room">Renomear</button> : null}
        {name !== null ? <button className="z3-btn z3-btn-dark !min-h-8" disabled={!name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="button-save-room"><Save size={14} /> Salvar</button> : null}
        {name !== null ? <button className="text-xs underline" onClick={() => setName(null)}>Cancelar</button> : null}
        {canEdit ? <button className="text-xs font-semibold underline" onClick={() => setTvOpen((x) => !x)} data-testid="button-room-tv-link"><MonitorPlay size={13} className="mr-1 inline" />Tela da TV</button> : (
          <a className="text-xs underline" href={tvHref} target="_blank" rel="noreferrer">abrir TV</a>
        )}
      </span>
      {save.error ? <span className="w-full text-xs text-red-700">{(save.error as Error).message}</span> : null}
      {canEdit && tvOpen ? <DisplayLinkPanel roomId={room.id} /> : null}
    </li>
  );
}

/**
 * Tela da TV por link fixo (Administrativo → Salas). O link fica vinculado ao ID permanente da sala:
 * renomear não muda. Desativar bloqueia a exibição por link (inclusive TVs abertas) sem pausar o treino.
 * O token não é exibido na tela, só copiado.
 */
function DisplayLinkPanel({ roomId }: { roomId: string }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const key = ['timer', backend.kind, 'display-link', roomId];
  const link = useQuery({ queryKey: key, queryFn: () => backend.getDisplayLink(roomId), staleTime: 0, gcTime: 0 });
  const [copied, setCopied] = useState<string | null>(null);
  const set = (data: Awaited<ReturnType<typeof backend.getDisplayLink>>) => qc.setQueryData(key, data);
  const toggle = useMutation({ mutationFn: (active: boolean) => backend.setDisplayLinkActive(roomId, active), onSuccess: set });
  const rotate = useMutation({ mutationFn: () => backend.rotateDisplayLink(roomId), onSuccess: (d) => { set(d); setCopied(null); } });
  const url = link.data?.path ? `${window.location.origin}${link.data.path}` : null;
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied('Link copiado. Abra na TV (qualquer rede); não precisa de login nem código.');
    } catch {
      setCopied('Não foi possível copiar automaticamente neste navegador.');
    }
  };
  const d = link.data;
  return (
    <div className="mt-2 w-full rounded-xl border border-[var(--z3-border)] bg-[var(--z3-surface-2)] p-3" data-testid={`display-link-${roomId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold">Tela da TV</p>
        {d ? <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${d.active ? 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]' : 'bg-amber-100 text-amber-900'}`} data-testid="display-link-state">{d.active ? 'Ativa' : 'Desativada'} · link v{d.version}</span> : null}
      </div>
      <p className="mt-1 text-xs text-[var(--z3-text-3)]">Link fixo desta sala para qualquer TV ou navegador, sem login. Quem tiver o link vê só a tela desta sala (sem comandos). Desativar não pausa o treino; gerar novo link invalida o anterior na hora.</p>
      {link.isLoading ? <div className="skeleton mt-2 h-9 rounded-lg" /> : null}
      <ErrorNote error={link.error ?? toggle.error ?? rotate.error} />
      {d ? (
        <>
          <p className="mt-2 truncate rounded-lg bg-[var(--z3-surface)] px-2 py-1.5 font-mono text-xs text-[var(--z3-text-2)]" data-testid="display-link-masked">{window.location.origin}{d.path?.split('#')[0]}#tv=••••••••</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="z3-btn z3-btn-primary !min-h-9" disabled={!url} onClick={() => void copy()} data-testid="display-link-copy"><Copy size={14} /> Copiar link</button>
            <button className="z3-btn z3-btn-ghost !min-h-9" disabled={!url || !d.active} onClick={() => url && window.open(url, '_blank', 'noopener,noreferrer')} data-testid="display-link-preview"><ExternalLink size={14} /> Abrir prévia</button>
            <ConfirmButton confirmLabel={d.active ? 'Desativar a tela agora' : 'Ativar a tela'} onConfirm={() => toggle.mutate(!d.active)}><Power size={14} /> {d.active ? 'Desativar tela' : 'Ativar tela'}</ConfirmButton>
            <ConfirmButton confirmLabel="Gerar novo link (o atual para de funcionar)" onConfirm={() => rotate.mutate()}><RefreshCw size={14} /> Gerar novo link</ConfirmButton>
          </div>
          {copied ? <p className="mt-2 text-xs text-[var(--z3-cyan-ink)]" data-testid="display-link-copied">{copied}</p> : null}
        </>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ Administração
export function AdminPage() {
  const { backend, base } = useTimer();
  const qc = useQueryClient();
  const canMembers = useCan('members.manage');
  const canSettings = useCan('settings.manage');
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const [form, setForm] = useState<Omit<Member, 'id'>>({ email: '', displayName: '', role: 'coach', active: true });
  const [institutional, setInstitutional] = useState<string | null>(null);
  const saveMember = useMutation({ mutationFn: (m: Omit<Member, 'id'> & { id?: string }) => backend.saveMember(m), onSuccess: () => { setForm({ email: '', displayName: '', role: 'coach', active: true }); void qc.invalidateQueries({ queryKey: timerKeys.members(backend.kind) }); } });
  const saveSettings = useMutation({
    mutationFn: async () => {
      if (institutional !== null) await backend.putSetting('institutional', { message: institutional });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.settings(backend.kind) }),
  });
  if (!canMembers && !canSettings) return <EmptyState title="Acesso restrito">Somente administradores alteram estas configurações.</EmptyState>;
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="administração" title="Configurações do Timer">Perfis do Timer não liberam vendas, financeiro ou ocupação. Administradores continuam definidos pela allowlist existente.</PageHeader>
      <ErrorNote error={saveMember.error ?? saveSettings.error} />
      {canMembers ? <PendingAccessCard /> : null}
      {canMembers ? (
        <Card>
          <p className="font-bold">Profissionais e perfis</p>
          <MembersAccessTable members={members.data ?? []} onSaveRole={(m, role) => saveMember.mutate({ ...m, role })} />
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
          <p className="font-bold">Mensagem institucional (tela de espera da TV)</p>
          <p className="text-xs text-[var(--z3-text-3)]">Os avisos institucionais com agenda (frequência, duração, salas e animação) ficam em <Link href={`${base}/avisos`} className="font-semibold text-[var(--z3-select-ink)] underline">Configurações → Avisos institucionais e TV</Link>.</p>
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
