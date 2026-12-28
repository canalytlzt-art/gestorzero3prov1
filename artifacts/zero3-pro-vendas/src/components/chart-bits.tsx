import type { ReactElement, ReactNode } from 'react';
import { HIGHLIGHT_COLORS, type ChartExtremes } from '@/lib/chart-highlights';

/** Peças compartilhadas pelos gráficos: legenda de destaque e rótulos de coluna legíveis. */

export function ExtremesLegend({ extremes, best, worst, unit = 'ocupação' }: { extremes: ChartExtremes; best?: string; worst?: string; unit?: string }) {
  if (!extremes.maxKeys.size && !extremes.minKeys.size) return null;
  return <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-semibold text-[#4a5160]" data-testid="legend-chart-extremes">
    {best && <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: HIGHLIGHT_COLORS.best }} />Maior {unit}: {best}</span>}
    {worst && <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: HIGHLIGHT_COLORS.worst }} />Menor {unit}: {worst}</span>}
  </p>;
}

type LabelProps = { x?: number | string; y?: number | string; width?: number | string; height?: number | string; value?: unknown; index?: number };

/** Rótulo acima da coluna; `text` recebe o índice da linha para montar o texto (ex.: "92% · 4 dias"). */
export function topLabel(text: (index: number, value: unknown) => string | null, options: { fill?: string; fontSize?: number } = {}) {
  return function TopLabel(props: LabelProps): ReactNode {
    const { x = 0, y = 0, width = 0, index = 0, value } = props;
    const content = text(index, value);
    if (!content) return null;
    return <text x={Number(x) + Number(width) / 2} y={Number(y) - 6} textAnchor="middle" fill={options.fill ?? '#31343c'} fontSize={options.fontSize ?? 10} fontWeight={700}>{content}</text>;
  };
}

/** Rótulo à direita de uma barra horizontal. */
export function rightLabel(text: (index: number, value: unknown) => string | null, options: { fill?: string; fontSize?: number } = {}) {
  return function RightLabel(props: LabelProps): ReactNode {
    const { x = 0, y = 0, width = 0, height = 0, index = 0, value } = props;
    const content = text(index, value);
    if (!content) return null;
    return <text x={Number(x) + Number(width) + 6} y={Number(y) + Number(height) / 2} dominantBaseline="central" fill={options.fill ?? '#31343c'} fontSize={options.fontSize ?? 10} fontWeight={700}>{content}</text>;
  };
}

/** Eixo X em duas linhas: rótulo e um complemento menor (ex.: "4 dias de aula"). */
export function twoLineTick(sub: (index: number) => string | null, options: { fill?: string } = {}) {
  return function TwoLineTick(props: { x?: number | string; y?: number | string; payload?: { value?: unknown; index?: number }; index?: number }): ReactElement<SVGElement> {
    const { x = 0, y = 0, payload } = props;
    const index = payload?.index ?? props.index ?? 0;
    const second = sub(index);
    return <g transform={`translate(${Number(x)},${Number(y)})`}>
      <text x={0} y={0} dy={12} textAnchor="middle" fill={options.fill ?? '#31343c'} fontSize={10} fontWeight={600}>{String(payload?.value ?? '')}</text>
      {second && <text x={0} y={0} dy={25} textAnchor="middle" fill="#7b808b" fontSize={9}>{second}</text>}
    </g>;
  };
}
