// Prévia local (backend demo, BroadcastChannel entre abas): Coach + TV no mesmo navegador headless.
// Confere o 03 na TvPage real (não no laboratório): visível já com a faixa de botões da TV (fora do
// cabeçalho desde cc52f11), pose por fase, pausa sincronizada e retorno após recarregar a TV.
// Uso: NODE_PATH=<tmp>/node_modules node tv-mascote-previa.cjs <porta> <pasta-prints>
const { chromium } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const port = process.argv[2] || '5233';
const out = process.argv[3] || path.join(os.tmpdir(), 'z3-tv-previa');
fs.mkdirSync(out, { recursive: true });
const base = `http://127.0.0.1:${port}`;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'z3-chrome-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
    viewport: { width: 1920, height: 1080 },
  });
  const log = [];
  let fail = 0;
  const check = (name, ok, detail = '') => { if (!ok) fail++; log.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };
  const pose = (page) => page.evaluate(() => {
    const m = document.querySelector('[data-testid=tv-mascote] .z3-mascote');
    return m ? [...m.classList].find((c) => c.startsWith('z3-m-')).slice(5) : null;
  });
  const noticeUp = (page) => page.getByText('Aviso Zero3 PRO', { exact: false }).count().then((n) => n > 0);
  // Espera o aviso institucional sair (o 03 some enquanto houver aviso na tela).
  const waitNoNotice = async (page) => { for (let i = 0; i < 30 && (await noticeUp(page)); i++) await page.waitForTimeout(500); };
  const clock = (page) => page.locator('[data-testid=tv-clock]').first().textContent().catch(() => null);

  const tv = await ctx.newPage();
  await tv.goto(`${base}/demo/tv`, { waitUntil: 'networkidle' });
  await tv.waitForSelector('[data-testid=tv-stage]');
  const coach = await ctx.newPage();
  await coach.setViewportSize({ width: 1280, height: 900 });
  await coach.goto(`${base}/demo/timer/rapido`, { waitUntil: 'networkidle' });
  await coach.waitForSelector('[data-testid=button-quick-start]');
  await coach.click('[data-testid=button-quick-start]');
  await coach.waitForSelector('[data-testid=command-center]', { timeout: 15000 });
  await tv.waitForTimeout(1500);
  const p0 = await pose(tv);
  check('preparação com a faixa de botões: 03 visível', p0 === 'aquecimento' || p0 === 'contagem', `pose=${p0}`);
  await tv.screenshot({ path: path.join(out, 'previa-1-config.jpg'), type: 'jpeg', quality: 80 });

  await tv.click('[data-testid=button-unlock-audio]');
  await tv.waitForTimeout(800);
  const setupGone = (await tv.locator('[data-testid=tv-setup-controls]').count()) === 0;
  check('Ativar som remove os botões', setupGone);
  const p1 = await pose(tv);
  check('preparação após ativar: aquecimento/contagem', p1 === 'aquecimento' || p1 === 'contagem', `pose=${p1}`);
  await tv.screenshot({ path: path.join(out, 'previa-2-preparacao.jpg'), type: 'jpeg', quality: 80 });

  await tv.waitForTimeout(11000);
  if (await noticeUp(tv)) {
    check('aviso institucional na TV: 03 oculto', (await pose(tv)) === null, `pose=${await pose(tv)}`);
    await tv.screenshot({ path: path.join(out, 'previa-3a-aviso.jpg'), type: 'jpeg', quality: 80 });
    await waitNoNotice(tv);
  }
  const p2 = await pose(tv);
  check('trabalho: esforço', p2 === 'esforco' || p2 === 'ultimo-round', `pose=${p2} relógio=${await clock(tv)}`);
  await tv.screenshot({ path: path.join(out, 'previa-3-trabalho.jpg'), type: 'jpeg', quality: 80 });

  await coach.click('[data-testid=button-pause]');
  await tv.waitForTimeout(1200);
  await waitNoNotice(tv);
  const tvPaused = await clock(tv);
  const p3 = await pose(tv);
  check('pausa no Coach chega à TV: pose pausa', p3 === 'pausa', `pose=${p3}`);
  await tv.waitForTimeout(2000);
  check('TV pausada não anda', (await clock(tv)) === tvPaused, `${tvPaused} → ${await clock(tv)}`);
  await tv.screenshot({ path: path.join(out, 'previa-4-pausa.jpg'), type: 'jpeg', quality: 80 });

  await tv.reload({ waitUntil: 'networkidle' });
  await tv.waitForSelector('[data-testid=tv-stage]');
  await tv.waitForTimeout(1200);
  check('TV recarregada volta ao mesmo relógio pausado', (await clock(tv)) === tvPaused, `${tvPaused} vs ${await clock(tv)}`);
  await tv.click('[data-testid=button-unlock-audio]');
  await tv.waitForTimeout(600);
  await waitNoNotice(tv);
  check('TV recarregada: pausa após ativar som', (await pose(tv)) === 'pausa', `pose=${await pose(tv)}`);

  await coach.click('[data-testid=button-resume], [data-testid=button-start-phase]');
  await tv.waitForTimeout(1500);
  await waitNoNotice(tv);
  const p4 = await pose(tv);
  check('retomada: volta ao esforço', p4 === 'esforco' || p4 === 'ultimo-round', `pose=${p4}`);
  await tv.screenshot({ path: path.join(out, 'previa-5-retomada.jpg'), type: 'jpeg', quality: 80 });

  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
  const report = log.join('\n') + `\n\n${log.length - fail}/${log.length} ok\n`;
  fs.writeFileSync(path.join(out, 'previa-resultado.txt'), report);
  console.log(report);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
