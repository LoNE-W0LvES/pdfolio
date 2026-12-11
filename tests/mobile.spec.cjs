const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { PDFDocument } = require('pdf-lib');
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['camera'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test('phone capture reviews an unprocessed crop, estimates A4, exposes settings and exports without overflow', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.ImageCapture = class {
      async getPhotoCapabilities() { return { fillLightMode: ['off'] }; }
      async takePhoto() {
        const c=document.createElement('canvas');c.width=800;c.height=1100;const ctx=c.getContext('2d');
        ctx.fillStyle='#494038';ctx.fillRect(0,0,800,1100);ctx.fillStyle='#e8e4da';ctx.fillRect(90,80,620,877);
        ctx.fillStyle='#333';ctx.font='22px sans-serif';for(let i=0;i<15;i++)ctx.fillText('Phone document: crop before cleanup.',130,170+i*43);
        return new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.95));
      }
    };
  });
  await page.goto('/');await page.locator('#btn-camera').click();await page.locator('#camera-browser').click();await expect(page.locator('#camera-capture')).toBeEnabled();
  await expect(page.locator('#camera-light')).toBeDisabled();await expect(page.locator('#camera-native')).toBeVisible();
  expect(await page.locator('#camera-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  const shutter=await page.locator('#camera-capture').boundingBox();expect(shutter.height).toBeGreaterThanOrEqual(56);
  await page.screenshot({path:testInfo.outputPath('phone-camera.png')});
  expect((await page.locator('#camera-dialog').boundingBox()).width).toBeGreaterThanOrEqual(389);
  await page.locator('#camera-capture').click();await expect(page.locator('#camera-review')).toBeVisible();await expect(page.locator('#camera-next')).toBeEnabled();
  await expect(page.locator('#camera-review-note')).toHaveText('Edges detected');
  for(const id of ['discard','more','next']) {
    const bounds=await page.locator('#camera-'+id).boundingBox();expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(391);
  }
  await page.screenshot({path:testInfo.outputPath('phone-capture-review.png')});
  await page.setViewportSize({width:844,height:390});
  for(const id of ['discard','more','next']) {const b=await page.locator('#camera-'+id).boundingBox();expect(b.y+b.height).toBeLessThanOrEqual(390);}
  await page.screenshot({path:testInfo.outputPath('phone-landscape-review.png')});await page.setViewportSize({width:390,height:844});
  await page.locator('#camera-next').click();await expect(page.locator('#scan-dialog')).toBeVisible();await expect(page.locator('#scan-add')).toBeEnabled();
  await expect(page.locator('#scan-photo')).toBeVisible();await expect(page.locator('#scan-page')).not.toBeVisible();
  await expect(page.locator('#scan-tab-settings')).toBeDisabled();await expect(page.locator('#scan-paper-info')).toContainText('A4');
  await expect(page.locator('#scan-add')).toHaveText('Use crop');
  expect(await page.locator('[data-corner="0"]').evaluate(el=>parseFloat(el.style.left))).toBeGreaterThan(5);
  for(let i=0;i<4;i++){
    const bounds=await page.locator('[data-corner="'+i+'"]').boundingBox();expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(391);
    expect(bounds.y+bounds.height).toBeLessThanOrEqual((await page.locator('#scan-dialog>.scan-footer').boundingBox()).y);
  }
  await page.screenshot({path:testInfo.outputPath('phone-crop.png')});
  await page.setViewportSize({width:844,height:390});
  await expect(page.locator('#scan-photo')).toBeVisible();
  await expect.poll(async()=>{const b=await page.locator('[data-corner="2"]').boundingBox();return b.y+b.height;}).toBeLessThanOrEqual(390);
  await page.screenshot({path:testInfo.outputPath('phone-landscape-crop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.locator('#scan-add').click();await expect(page.locator('#scan-page')).toBeVisible();await expect(page.locator('#scan-add')).toHaveText('Add page');
  await page.locator('#scan-tab-settings').click();await expect(page.locator('.scan-settings')).toBeVisible();await expect(page.locator('.scan-work')).not.toBeVisible();
  await expect(page.locator('#scan-paper')).toHaveValue('auto');await page.locator('#scan-paper').selectOption('letter');await page.locator('#scan-tab-result').click();
  expect(await page.locator('#scan-page').evaluate(c=>c.width/c.height)).toBeCloseTo(8.5/11,2);
  await page.locator('#scan-tab-settings').click();await page.locator('#scan-paper').selectOption('auto');
  await page.screenshot({path:testInfo.outputPath('phone-settings.png')});
  await page.locator('#scan-add').click();await expect(page.locator('#scan-dialog')).not.toBeVisible();await expect(page.locator('#grid .pcard')).toHaveCount(1);
  expect((await page.locator('#sidebar').boundingBox()).width).toBeGreaterThan(360);
  expect((await page.locator('.group-item.active .g-name').boundingBox()).width).toBeGreaterThanOrEqual(60);
  expect((await page.locator('#grid .pcard').first().boundingBox()).width).toBeGreaterThan(150);
  for(const id of ['topbar','export-panel'])expect(await page.locator('#'+id).evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('phone-pages.png')});
  const promise=page.waitForEvent('download');await page.locator('#btn-quick-export').click();
  const pdf=await PDFDocument.load(await fs.readFile(await(await promise).path()));
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(210*72/25.4,3);expect(pdf.getPage(0).getHeight()).toBeCloseTo(297*72/25.4,3);
});
