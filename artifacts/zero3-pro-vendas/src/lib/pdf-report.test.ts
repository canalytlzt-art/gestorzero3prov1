import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportHtml, chapterKpis, isKpiTable, kpisFromTable, parseCellNumber, pickChartColumn, type ReportDocument } from './pdf-report';

test('lê valores em reais, percentuais e contagens no formato brasileiro', () => {
  assert.equal(parseCellNumber('R$ 1.234,56'), 1234.56);
  assert.equal(parseCellNumber('45,3%'), 45.3);
  assert.equal(parseCellNumber('1.200'), 1200);
  assert.equal(parseCellNumber('-R$ 10,00'), -10);
  assert.equal(parseCellNumber('Março 2026'), null);
  assert.equal(parseCellNumber('06:00'), null);
  assert.equal(parseCellNumber('3 de 4'), null);
  assert.equal(parseCellNumber('—'), null);
});

test('escolhe a coluna do gráfico pela prioridade (líquido antes de vendas)', () => {
  const table = {
    headers: ['Produto', 'Vendas', 'Bruto', 'Líquido'],
    rows: [['Plano A', '3', 'R$ 300,00', 'R$ 280,00'], ['Plano B', '1', 'R$ 100,00', 'R$ 100,00']],
  };
  assert.equal(pickChartColumn(table), 3);
  assert.equal(pickChartColumn({ headers: ['Mês', 'Valor'], rows: [['jan', 'R$ 1,00']] }), null, 'uma linha não vira gráfico');
});

test('tabela Indicador/Resultado vira resumo do período', () => {
  const table = { headers: ['Indicador', 'Resultado'], rows: [['Vendas', '12'], ['Líquido', 'R$ 1.000,00']] };
  assert.equal(isKpiTable(table), true);
  assert.deepEqual(kpisFromTable(table), [{ label: 'Vendas', value: '12' }, { label: 'Líquido', value: 'R$ 1.000,00' }]);
});

test('sem tabela de indicadores, o resumo usa o total da tabela (sem o 100%)', () => {
  const kpis = chapterKpis([{ table: { headers: ['Modalidade', 'Faturamento bruto', '% do bruto'], rows: [['CrossFit', 'R$ 10,00', '100%']], summary: ['Total', 'R$ 10,00', '100%'] } }]);
  assert.deepEqual(kpis, [{ label: 'Faturamento bruto', value: 'R$ 10,00' }]);
});

test('a ficha traz cabeçalho com logo, período, resumo, gráfico e tabela com os mesmos valores', () => {
  const report: ReportDocument = {
    title: 'Scoreboard — Histórico de Vendas',
    period: 'Dezembro de 2026',
    filters: 'Todos os produtos',
    generatedAt: '29/12/2026 10:00',
    logoSrc: '/brand/dark.png',
    logoLightSrc: '/brand/light.png',
    kpis: [{ label: 'Líquido', value: 'R$ 380,00' }],
    charts: true,
    tables: true,
    chapters: [{
      kpis: [],
      sections: [{ title: 'Vendas por grupo', table: { headers: ['Grupo', 'Líquido'], rows: [['Planos', 'R$ 280,00'], ['Loja <b>', 'R$ 100,00']], summary: ['Total', 'R$ 380,00'] } }],
    }],
  };
  const html = buildReportHtml(report);
  assert.match(html, /class="z3r-cover"/);
  assert.match(html, /src="\/brand\/dark\.png"/);
  assert.match(html, /Dezembro de 2026/);
  assert.match(html, /Resumo do período/);
  assert.match(html, /class="z3r-chart"/);
  assert.match(html, /R\$ 380,00/);
  assert.match(html, /Loja &lt;b&gt;/, 'textos são escapados');
  assert.doesNotMatch(html, /<b>'/);
});
