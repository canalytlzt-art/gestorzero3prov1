// Execute a partir da raiz, com a prévia local recém-iniciada e playwright-core no NODE_PATH.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const port = Number(process.argv[2] || 5197);
const base = 'http://127.0.0.1:' + port;
const output = resolve('docs/operacao-2026-12-23');

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      locale: 'pt-BR',
    });
    page.setDefaultTimeout(15000);
    const id = (name) => page.getByTestId(name);
    const visit = async (path) => {
      await page.goto(base + path);
      await page
        .getByText('Prévia local · dados fictícios', { exact: true })
        .waitFor();
    };
    const capture = async (name, selector) => {
      const pose = page.locator(selector + ' svg');
      await pose.waitFor();
      await pose.evaluate(async (el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
      );
      await page.screenshot({ path: resolve(output, 'C-' + name + '.png') });
    };
    await visit('/');
    const goal = id('summary-goal');
    await id('summary-goal-pct').waitFor();
    const remaining = (await goal.innerText()).match(/faltam R\$\s*([\d.,]+)/);
    assert.ok(remaining, 'Reinicie a prévia com saldo abaixo da meta');
    const cents = Number(remaining[1].replace(/\D/g, ''));
    assert.ok(cents > 1);
    const sale = async (name, amount) => {
      await id('input-sale-product').fill(name);
      await id('input-sale-unit-amount').fill(
        (amount / 100).toFixed(2).replace('.', ','),
      );
      await id('button-sale-submit').click();
    };
    await sale('Simulação mensal', cents - 1);
    await goal.getByText(/faltam R\$\s*0,01/).waitFor();
    assert.equal(await page.locator('.z3-m-meta').count(), 0);
    console.log('A um centavo da meta', await goal.innerText());
    await sale('Complemento mensal', 1);
    await goal.getByText(/meta atingida/i).waitFor();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await capture('meta', '.z3-m-meta');
    console.log('Meta exata', await goal.innerText());
    await page.reload();
    await goal.getByText(/meta atingida/i).waitFor();
    assert.equal(await page.locator('.z3-m-meta').count(), 0);
    await visit('/ocupacao');
    const field = (name) => id('input-occupancy-' + name);
    const submit = () => id('button-submit-occupancy').click();
    const status = id('status-occupancy-form-success');
    const name = 'Turma Corte 03';
    await field('start-time').fill('21:37');
    await field('presences').fill('17');
    await field('capacity').fill('18');
    await field('class').fill(name);
    await submit();
    await status.waitFor();
    assert.equal(await page.locator('.z3-m-lotado').count(), 0);
    await id('button-toggle-occupancy-details').click();
    const row = page.getByRole('listitem').filter({ hasText: name });
    await row.getByText(/17\/18/).waitFor();
    const edit = async () => {
      await row.locator('[data-testid^="button-edit-occupancy-"]').click();
      await id('text-occupancy-editing').waitFor();
    };
    await edit();
    await field('presences').fill('18');
    await submit();
    await row.getByText(/18\/18/).waitFor();
    await status.getByText(/Aula lotada/).waitFor();
    await status.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await capture('lotado', '.z3-m-lotado');
    console.log('Última vaga', await row.innerText(), await status.innerText());
    await edit();
    await field('class').fill(name + ' revisada');
    await submit();
    await status.waitFor();
    assert.equal(await page.locator('.z3-m-lotado').count(), 0);
    console.log('Edição sem nova lotação passou');
    const changePresences = async (count) => {
      await edit();
      await field('presences').fill(String(count));
      await submit();
      await row.getByText(new RegExp(count + '/18')).waitFor();
      await status.waitFor();
    };
    await changePresences(17);
    assert.equal(await page.locator('.z3-m-lotado').count(), 0);
    await changePresences(19);
    await status.locator('.z3-m-lotado svg').waitFor();
    console.log(
      'Ultrapassou a capacidade de 17 para 19',
      await row.innerText(),
    );
    await changePresences(20);
    assert.equal(await page.locator('.z3-m-lotado').count(), 0);
    await field('start-time').fill('21:58');
    await field('presences').fill('20');
    await field('capacity').fill('18');
    await field('class').fill('Turma extra');
    await submit();
    await status.locator('.z3-m-lotado svg').waitFor();
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Turma extra' })
      .getByText(/20\/18/)
      .waitFor();
    console.log('Criação acima da capacidade e edição sem repetir passaram');
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
