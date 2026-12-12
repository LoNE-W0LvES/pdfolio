const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { PDFDocument } = require('pdf-lib');

async function fixture(page, shadow = false) {
  return page.evaluate(shadow => {
    const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 800;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#363c45'; ctx.fillRect(0, 0, 1000, 800);
    const corners = [{ x: .19, y: .08 }, { x: .78, y: .14 }, { x: .86, y: .91 }, { x: .12, y: .84 }];
    ctx.save(); ctx.beginPath(); corners.forEach((p, i) => i ? ctx.lineTo(p.x * 1000, p.y * 800) : ctx.moveTo(p.x * 1000, p.y * 800)); ctx.closePath(); ctx.clip();
    const gradient = ctx.createLinearGradient(130, 0, 800, 500); gradient.addColorStop(0, shadow ? '#7d7b75' : '#f4f1e9'); gradient.addColorStop(1, '#fffdf6'); ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1000, 800);
    ctx.fillStyle = '#182532'; ctx.font = 'bold 30px sans-serif'; ctx.fillText('DOCUMENT SCANNER', 260, 230);
    ctx.font = '18px sans-serif';
    for (let i = 0; i < 10; i++) ctx.fillText('Readable text, preserved on the page.', 250, 290 + i * 30);
    ctx.fillStyle = '#b72639'; ctx.fillRect(260, 620, 100, 14); ctx.restore();
    return { url: canvas.toDataURL('image/png'), corners };
  }, shadow);
}
const upload = async (page, value, name = 'document.png') => page.locator('#scan-files').setInputFiles({ name, mimeType: 'image/png', buffer: Buffer.from(value.url.split(',')[1], 'base64') });
async function waitForScan(page) {
  await expect(page.locator('#scan-source')).toHaveJSProperty('width', 1000);
  await expect(page.locator('#scan-add')).toBeEnabled();
  await expect.poll(() => page.locator('#scan-page').evaluate(c => c.width), { timeout: 20000 }).toBeGreaterThan(300);
  await expect(page.locator('#scan-status')).not.toHaveAttribute('data-error', 'true');
}
test('real OpenCV detects a skewed sheet, removes shadow, preserves color, and outputs binary text', async ({ page }) => {
  await page.goto('/'); const value = await fixture(page, true);
  const result = await page.evaluate(async value => {
    const image = new Image(); image.src = value.url; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
    const worker = new Worker('scanner-worker.js'); let id = 0;
    const call = (type, extra) => new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.result);
      worker.onerror = reject;
      worker.postMessage({ id: ++id, type, image: ctx.getImageData(0, 0, canvas.width, canvas.height), ...extra });
    });
    try {
      const detection = await call('detect');
      const settings = { mode: 'color', brightness: 0, contrast: 0, shadow: 100, sharpness: 0, threshold: 12 };
      const clean = await call('process', { corners: value.corners, settings, rotation: 0 });
      const original = await call('process', { corners: value.corners, settings: { ...settings, mode: 'original' }, rotation: 0 });
      const binary = await call('process', { corners: value.corners, settings: { ...settings, mode: 'bw' }, rotation: 90 });
      const document = await call('process', { corners: value.corners, settings: { ...settings, mode: 'document', whiten: 80, ink: 65 }, rotation: 0 });
      const lightInk = await call('process', { corners: value.corners, settings: { ...settings, mode: 'document', whiten: 80, ink: 0 }, rotation: 0 });
      const average = data => { let sum = 0; for (let i = 0; i < data.length; i += 4) sum += data[i]; return sum / (data.length / 4); };
      let invalid = 0, black = 0, white = 0, colored = 0;
      for (let i = 0; i < binary.data.length; i += 4) {
        if (binary.data[i] !== 0 && binary.data[i] !== 255 || binary.data[i] !== binary.data[i + 1] || binary.data[i] !== binary.data[i + 2]) invalid++;
        binary.data[i] ? white++ : black++;
      }
      for (let i = 0; i < clean.data.length; i += 4) if (clean.data[i] > clean.data[i + 1] + 50) colored++;
      const levels = data => {
        let white = 0, dark = 0, red = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (Math.min(data[i], data[i+1], data[i+2]) >= 250) white++;
          if (Math.max(data[i], data[i+1], data[i+2]) < 70) dark++;
          if (data[i] > data[i+1] + 50) red++;
        }
        return { white, dark, red };
      };
      ctx.fillStyle = '#263645'; ctx.fillRect(0, 0, 1000, 800); ctx.fillStyle = '#eee';
      ctx.beginPath(); ctx.moveTo(12, 8); ctx.lineTo(986, 0); ctx.lineTo(1000, 800); ctx.lineTo(0, 800); ctx.closePath(); ctx.fill();
      const nearFrame = await call('detect');
      return { detection, nearFrame, document: levels(document.data), lightInk: levels(lightInk.data), clean: levels(clean.data), gain: average(clean.data) - average(original.data), invalid, black, white, colored, width: clean.width, height: clean.height, rotatedWidth: binary.width, rotatedHeight: binary.height };
    } finally { worker.terminate(); }
  }, value);
  expect(result.detection.detected).toBe(true);
  result.detection.corners.forEach((p, i) => expect(Math.hypot(p.x - value.corners[i].x, p.y - value.corners[i].y)).toBeLessThan(.025));
  expect(result.gain).toBeGreaterThan(10); expect(result.invalid).toBe(0); expect(result.black).toBeGreaterThan(1000); expect(result.white).toBeGreaterThan(result.black); expect(result.colored).toBeGreaterThan(200);
  expect(result.rotatedWidth).toBe(result.height); expect(result.rotatedHeight).toBe(result.width);
  // The supplied review rejects outlines within 2% of every photo corner as
  // frame borders. This case must retain the full image rather than claim a crop.
  expect(result.nearFrame.detected).toBe(false);
  expect(result.nearFrame.corners).toEqual([{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]);
  expect(result.document.white).toBeGreaterThan(result.clean.white + result.width * result.height * .2);
  expect(result.document.dark).toBeGreaterThan(result.lightInk.dark * 1.1);
  expect(result.document.red).toBeGreaterThan(200);
});

test('mixed imports auto-clean photos in the same grid; adjustments preserve groups, copies and PDF text', async ({ page }, testInfo) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message)); await page.goto('/');
  const value = await fixture(page);
  const existing = await PDFDocument.create(); existing.addPage([300, 400]).drawText('Existing vector page', { x: 20, y: 350, size: 16 });
  await page.locator('#fi').setInputFiles([
    { name: 'existing.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await existing.save()) },
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(value.url.split(',')[1], 'base64') }
  ]);
  await expect(page.locator('#grid .pcard')).toHaveCount(2); await expect(page.locator('#scan-dialog')).not.toBeVisible();
  await expect(page.locator('.scan-page-edit')).toHaveCount(2);
  await page.locator('#btn-all').click();
  await page.locator('.scan-page-edit').nth(1).click(); await waitForScan(page);
  const before = await page.locator('[data-corner="0"]').evaluate(el => el.style.left);
  await page.locator('[data-corner="0"]').focus(); await page.keyboard.press('ArrowRight');
  expect(await page.locator('[data-corner="0"]').evaluate(el => el.style.left)).not.toBe(before);
  await page.keyboard.press('Delete'); await expect(page.locator('#grid .pcard')).toHaveCount(2);
  await page.locator('#scan-tab-result').click(); await expect(page.locator('#scan-page')).toBeVisible();
  await page.locator('#scan-paper').selectOption('custom'); await page.locator('#scan-width').fill('180'); await page.locator('#scan-height').fill('240');
  await page.locator('#scan-margin').fill('8'); await page.screenshot({ path: testInfo.outputPath('integrated-editor.png') });
  await page.locator('#scan-add').click(); await expect(page.locator('#scan-dialog')).not.toBeVisible();
  await expect(page.locator('#grid .pcard')).toHaveCount(2); await expect(page.locator('#grid .active-sel')).toHaveCount(2);
  await page.locator('#grid .pcard').nth(1).hover(); await page.locator('#grid .pcard').nth(1).locator('.dup').click();
  await expect(page.locator('#grid .pcard')).toHaveCount(3);
  await page.locator('.scan-page-edit').nth(1).click(); await waitForScan(page);
  await expect(page.locator('#scan-paper')).toHaveValue('custom'); await expect(page.locator('#scan-width')).toHaveValue('180');
  await page.locator('#scan-brightness').fill('15'); await page.locator('#scan-add').click(); await expect(page.locator('#scan-dialog')).not.toBeVisible();
  await page.locator('.scan-page-edit').last().click(); await waitForScan(page); await expect(page.locator('#scan-brightness')).toHaveValue('0');
  await page.locator('#scan-close').click();
  await page.locator('#btn-export').click(); const downloadPromise = page.waitForEvent('download'); await page.locator('#btn-quick-export').click();
  const bytes = await fs.readFile(await (await downloadPromise).path()); const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(3); expect(pdf.getPage(0).getSize()).toEqual({ width: 300, height: 400 });
  expect(pdf.getPage(1).getWidth()).toBeCloseTo(180 * 72 / 25.4, 4); expect(pdf.getPage(1).getHeight()).toBeCloseTo(240 * 72 / 25.4, 4);
  const text = await page.evaluate(async bytes => {
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
    const result = await (await doc.getPage(1)).getTextContent(); await doc.destroy(); return result.items.map(item => item.str).join(' ');
  }, [...bytes]);
  expect(text).toContain('Existing vector page'); expect(errors).toEqual([]);
});

test('batch photo editing updates the main order, validates page size and supports cancel on mobile', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/pdfmanager.html'); const value = await fixture(page);
  const chooserPromise = page.waitForEvent('filechooser'); await page.locator('#btn-browse').click();
  await (await chooserPromise).setFiles([
    { name: 'first.png', mimeType: 'image/png', buffer: Buffer.from(value.url.split(',')[1], 'base64') },
    { name: 'second.png', mimeType: 'image/png', buffer: Buffer.from(value.url.split(',')[1], 'base64') }
  ]);
  await expect(page.locator('#grid .pcard')).toHaveCount(2); await page.locator('#btn-scan-edit').click(); await waitForScan(page);
  await expect(page.locator('.scan-thumb')).toHaveCount(2);
  await page.locator('.scan-thumb').last().click(); await page.locator('#scan-tab-settings').click();
  await page.locator('#scan-brightness').fill('15'); await page.locator('#scan-apply').click();
  await page.locator('#scan-tab-crop').click(); await page.locator('#scan-up').click();
  await expect(page.locator('.scan-thumb').first()).toContainText('second.png');
  await page.locator('#scan-tab-settings').click();
  await page.locator('#scan-paper').selectOption('custom'); await page.locator('#scan-width').fill('0');
  await page.locator('#scan-add').click(); await expect(page.locator('#scan-status')).toContainText('dimensions'); await expect(page.locator('#scan-add')).toBeEnabled();
  await expect(page.locator('#grid .pcard')).toHaveCount(2);
  expect(await page.locator('#scan-dialog').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator('#scan-width').fill('180'); await page.locator('#scan-add').click(); await expect(page.locator('#scan-dialog')).not.toBeVisible();
  await expect(page.locator('#grid .pcard .pnum').first()).toHaveAttribute('title', 'second.png');
  await page.locator('#btn-scan-edit').click(); await waitForScan(page); await expect(page.locator('#scan-brightness')).toHaveValue('15');
  await page.screenshot({ path: testInfo.outputPath('mobile-editor.png') });
  await page.locator('#scan-remove').click(); await page.locator('#scan-close').click(); await expect(page.locator('#grid .pcard')).toHaveCount(2);
  await page.locator('#btn-scan-edit').click(); await waitForScan(page); await page.locator('#scan-remove').click(); await page.locator('#scan-add').click();
  await expect(page.locator('#scan-dialog')).not.toBeVisible(); await expect(page.locator('#grid .pcard')).toHaveCount(1);
  expect(await page.locator('#topbar').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('failed cleanup retains the original photo and failed file import preserves existing pages', async ({ page }) => {
  await page.goto('/'); await page.route('**/scanner-worker.js*', route => route.abort()); const value = await fixture(page);
  await upload(page, value); await expect(page.locator('#grid .pcard')).toHaveCount(1);
  await expect(page.locator('.scan-page-edit')).toHaveAttribute('title', /without cleanup/);
  await page.unroute('**/scanner-worker.js*'); await page.locator('.scan-page-edit').click();
  await expect(page.locator('#scan-source')).toHaveJSProperty('width', 1000);
  await page.locator('#scan-detect').click(); await expect(page.locator('#scan-status')).toContainText('Edges detected');
  await page.locator('#scan-add').click(); await expect(page.locator('#scan-dialog')).not.toBeVisible();
  await expect(page.locator('.scan-page-edit')).toHaveAttribute('title', 'Adjust crop, cleanup and paper size');
  await page.locator('#fi').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
  await expect(page.locator('#toast')).toContainText('Cannot read'); await expect(page.locator('#grid .pcard')).toHaveCount(1);
  const blank = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1000; c.height = 800; const ctx = c.getContext('2d'); ctx.fillStyle = '#ddd'; ctx.fillRect(0, 0, 1000, 800); return { url: c.toDataURL() }; });
  await upload(page, blank, 'blank.png'); await expect(page.locator('#grid .pcard')).toHaveCount(2); await page.locator('.scan-page-edit').last().click();
  await expect(page.locator('#scan-status')).toContainText('No clear document boundary'); await expect(page.locator('[data-corner="0"]')).toHaveCSS('left', '0px');
});

test('PDF page cards and the batch toolbar support scan adjustments while retaining untouched PDF text', async ({ page }) => {
  await page.goto('/'); const value = await fixture(page);
  const original = await PDFDocument.create(); original.addPage([300, 400]).drawText('Keep this vector text', { x: 20, y: 350, size: 16 });
  const image = await original.embedPng(Buffer.from(value.url.split(',')[1], 'base64'));
  original.addPage([500, 700]).drawImage(image, { x: 0, y: 0, width: 500, height: 700 });
  await page.locator('#fi').setInputFiles({ name: 'photographed-pages.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await original.save()) });
  await expect(page.locator('#grid .pcard')).toHaveCount(2); await expect(page.locator('#btn-scan-edit')).toBeEnabled();
  await expect(page.locator('.scan-page-edit')).toHaveCount(2); await page.locator('#btn-all').click();
  await page.locator('.scan-page-edit').last().click(); await expect(page.locator('#scan-dialog')).toBeVisible();
  await expect(page.locator('#scan-dialog .scan-footer')).toContainText('edited PDF pages into scanned images');
  await expect(page.locator('#scan-paper')).toHaveValue('custom');
  await page.locator('#scan-tab-result').click(); await expect(page.locator('#scan-page')).toBeVisible();
  await page.locator('#scan-brightness').fill('10'); await page.locator('#scan-add').click();
  await expect(page.locator('#scan-dialog')).not.toBeVisible(); await expect(page.locator('#grid .pcard')).toHaveCount(2);
  await expect(page.locator('#grid .active-sel')).toHaveCount(2);
  await page.locator('#btn-export').click(); const promise = page.waitForEvent('download'); await page.locator('#btn-quick-export').click();
  const bytes = await fs.readFile(await (await promise).path()); const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPage(1).getWidth()).toBeCloseTo(500, 3); expect(pdf.getPage(1).getHeight()).toBeCloseTo(700, 3);
  const text = await page.evaluate(async bytes => {
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
    const result = await (await doc.getPage(1)).getTextContent(); await doc.destroy(); return result.items.map(item => item.str).join(' ');
  }, [...bytes]);
  expect(text).toContain('Keep this vector text');
  await page.locator('#btn-scan-edit').click(); await expect(page.locator('.scan-thumb')).toHaveCount(2);
  await page.locator('#scan-close').click(); await expect(page.locator('#grid .pcard')).toHaveCount(2);
});
