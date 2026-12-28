// Verifica o 03 no cabeçalho da TV (laboratório da prévia): presença por estado e ausência de sobreposição.
// Uso: NODE_PATH=<tmp>/node_modules node tv-mascote-check.cjs <porta> <pasta-prints>
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const os = require('os');

const port = process.argv[2] || '5231';
const out = process.argv[3] || path.join(__dirname, 'tv-mascote');
fs.mkdirSync(out, { recursive: true });

const sizes = [
  [1920, 1080],
  [1280, 720],
  [1080, 1920],
  [3840, 2160],
];
// [nome, query, pose esperada (classe z3-m-*) ou null quando o 03 deve sumir]
const cases = [
  ['preparacao', 'estado=preparacao', 'aquecimento'],
  ['preparacao-contagem', 'estado=preparacao&ajuste=5.5', 'contagem'],
  ['andamento', 'estado=andamento', 'esforco'],
  ['andamento-longo', 'estado=andamento&longo=1', 'esforco'],
  ['descanso', 'estado=descanso', 'descanso'],
  ['ultimo-round', 'estado=ultimo-round&ajuste=-7.5', 'ultimo-round'],
  ['ultimo-round-8s', 'estado=ultimo-round', 'esforco'],
  ['concluido', 'estado=concluido', 'concluido'],
  ['pausado', 'estado=pausado', 'pausa'],
  ['rapido', 'estado=rapido', 'esforco'],
  ['transicao-alerta', 'estado=transicao', null],
  ['andamento-aviso-band', 'estado=andamento&aviso=band', null],
  ['andamento-aviso-side', 'estado=andamento&aviso=side', null],
  ['pausado-aviso-fullscreen', 'estado=pausado&aviso=fullscreen', null],
  ['espera', 'estado=espera', null],
  ['andamento-com-botoes-config', 'estado=andamento&controles=1', 'esforco'],
  ['preparacao-com-botoes-config', 'estado=preparacao&controles=1', 'aquecimento'],
  ['andamento-offline-com-botoes', 'estado=andamento&controles=1&offline=1', 'esforco'],
  ['andamento-offline', 'estado=andamento&offline=1', 'esforco'],
  ['andamento-longo-offline-com-botoes', 'estado=andamento&longo=1&controles=1&offline=1', 'esforco'],
  ['preparacao-longo-offline-com-botoes', 'estado=preparacao&longo=1&controles=1&offline=1', 'aquecimento'],
];
const OTHERS = ['tv-time-panel', 'tv-header-actions', 'tv-transition-warning', 'tv-step-info', 'tv-sequence', 'tv-next-step', 'tv-offline'];

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'z3-chrome-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await ctx.newPage();
  const rows = [];
  let fail = 0;
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    for (const [name, q, pose] of cases) {
      await page.goto(`http://127.0.0.1:${port}/demo/tv-lab?${q.includes("controles=") ? q : q + "&controles=0"}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid=tv-stage]');
      // Espera o ajuste da coluna da etapa estabilizar (atributos iguais em leituras seguidas), não um tempo fixo.
      const fitState = () => page.evaluate(() => { const si = document.querySelector('[data-testid=tv-step-info]'); return si ? `${si.dataset.descLines}|${si.dataset.titleLines}|${si.dataset.compact ?? ''}` : '-'; });
      for (let prev = await fitState(), i = 0; i < 40; i++) { await page.waitForTimeout(100); const cur = await fitState(); if (cur === prev) break; prev = cur; }
      const r = await page.evaluate((OTHERS) => {
        const rect = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
        const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
        const tt = document.querySelector("[data-testid=tv-header-title]"); const trunc = tt ? tt.scrollWidth > tt.clientWidth + 1 : false;
        const dd = document.querySelector("[data-testid=tv-description]"); const si = document.querySelector("[data-testid=tv-step-info]"); const clip = Math.max(dd ? dd.scrollHeight - dd.clientHeight : 0, si ? si.scrollHeight - si.clientHeight : 0, 0);
        // Linhas de descrição realmente visíveis (altura do texto dentro da área, em linhas inteiras).
        const dt = document.querySelector('[data-testid=tv-description-text]');
        const descVis = si ? (dt && dd ? Math.floor(Math.min(dt.getBoundingClientRect().height, dd.clientHeight) / parseFloat(getComputedStyle(dt).lineHeight) + 0.05) : 0) : null;
        const m = document.querySelector('[data-testid=tv-mascote] .z3-mascote');
        if (!m) return { pose: null, trunc, clip, descVis };
        const mr = rect(m);
        const overlaps = [];
        for (const id of OTHERS) for (const el of document.querySelectorAll(`[data-testid=${id}]`)) if (hit(mr, rect(el))) overlaps.push(id);
        // Demais itens do cabeçalho (logo, títulos, selo de fase, relógio): irmãos do 03.
        const header = document.querySelector('[data-testid=tv-stage] header');
        for (const el of header.querySelectorAll('p, img, svg, button, span')) {
          if (el.closest('[data-testid=tv-mascote]')) continue;
          if (hit(mr, rect(el))) overlaps.push(el.tagName + ':' + (el.textContent || '').slice(0, 20));
        }
        // Avisos em faixa/lateral/tela cheia (sem testid comum): elementos com role=status/dialog/alert.
        for (const el of document.querySelectorAll('[role=status],[role=dialog],[role=alert]')) if (hit(mr, rect(el))) overlaps.push('aviso');
        const hr = rect(header);
        const inside = mr.t >= hr.t - 0.5 && mr.b <= hr.b + 0.5 && mr.l >= 0 && mr.r <= window.innerWidth + 0.5;
        const pose = [...m.classList].find((c) => c.startsWith('z3-m-'))?.slice(5) ?? '?';
        return { pose, trunc, clip, descVis, overlaps, inside, w: Math.round(mr.r - mr.l), h: Math.round(mr.b - mr.t) };
      }, OTHERS);
      const expected = pose;
      const ok = r.clip <= 1 && (r.descVis === null || r.descVis >= 1) && r.pose === expected && (!r.overlaps || r.overlaps.length === 0) && (r.pose === null || r.inside);
      if (!ok) fail++;
      const file = `${w}x${h}-${name}.jpg`;
      await page.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 80 });
      rows.push(`${ok ? 'OK  ' : 'FAIL'} ${w}x${h} ${name}: esperado=${expected} obtido=${r.pose}${r.pose ? ` ${r.w}x${r.h}px no cabeçalho=${r.inside} sobreposições=${JSON.stringify(r.overlaps)}` : ''} títuloTruncado=${r.trunc} descriçãoCortada=${r.clip}px descriçãoVisível=${r.descVis === null ? 'n/a' : r.descVis + ' linha(s)'}`);
    }
  }
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
  const report = rows.join('\n') + `\n\n${rows.length - fail}/${rows.length} ok\n`;
  fs.writeFileSync(path.join(out, 'resultado.txt'), report);
  console.log(report);
  process.exit(fail ? 1 : 0);
})();
