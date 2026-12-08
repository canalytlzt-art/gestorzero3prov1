import { applyClock, compileTimeline, displaySeconds, formatClock, initialClock, position, programContentSchema } from "../../../../../../../../Desktop/Zero3 PRO/Zero3 Gestor PRO/zero3-gestor/lib/timer-engine/src/index";
const content = programContentSchema.parse({ defaultPrepSec: 10, blocks: [
  { id: "brief", category: "briefing", name: "Briefing", timer: { format: "none" } },
  { id: "wod", category: "wod", name: "AMRAP", timer: { format: "amrap", durationSec: 600 } },
] });
const segs = compileTimeline(content);
const T0 = Date.UTC(2026, 11, 9, 9, 0, 0);
const S = 1000;
let clock = initialClock();
const step = (at: number, cmd: any) => { const r = applyClock(segs, clock, cmd, T0 + at * S); clock = r.state; return r.ok; };
const show = (at: number) => { const p = position(segs, clock, T0 + at * S); return `t=${at}s fase=${p.phase} seg=${p.segment?.kind}/${p.segment?.format} exibe=${formatClock(displaySeconds(p) * 1000)} status=${clock.status}`; };
console.log("timeline:", segs.map((s) => `${s.kind}:${s.format}:${s.durationMs}`).join(" | "));
step(0, { action: "start" });
console.log("Coach toca Iniciar (Briefing livre)  ", show(0));
step(60, { action: "stepNext", expectSegment: 0 });
console.log("Coach toca Avançar etapa (AMRAP)     ", show(60));
console.log("Coach explica o treino por 20 s       ", show(80));
console.log("Coach explica 30 s (pronto p/ iniciar)", show(90));
