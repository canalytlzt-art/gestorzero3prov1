import { type BlockInput, addDays, programContentSchema, weekStart, zonedParts } from '@workspace/timer-engine';
import type { Member, Program, Room, Slot, Template } from './types';

/** DADOS FICTÍCIOS para a prévia local. Nenhum dado real de produção é usado. */
let seq = 0;
const id = (prefix: string) => `${prefix}-demo-${(++seq).toString(36)}`;
const b = (input: Partial<BlockInput> & Pick<BlockInput, 'timer' | 'category'>): BlockInput => ({ id: id('blk'), ...input });

export const DEMO_ROOM: Room = { id: 'room-demo-box', name: 'Box Principal (demo)', active: true };
/** Segunda sala fictícia: permite testar o isolamento entre salas na prévia. */
export const DEMO_ROOM_2: Room = { id: 'room-demo-sala2', name: 'Sala 2 (demo)', active: true };
export const DEMO_ROOMS: Room[] = [DEMO_ROOM, DEMO_ROOM_2];

export const DEMO_MEMBERS: Member[] = [
  { id: 'mem-ana', email: 'ana.headcoach@exemplo.invalid', displayName: 'Ana (Head Coach)', role: 'head_coach', active: true },
  { id: 'mem-bruno', email: 'bruno.coach@exemplo.invalid', displayName: 'Bruno', role: 'coach', active: true },
  { id: 'mem-carla', email: 'carla.coach@exemplo.invalid', displayName: 'Carla', role: 'coach', active: true },
  { id: 'mem-diego', email: 'diego.coach@exemplo.invalid', displayName: 'Diego', role: 'coach', active: true },
];

export function demoSlots(): Slot[] {
  const rows: Array<[number, string, string]> = [];
  for (let wd = 1; wd <= 5; wd += 1) {
    rows.push([wd, '06:00', 'mem-bruno'], [wd, '07:00', 'mem-carla'], [wd, '08:00', 'mem-diego'], [wd, '12:00', 'mem-bruno'], [wd, '18:00', 'mem-ana'], [wd, '19:00', 'mem-carla']);
  }
  rows.push([6, '09:00', 'mem-ana']);
  const main = rows.map(([weekday, startTime, coach]) => ({
    id: `slot-${weekday}-${startTime.replace(':', '')}`,
    roomId: DEMO_ROOM.id,
    weekday,
    startTime,
    durationMin: 60,
    title: weekday === 6 ? 'Open Box' : 'CrossFit',
    defaultCoachId: coach,
    // Capacidade fictícia; 19:00 fica sem capacidade para exibir "não informada".
    capacity: startTime === '19:00' ? null : 18,
    active: true,
  }));
  return [...main, ...demoSlotsRoom2()];
}

/** Horários da Sala 2 (fictícios). */
export function demoSlotsRoom2(): Slot[] {
  const out: Slot[] = [];
  for (let wd = 1; wd <= 5; wd += 1) {
    for (const [startTime, coach] of [['07:00', 'mem-diego'], ['18:00', 'mem-bruno']] as const) {
      out.push({ id: `slot2-${wd}-${startTime.replace(':', '')}`, roomId: DEMO_ROOM_2.id, weekday: wd, startTime, durationMin: 60, title: 'LPO', defaultCoachId: coach, active: true, capacity: 12 });
    }
  }
  return out;
}

function dayContent(variant: number) {
  const wods = [
    b({ category: 'wod', name: 'WOD', timer: { format: 'amrap', durationSec: 12 * 60 }, description: 'AMRAP 12\n10 Thrusters\n12 Chest-to-Bar\n15 cal Row', variants: { rx: 'Thruster 43/30 kg', scaled: 'Thruster 30/20 kg · Pull-up com elástico', beginner: 'Thruster com PVC · Ring Row' }, movements: [
      { id: id('mv'), name: 'Thrusters', movementId: 'thruster', reps: '10', load: '43/30 kg' },
      { id: id('mv'), name: 'Chest-to-Bar', movementId: 'chest-to-bar', reps: '12' },
      { id: id('mv'), name: 'Row', movementId: 'row', calories: '15', unit: 'cal' },
    ], coachNotes: 'Lembrar de checar a pegada dos iniciantes no C2B.' }),
    b({ category: 'wod', name: 'EMOM', timer: { format: 'emom', intervalSec: 60, intervals: 12, labels: ['12 Wall Ball', '10 Burpee', '14 cal Bike'] }, description: 'EMOM 12\nMin 1: 12 Wall Ball\nMin 2: 10 Burpees\nMin 3: 14 cal Bike', variants: { rx: 'Wall ball 9/6 kg', scaled: 'Wall ball 6/4 kg', beginner: '' } }),
    b({ category: 'wod', name: 'For Time', timer: { format: 'for_time', capSec: 15 * 60 }, description: '21-15-9 For Time\nDeadlift 100/70 kg\nBurpee Over Bar\nTime cap 15 min', variants: { rx: 'Deadlift 100/70 kg', scaled: 'Deadlift 70/50 kg', beginner: 'Kettlebell Deadlift' } }),
    b({ category: 'condicionamento', name: 'Tabata', timer: { format: 'tabata', workSec: 20, restSec: 10, rounds: 8 }, description: 'Tabata\nAir Squat / Push-up alternados' }),
  ];
  return programContentSchema.parse({
    defaultPrepSec: 10,
    blocks: [
      b({ category: 'briefing', name: 'Briefing', timer: { format: 'none' }, plannedSec: 180, description: 'Apresentação do treino e ajustes de carga.' }),
      b({ category: 'mobilidade', name: 'Mobilidade', timer: { format: 'countdown', durationSec: 5 * 60 }, prepSec: 0, transition: 'confirm', description: 'Quadril, tornozelo e ombros.' }),
      b({ category: 'aquecimento', name: 'Aquecimento', timer: { format: 'countdown', durationSec: 8 * 60 }, prepSec: 5, description: '3 rounds\n200 m Run\n10 Air Squat\n10 PVC Pass-through', transition: 'manual' }),
      b({ category: 'forca', name: variant % 2 ? 'Back Squat' : 'Power Clean', timer: { format: 'strength', sets: 5, restSec: 120, workSec: null }, plannedSec: 720, description: variant % 2 ? 'Back Squat 5x5 @ 75%' : 'Power Clean 5x3 @ 70%' }),
      wods[variant % wods.length],
      b({ category: 'volta_calma', name: 'Volta à calma', timer: { format: 'countdown', durationSec: 5 * 60 }, prepSec: 0, description: 'Mobilidade de quadril e ombros.' }),
    ],
  });
}

export function demoPrograms(): Program[] {
  const today = zonedParts(Date.now()).date;
  const start = weekStart(today);
  const now = new Date().toISOString();
  const out: Program[] = [];
  for (let i = 0; i < 6; i += 1) {
    const date = addDays(start, i);
    out.push({ id: id('prg'), date, title: `Treino ${['de segunda', 'de terça', 'de quarta', 'de quinta', 'de sexta', 'de sábado'][i]}`, status: 'published', kind: 'main', publishAt: null, content: dayContent(i), revision: 1, updatedAt: now, updatedBy: 'demo' });
    // Treino alternativo publicado no mesmo dia (não substitui o principal).
    out.push({ id: id('prg'), date, title: 'Técnica de levantamento (alternativo)', status: 'published', kind: 'alternative', publishAt: null, content: programContentSchema.parse({ blocks: [
      b({ category: 'tecnica', name: 'Técnica de Snatch', timer: { format: 'emom', intervalSec: 90, intervals: 8, labels: [] }, description: 'E90S × 8: 2 Hang Snatch + 1 Snatch' }),
      b({ category: 'forca', name: 'Overhead Squat', timer: { format: 'strength', sets: 4, restSec: 120, workSec: null }, plannedSec: 600, description: 'Overhead Squat 4x3' }),
    ] }), revision: 1, updatedAt: now, updatedBy: 'demo' });
  }
  // Próxima semana: rascunhos (não aparecem na TV nem para coaches).
  for (let i = 0; i < 3; i += 1) {
    const date = addDays(start, 7 + i);
    out.push({ id: id('prg'), date, title: `Rascunho ${i + 1}`, status: 'draft', kind: 'main', publishAt: null, content: dayContent(i + 1), revision: 1, updatedAt: now, updatedBy: 'demo' });
  }
  return out;
}

export function demoTemplates(): Template[] {
  const now = new Date().toISOString();
  return [
    { id: 'tpl-demo-fran', name: 'Benchmark 21-15-9 (demo)', category: 'wod', description: 'Modelo salvo explicitamente para reutilização.', favorite: true, kind: 'workout', ownerId: 'demo', updatedAt: now, content: programContentSchema.parse({ blocks: [b({ category: 'wod', name: '21-15-9', timer: { format: 'for_time', capSec: 10 * 60 }, description: '21-15-9 For Time\nThruster\nPull-up' })] }) },
    { id: 'tpl-demo-emom', name: 'EMOM 10 (timer rápido)', category: 'quick', description: 'Favorito de cronômetro.', favorite: true, kind: 'quick_timer', ownerId: 'demo', updatedAt: now, content: programContentSchema.parse({ blocks: [b({ category: 'wod', name: 'EMOM 10', timer: { format: 'emom', intervalSec: 60, intervals: 10, labels: [] } })] }) },
  ];
}
