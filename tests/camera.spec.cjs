const { test, expect } = require('@playwright/test');
test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test('Camera opens a real media stream, captures to the grid and stops tracks on capture and close', async ({ page }) => {
  let pickers = 0; page.on('filechooser', () => pickers++);
  await page.addInitScript(() => {
    const NativeWorker = window.Worker; window.scanMessages = [];
    window.Worker = class extends NativeWorker { postMessage(message, ...rest) { window.scanMessages.push({ type: message.type, corners: message.corners }); return super.postMessage(message, ...rest); } };
  });
  await page.goto('/'); await expect(page.locator('#btn-scan')).toHaveCount(0);
  await page.locator('#btn-camera').click(); await expect(page.locator('#camera-dialog')).toBeVisible();
  await expect(page.locator('#camera-capture')).toBeEnabled();
  expect(await page.locator('#camera-video').evaluate(video => video.videoWidth > 0 && !!video.srcObject)).toBe(true);
  await page.evaluate(() => { window.testCamera = document.getElementById('camera-video').srcObject; });
  await page.locator('#camera-capture').click(); await expect(page.locator('#camera-dialog')).not.toBeVisible();
  await expect(page.locator('#scan-dialog')).toBeVisible(); await expect(page.locator('#scan-add')).toBeEnabled();
  await expect(page.locator('[data-corner="0"]')).toBeVisible();
  await expect(page.locator('#grid .pcard')).toHaveCount(0);
  expect(await page.evaluate(() => window.scanMessages.some(message => message.type === 'process'))).toBe(false);
  expect(await page.evaluate(() => window.testCamera.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  const bounds = await page.locator('#scan-photo').boundingBox();
  for (const [index,x,y] of [[0,.1,.1],[1,.9,.1],[2,.9,.9],[3,.1,.9]]) {
    const corner = await page.locator('[data-corner="'+index+'"]').boundingBox();
    await page.mouse.move(corner.x+corner.width/2,corner.y+corner.height/2); await page.mouse.down();
    await page.mouse.move(bounds.x+bounds.width*x,bounds.y+bounds.height*y); await page.mouse.up();
  }
  await expect(page.locator('#scan-add')).toHaveText('Use crop'); await page.locator('#scan-add').click();
  await expect(page.locator('#scan-page')).toBeVisible(); await expect(page.locator('#scan-add')).toHaveText('Add page');
  expect(await page.evaluate(() => window.scanMessages.filter(message => message.type === 'process').every(message => message.corners[0].x >= .09 && message.corners[0].y >= .09))).toBe(true);
  await page.locator('#scan-add').click(); await expect(page.locator('#scan-dialog')).not.toBeVisible();
  await expect(page.locator('#grid .pcard')).toHaveCount(1); await expect(page.locator('.scan-page-edit')).toBeVisible();
  await page.locator('#btn-camera').click(); await expect(page.locator('#camera-capture')).toBeEnabled();
  await page.evaluate(() => { window.testCamera = document.getElementById('camera-video').srcObject; });
  await page.keyboard.press('Escape'); await expect(page.locator('#camera-dialog')).not.toBeVisible();
  expect(await page.evaluate(() => window.testCamera.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  expect(pickers).toBe(0);
});

test('torch controls apply supported constraints and release the light on close', async ({ page }) => {
  await page.addInitScript(() => {
    window.ImageCapture = undefined; window.lightCalls = [];
    const actual = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await actual(constraints), track = stream.getVideoTracks()[0];
      const capabilities = track.getCapabilities.bind(track);
      track.getCapabilities = () => ({ ...capabilities(), torch: true });
      track.applyConstraints = async values => { window.lightCalls.push(values.advanced?.[0]?.torch); };
      window.lightTrack = track; return stream;
    };
  });
  await page.goto('/'); await page.locator('#btn-camera').click(); await expect(page.locator('#camera-capture')).toBeEnabled();
  await expect(page.locator('#camera-light')).toBeEnabled(); await expect(page.locator('#camera-light-name')).toHaveText('Torch');
  await page.locator('#camera-light').selectOption('flash'); await expect(page.locator('#camera-status')).toContainText('Torch on');
  await page.locator('#camera-close').click();
  expect(await page.evaluate(() => window.lightCalls)).toEqual([true, false]);
  expect(await page.evaluate(() => window.lightTrack.readyState)).toBe('ended');
});

test('native photo flash mode is passed to takePhoto before crop review', async ({ page }) => {
  await page.addInitScript(() => {
    window.flashCalls = [];
    window.ImageCapture = class {
      async getPhotoCapabilities() { return { fillLightMode: ['off','flash','auto'] }; }
      async takePhoto(options) {
        window.flashCalls.push(options); const c=document.createElement('canvas');c.width=1000;c.height=800;
        const ctx=c.getContext('2d');ctx.fillStyle='#333';ctx.fillRect(0,0,1000,800);ctx.fillStyle='#eee';ctx.fillRect(150,80,700,640);
        return new Promise(resolve=>c.toBlob(resolve,'image/jpeg'));
      }
    };
  });
  await page.goto('/'); await page.locator('#btn-camera').click(); await expect(page.locator('#camera-capture')).toBeEnabled();
  await expect(page.locator('#camera-light-name')).toHaveText('Flash'); await page.locator('#camera-light').selectOption('auto');
  await page.locator('#camera-capture').click(); await expect(page.locator('#scan-dialog')).toBeVisible();
  expect(await page.evaluate(() => window.flashCalls)).toEqual([{fillLightMode:'auto'}]);
  await expect(page.locator('#grid .pcard')).toHaveCount(0);
});

test('camera permission failure supports retry and closing a pending request cannot leave a stream running', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.actualGetMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await page.locator('#btn-camera').click(); await expect(page.locator('#camera-status')).toContainText('permission was denied');
  await expect(page.locator('#camera-capture')).toBeDisabled();
  await page.evaluate(() => navigator.mediaDevices.getUserMedia = window.actualGetMedia);
  await page.locator('#camera-retry').click(); await expect(page.locator('#camera-capture')).toBeEnabled();
  await page.locator('#camera-close').click();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = constraints => new Promise(resolve => {
      window.releasePermission = async () => { const stream = await window.actualGetMedia(constraints); window.testLateCamera = stream; resolve(stream); };
    });
  });
  await page.locator('#btn-camera').click(); await page.locator('#camera-close').click();
  await page.evaluate(() => window.releasePermission());
  await expect.poll(() => page.evaluate(() => window.testLateCamera.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  await expect(page.locator('#camera-dialog')).not.toBeVisible();
});
