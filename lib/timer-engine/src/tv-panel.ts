import { type ClockPosition, displaySeconds, formatClock } from "./clock";
import { FORMAT_LABELS } from "./model";
import { TIMEZONE } from "./schedule";

/** Estado exibido no painel de tempo fixo da TV (coluna direita). */
export type TvPanelMode = "clock" | "prep" | "paused" | "transition" | "emom" | "tabata" | "for_time" | "amrap" | "rest" | "timer";

export interface TvPanel {
  mode: TvPanelMode;
  /** Rótulo acima do número ("Começa em", "EMOM", "Trabalho"…). */
  heading: string;
  /** Número principal (m:ss ou HH:MM:SS do relógio de Brasília). */
  value: string;
  /** Linha de apoio ("Intervalo 3/10", "Rodada 2/8", "Limite 12:00"…). */
  detail: string | null;
  /** Borda pulsando 1×/s (preparação). */
  pulse: boolean;
  /** Sentido da contagem; null no relógio de Brasília. */
  direction: "up" | "down" | null;
}

const brasilia = new Intl.DateTimeFormat("pt-BR", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/** Horário de Brasília com segundos (HH:MM:SS). */
export function brasiliaTime(ms: number): string {
  return brasilia.format(new Date(ms));
}

function clockPanel(nowMs: number, heading: string, detail: string | null = null): TvPanel {
  return { mode: "clock", heading, value: brasiliaTime(nowMs), detail, pulse: false, direction: null };
}

/**
 * Painel de tempo da TV — função pura da posição do relógio e do instante atual.
 * Sem sessão, em espera ou em etapa livre mostra o relógio de Brasília com segundos.
 */
export function tvPanel(pos: ClockPosition | null, nowMs: number): TvPanel {
  if (!pos || pos.phase === "waiting" || pos.phase === "finished" || pos.phase === "cancelled" || !pos.segment) {
    return clockPanel(nowMs, "Horário de Brasília");
  }
  const seg = pos.segment;
  if (seg.format === "none") return clockPanel(nowMs, "Etapa livre", "Horário de Brasília");

  const value = formatClock(displaySeconds(pos) * 1000);
  const round = seg.round && seg.totalRounds ? `${seg.round}/${seg.totalRounds}` : null;
  let base: Omit<TvPanel, "value" | "pulse" | "direction">;
  if (seg.kind === "prep") {
    base = { mode: "prep", heading: "Começa em", detail: FORMAT_LABELS[seg.format] };
  } else if (seg.format === "emom") {
    base = seg.part
      ? { mode: "emom", heading: seg.kind === "rest" ? "Descanso" : "Trabalho", detail: `Bloco ${seg.part}${round ? ` · Volta ${round}` : ""}` }
      : { mode: "emom", heading: "EMOM", detail: round ? `Intervalo ${round}` : null };
  } else if (seg.format === "tabata") {
    base = { mode: "tabata", heading: seg.kind === "rest" ? "Descanso" : "Trabalho", detail: round ? `Rodada ${round}` : null };
  } else if (seg.format === "for_time" || seg.format === "rounds_for_time" || seg.format === "stopwatch") {
    base = { mode: "for_time", heading: FORMAT_LABELS[seg.format], detail: seg.capMs ? `Limite ${formatClock(seg.capMs)}` : "Sem limite" };
  } else if (seg.format === "amrap") {
    base = { mode: "amrap", heading: "AMRAP", detail: "Regressivo" };
  } else if (seg.kind === "rest") {
    base = { mode: "rest", heading: "Descanso", detail: round ? `Rodada ${round}` : null };
  } else {
    base = { mode: "timer", heading: seg.format === "countdown" ? "Regressivo" : FORMAT_LABELS[seg.format], detail: round ? `Rodada ${round}` : null };
  }

  if (pos.armed) {
    // V1.6: fase congelada no valor inicial, aguardando "Iniciar" do coach.
    const heading = seg.kind === "prep" ? "Preparação" : base.heading;
    return { ...base, mode: seg.kind === "prep" ? "prep" : base.mode, heading, detail: "Aguardando o coach iniciar", value, pulse: false, direction: seg.direction };
  }
  if (pos.phase === "paused") {
    return { ...base, mode: "paused", heading: "Pausado", detail: [base.heading, base.detail].filter(Boolean).join(" · "), value, pulse: false, direction: seg.direction };
  }
  if ((pos.phase === "transition" || pos.awaitingNext || pos.complete) && seg.direction === "up" && seg.kind === "work" && pos.durationMs !== null) {
    // For Time: encerrado pelo coach (tempo realizado) ou pelo limite (time cap atingido).
    const capHit = seg.capMs !== null && pos.durationMs >= seg.capMs;
    return { ...base, mode: "for_time", heading: capHit ? "Time cap atingido" : "Tempo realizado", detail: capHit ? `Limite ${formatClock(seg.capMs ?? 0)}` : "For Time concluído", value, pulse: false, direction: "up" };
  }
  if (pos.phase === "transition" || pos.awaitingNext) {
    return { ...base, mode: "transition", heading: "Aguardando o coach", detail: "Próxima etapa em instantes", value, pulse: false, direction: seg.direction };
  }
  return { ...base, value, pulse: base.mode === "prep", direction: seg.direction };
}

/** Divide uma descrição longa em páginas de até `maxLines` linhas (quebra palavras longas por largura aproximada). */
export function paginateDescription(text: string, maxLines: number, charsPerLine: number): string[] {
  const lines: string[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) {
      if (lines.length && lines[lines.length - 1] !== "") lines.push("");
      continue;
    }
    let rest = raw.trimEnd();
    while (rest.length > charsPerLine) {
      const cut = rest.lastIndexOf(" ", charsPerLine);
      const at = cut > charsPerLine * 0.4 ? cut : charsPerLine;
      lines.push(rest.slice(0, at));
      rest = rest.slice(at).trimStart();
    }
    lines.push(rest);
  }
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  if (!lines.length) return [];
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += maxLines) pages.push(lines.slice(i, i + maxLines).join("\n").trim());
  return pages.filter(Boolean);
}
