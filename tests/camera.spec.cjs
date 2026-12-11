const { test, expect } = require('@playwright/test');
test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test('Camera opens a real media stream, captures to the grid and stops tracks on capture and close', async ({ page }) => {
  let pickers = 0; page.on('filechooser', () => pickers++);
  await page.goto('/'); await expect(page.locator('#btn-scan')).toHaveCount(0);
  await page.locator('#btn-camera').click(); await expect(page.locator('#camera-dialog')).toBeVisible();
  await expect(page.locator('#camera-capture')).toBeEnabled();
  expect(await page.locator('#camera-video').evaluate(video => video.videoWidth > 0 && !!video.srcObject)).toBe(true);
  await page.evaluate(() => { window.testCamera = document.getElementById('camera-video').srcObject; });
  await page.locator('#camera-capture').click(); await expect(page.locator('#camera-dialog')).not.toBeVisible();
  await expect(page.locator('#grid .pcard')).toHaveCount(1); await expect(page.locator('.scan-page-edit')).toBeVisible();
  expect(await page.evaluate(() => window.testCamera.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  await page.locator('#btn-camera').click(); await expect(page.locator('#camera-capture')).toBeEnabled();
  await page.evaluate(() => { window.testCamera = document.getElementById('camera-video').srcObject; });
  await page.keyboard.press('Escape'); await expect(page.locator('#camera-dialog')).not.toBeVisible();
  expect(await page.evaluate(() => window.testCamera.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  expect(pickers).toBe(0);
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
