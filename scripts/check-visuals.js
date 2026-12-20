// Run after npm run build. Exercise the actual bundled shaders without network access.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('../dist/index.html', import.meta.url).href);

  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const pressed = name => button(name).getAttribute('aria-pressed');
  const frames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const switches = page.getByRole('checkbox');
  assert.equal(await pressed('Real light'), 'false');
  assert.equal(await pressed('True scale'), 'false');
  await button('Visuals').click();
  assert.equal(await switches.count(), 6);
  for (const box of await switches.all()) {
    assert.equal(await box.isChecked(), false);
    await box.check();
  }
  await button('Events').click();
  await button(/Encke at perihelion/).click();
  await frames();

  for (const trueScale of [false, true]) {
    if (trueScale) await button('True scale').click();
    for (const realLight of [true, false]) {
      await button('Real light').click();
      await button('Tour').click();
      await button(/Grand tour/).click();
      await button('Pause tour').click();
      for (let stop = 1; stop < 10; stop++) {
        await button('Next stop').click();
        await frames();
      }
      await page.getByRole('heading', { name: 'Pluto' }).waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await pressed('Real light'), String(realLight));
      assert.equal(await pressed('True scale'), String(trueScale));
      await page.getByRole('heading', { name: '2P/Encke' }).waitFor();
    }
  }
  await button('Visuals').click();
  for (const box of await switches.all()) {
    assert(await box.isChecked());
    await box.uncheck();
  }
  await frames();
  assert.deepEqual(errors, []);
  console.log('Offline visual effects and tour passed at both scales and both light settings.');
} finally {
  await browser.close();
}
