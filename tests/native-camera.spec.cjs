const {test,expect}=require('@playwright/test');
test.use({viewport:{width:390,height:780},isMobile:true,hasTouch:true,
  userAgent:'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  permissions:['camera'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}});

test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{
    // Desktop Chromium does not expose this mobile-only IDL attribute, even
    // with an Android user agent. Model the native picker contract explicitly.
    Object.defineProperty(HTMLInputElement.prototype,'capture',{configurable:true,get(){return this.getAttribute('capture')||'';},set(value){this.setAttribute('capture',value);}});
    window.browserCameraCalls=0;const actual=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=constraints=>{window.browserCameraCalls++;return actual(constraints);};
  });
});
async function photo(page){
  const url=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=1000;c.height=1400;const ctx=c.getContext('2d');
    ctx.fillStyle='#453b31';ctx.fillRect(0,0,1000,1400);ctx.fillStyle='#ece9df';ctx.fillRect(140,100,720,1100);
    ctx.fillStyle='#222';ctx.font='24px sans-serif';for(let i=0;i<20;i++)ctx.fillText('Original from the phone camera.',180,180+i*45);
    return c.toDataURL('image/png');
  });
  return{name:'phone-original.png',mimeType:'image/png',buffer:Buffer.from(url.split(',')[1],'base64')};
}

test('phone Camera opens native capture first and keeps native capture for more/discard without a browser stream',async({page},testInfo)=>{
  await page.goto('/');const input=await photo(page);
  const first=page.waitForEvent('filechooser');await page.locator('#btn-camera').click();const chooser=await first;
  expect(await chooser.element().getAttribute('capture')).toBe('environment');expect(chooser.isMultiple()).toBe(false);
  expect(await page.evaluate(()=>window.browserCameraCalls)).toBe(0);await expect(page.locator('#camera-video')).not.toBeVisible();await expect(page.locator('#camera-light')).not.toBeVisible();
  await chooser.setFiles(input);await expect(page.locator('#camera-next')).toBeEnabled();await expect(page.locator('#camera-review-note')).toHaveText('Edges detected');
  await page.screenshot({path:testInfo.outputPath('native-camera-review.png')});
  const second=page.waitForEvent('filechooser');await page.locator('#camera-more').click();await(await second).setFiles(input);
  await expect(page.locator('#camera-next')).toBeEnabled();
  const third=page.waitForEvent('filechooser');await page.locator('#camera-discard').click();await(await third).setFiles(input);
  await expect(page.locator('#camera-next')).toBeEnabled();await expect(page.locator('#camera-review-count')).toContainText('2 pages');
  expect(await page.evaluate(()=>window.browserCameraCalls)).toBe(0);
  await page.locator('#camera-next').click();await expect(page.locator('.scan-thumb')).toHaveCount(2);
  await page.locator('#scan-add').click();await expect(page.locator('#scan-page')).toBeVisible();await expect(page.locator('#scan-add')).toHaveText('Add 2 pages');
  await expect(page.locator('#scan-add')).toBeEnabled();await page.locator('#scan-add').click();await expect(page.locator('#grid .pcard')).toHaveCount(2);
});

test('canceling native capture leaves a clear choice and never starts a webcam without a user choice',async({page},testInfo)=>{
  await page.goto('/');const pending=page.waitForEvent('filechooser');await page.locator('#btn-camera').click();await pending;
  await page.locator('#camera-native-file').dispatchEvent('cancel');await expect(page.locator('#camera-launch')).toBeVisible();
  await expect(page.locator('#camera-status')).toContainText('No photo taken');expect(await page.evaluate(()=>window.browserCameraCalls)).toBe(0);
  await page.screenshot({path:testInfo.outputPath('native-camera-choice.png')});
  await page.locator('#camera-browser').click();await expect(page.locator('#camera-capture')).toBeEnabled();
  expect(await page.evaluate(()=>window.browserCameraCalls)).toBe(1);
  const video=await page.locator('#camera-video').boundingBox(),view=await page.locator('.camera-view').boundingBox();
  expect(video.height).toBeLessThanOrEqual(view.height+1);expect(video.width).toBeLessThanOrEqual(view.width+1);
});

test('a browser without native capture support falls back to its camera',async({page})=>{
  await page.addInitScript(()=>{delete HTMLInputElement.prototype.capture;});await page.goto('/');
  await page.locator('#btn-camera').click();await expect(page.locator('#camera-capture')).toBeEnabled();
  expect(await page.evaluate(()=>window.browserCameraCalls)).toBe(1);
});

test('a native capture launch failure falls back to its camera',async({page})=>{
  await page.addInitScript(()=>{
    const click=HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click=function(){if(this.id==='camera-native-file')throw new DOMException('No capture handler','NotSupportedError');return click.call(this);};
  });
  await page.goto('/');await page.locator('#btn-camera').click();await expect(page.locator('#camera-capture')).toBeEnabled();
  expect(await page.evaluate(()=>window.browserCameraCalls)).toBe(1);
});
