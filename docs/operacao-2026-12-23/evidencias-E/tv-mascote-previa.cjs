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
  const clock = (page) => page.locator('[data-testid=tv-clock]').first().textContent().catch(() => null);

  // Espera por condição (não por tempo fixo): consulta a cada 100 ms até `ms`.
  const until = async (fn, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 80 });
  const WORK = ['esforco', 'ultimo-round'];
  const PREP = ['aquecimento', 'contagem'];
  let noticeChecked = false;
  // Espera uma das poses; se um aviso institucional aparecer no caminho, confere uma vez que o 03 some com ele.
  const waitPose = (page, list, ms = 20000) => until(async () => {
    if (await noticeUp(page)) {
      if (!noticeChecked) {
        noticeChecked = true;
        check('aviso institucional na TV: 03 oculto', (await pose(page)) === null, `pose=${await pose(page)}`);
        await shot(page, 'previa-3a-aviso');
      }
      return false;
    }
    return list.includes(await pose(page));
  }, ms);
  const setupGone = (page) => until(async () => (await page.locator('[data-testid=tv-setup-controls]').count()) === 0, 10000);

  const tv = await ctx.newPage();
  await tv.goto(`${base}/demo/tv`, { waitUntil: 'networkidle' });
  await tv.waitForSelector('[data-testid=tv-stage]');
  const coach = await ctx.newPage();
  await coach.setViewportSize({ width: 1280, height: 900 });
  await coach.goto(`${base}/demo/timer/rapido`, { waitUntil: 'networkidle' });
  await coach.waitForSelector('[data-testid=button-quick-start]');
  await coach.click('[data-testid=button-quick-start]');
  await coach.waitForSelector('[data-testid=command-center]', { timeout: 15000 });
  check('preparação com a faixa de botões: 03 visível', await waitPose(tv, PREP, 8000), `pose=${await pose(tv)}`);
  await shot(tv, 'previa-1-config');

  await tv.click('[data-testid=button-unlock-audio]');
  check('Ativar som remove os botões', await setupGone(tv));
  check('preparação após ativar: aquecimento/contagem', await waitPose(tv, PREP, 5000), `pose=${await pose(tv)}`);
  await shot(tv, 'previa-2-preparacao');

  check('trabalho: esforço', await waitPose(tv, WORK, 30000), `pose=${await pose(tv)} relógio=${await clock(tv)}`);
  await shot(tv, 'previa-3-trabalho');
  // O relógio de trabalho precisa andar antes da pausa (condição, não tempo fixo).
  const workStart = await clock(tv);
  check('relógio de trabalho anda na TV', await until(async () => (await clock(tv)) !== workStart, 10000), `${workStart} → ${await clock(tv)}`);

  await coach.click('[data-testid=button-pause]');
  check('pausa no Coach chega à TV: pose pausa', await waitPose(tv, ['pausa'], 20000), `pose=${await pose(tv)}`);
  const tvPaused = await clock(tv);
  await tv.waitForTimeout(2000); // intencional: confere que o relógio pausado não anda
  check('TV pausada não anda', (await clock(tv)) === tvPaused, `${tvPaused} → ${await clock(tv)}`);
  await shot(tv, 'previa-4-pausa');

  await tv.reload({ waitUntil: 'networkidle' });
  await tv.waitForSelector('[data-testid=tv-stage]');
  check('TV recarregada volta ao mesmo relógio pausado', await until(async () => (await clock(tv)) === tvPaused, 10000), `${tvPaused} vs ${await clock(tv)}`);
  await tv.click('[data-testid=button-unlock-audio]');
  await setupGone(tv);
  check('TV recarregada: pausa após ativar som', await waitPose(tv, ['pausa'], 20000), `pose=${await pose(tv)}`);

  await coach.click('[data-testid=button-resume], [data-testid=button-start-phase]');
  check('retomada: volta ao esforço', await waitPose(tv, WORK, 20000), `pose=${await pose(tv)}`);
  await shot(tv, 'previa-5-retomada');

  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
  const report = log.join('\n') + `\n\n${log.length - fail}/${log.length} ok\n`;
  fs.writeFileSync(path.join(out, 'previa-resultado.txt'), report);
  console.log(report);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
