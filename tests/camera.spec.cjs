const { test, expect } = require('@playwright/test');
const openBrowser = async page => { await page.locator('#btn-camera').click(); await page.locator('#camera-browser').click(); };
test.use({ permissions: ['camera'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

test('desktop offers camera-app photos and browser capture before requesting a webcam',async({page})=>{
  await page.goto('/');await page.locator('#btn-camera').click();await expect(page.locator('#camera-launch')).toBeVisible();
  expect(await page.locator('#camera-video').evaluate(video=>video.srcObject)).toBe(null);
  const pending=page.waitForEvent('filechooser');await page.locator('#camera-open-native').click();const chooser=await pending;
  expect(await chooser.element().getAttribute('accept')).toBe('image/*');await page.locator('#camera-native-file').dispatchEvent('cancel');
  await expect(page.locator('#camera-launch')).toBeVisible();await expect(page.locator('#camera-capture')).not.toBeVisible();
  await page.locator('#camera-browser').click();await expect(page.locator('#camera-capture')).toBeEnabled();
});

test('Camera opens a real media stream, captures to the grid and stops tracks on capture and close', async ({ page }) => {
  let pickers = 0; page.on('filechooser', () => pickers++);
  await page.addInitScript(() => {
    const NativeWorker = window.Worker; window.scanMessages = [];
    window.Worker = class extends NativeWorker { postMessage(message, ...rest) { window.scanMessages.push({ type: message.type, corners: message.corners }); return super.postMessage(message, ...rest); } };
  });
  await page.goto('/'); await expect(page.locator('#btn-scan')).toHaveCount(0);
  await openBrowser(page); await expect(page.locator('#camera-dialog')).toBeVisible();
  await expect(page.locator('#camera-capture')).toBeEnabled();
  expect(await page.locator('#camera-video').evaluate(video => video.videoWidth > 0 && !!video.srcObject)).toBe(true);
  await page.evaluate(() => { window.testCamera = document.getElementById('camera-video').srcObject; });
  await page.locator('#camera-capture').click(); await expect(page.locator('#camera-review')).toBeVisible();
  await expect(page.locator('#camera-next')).toBeEnabled(); await expect(page.locator('#scan-dialog')).not.toBeVisible();
  expect(await page.evaluate(() => window.scanMessages.some(message => message.type === 'process'))).toBe(false);
  await page.locator('#camera-next').click(); await expect(page.locator('#camera-dialog')).not.toBeVisible();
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
  await openBrowser(page); await expect(page.locator('#camera-capture')).toBeEnabled();
  await expect(page.locator('#camera-batch-count')).toHaveText('0');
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
  await page.goto('/'); await openBrowser(page); await expect(page.locator('#camera-capture')).toBeEnabled();
  await expect(page.locator('#camera-light')).toBeEnabled(); await expect(page.locator('#camera-light')).toHaveAttribute('aria-label',/Light off/);
  await page.locator('#camera-light').click(); await expect(page.locator('#camera-status')).toContainText('Light on');
  await expect(page.locator('#camera-light')).toHaveAttribute('aria-pressed','true');
  await page.locator('#camera-capture').click();await expect(page.locator('#camera-more')).toBeEnabled();
  expect(await page.evaluate(()=>window.lightCalls)).toEqual([true,false]);
  await page.locator('#camera-more').click();await expect(page.locator('#camera-capture')).toBeEnabled();
  await expect(page.locator('#camera-light')).toHaveAttribute('data-mode','flash');
  await page.locator('#camera-close').click();
  expect(await page.evaluate(() => window.lightCalls)).toEqual([true, false, true, false]);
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
  await page.goto('/'); await openBrowser(page); await expect(page.locator('#camera-capture')).toBeEnabled();
  await expect(page.locator('#camera-light')).toHaveAttribute('aria-label',/Flash off/);
  await page.locator('#camera-light').click(); await expect(page.locator('#camera-light')).toHaveAttribute('data-mode','flash');
  await page.locator('#camera-light').click(); await expect(page.locator('#camera-light')).toHaveAttribute('data-mode','auto');
  await expect(page.locator('#camera-light-badge')).toHaveText('A');
  await page.locator('#camera-light').click();await expect(page.locator('#camera-light')).toHaveAttribute('data-mode','off');
  await page.locator('#camera-light').click();await page.locator('#camera-light').click();
  await page.locator('#camera-capture').click(); await expect(page.locator('#camera-review')).toBeVisible();
  await expect(page.locator('#camera-next')).toBeEnabled();
  expect(await page.evaluate(() => window.flashCalls)).toEqual([{fillLightMode:'auto'}]);
  await expect(page.locator('#grid .pcard')).toHaveCount(0);
});

test('camera permission failure supports retry and closing a pending request cannot leave a stream running', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.actualGetMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await openBrowser(page); await expect(page.locator('#camera-status')).toContainText('permission was denied');
  await expect(page.locator('#camera-capture')).toBeDisabled();
  await page.evaluate(() => navigator.mediaDevices.getUserMedia = window.actualGetMedia);
  await page.locator('#camera-retry').click(); await expect(page.locator('#camera-capture')).toBeEnabled();
  await page.locator('#camera-close').click();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = constraints => new Promise(resolve => {
      window.releasePermission = async () => { const stream = await window.actualGetMedia(constraints); window.testLateCamera = stream; resolve(stream); };
    });
  });
  await openBrowser(page); await page.locator('#camera-close').click();
  await page.evaluate(() => window.releasePermission());
  await expect.poll(() => page.evaluate(() => window.testLateCamera.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  await expect(page.locator('#camera-dialog')).not.toBeVisible();
});

test('capture more keeps page order, discard removes only the current shot, and saving clears the stack',async({page})=>{
  await page.addInitScript(()=>{
    window.shots=0;window.scanMessages=[];const NativeWorker=window.Worker;
    window.Worker=class extends NativeWorker{postMessage(message,...rest){window.scanMessages.push(message.type);return super.postMessage(message,...rest);}};
    window.ImageCapture=class{
      async getPhotoCapabilities(){return{fillLightMode:['off']};}
      async takePhoto(){
        const shot=++window.shots,c=document.createElement('canvas');c.width=800;c.height=1100;const ctx=c.getContext('2d');
        ctx.fillStyle='#39332e';ctx.fillRect(0,0,800,1100);ctx.fillStyle='#eee';ctx.fillRect(70,60,660,950);
        ctx.fillStyle='#222';ctx.font='22px sans-serif';for(let i=0;i<16;i++)ctx.fillText(`Captured page ${shot}, line ${i+1}`,120,170+i*40);
        ctx.fillStyle=`rgb(${shot*50},30,120)`;ctx.fillRect(100,90,30,30);
        return new Promise(resolve=>c.toBlob(resolve,'image/png'));
      }
    };
  });
  await page.goto('/');await page.evaluate(()=>{
    const add=window.pdfolioScannerBridge.addScans;
    window.pdfolioScannerBridge.addScans=async edits=>{
      window.savedMarkers=[];
      for(const edit of edits){const image=await createImageBitmap(edit.scan.file),c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);window.savedMarkers.push(ctx.getImageData(110,100,1,1).data[0]);image.close();}
      return add(edits);
    };
  });
  await openBrowser(page);await expect(page.locator('#camera-capture')).toBeEnabled();
  await page.locator('#camera-capture').click();await expect(page.locator('#camera-more')).toBeEnabled();await page.locator('#camera-more').click();
  await expect(page.locator('#camera-capture')).toBeEnabled();await expect(page.locator('#camera-batch-count')).toHaveText('1');
  await page.locator('#camera-capture').click();await expect(page.locator('#camera-next')).toBeEnabled();await page.locator('#camera-discard').click();
  await expect(page.locator('#camera-capture')).toBeEnabled();await expect(page.locator('#camera-batch-count')).toHaveText('1');
  await page.locator('#camera-close').click();await openBrowser(page);await expect(page.locator('#camera-batch-count')).toHaveText('1');
  await expect(page.locator('#camera-capture')).toBeEnabled();await page.locator('#camera-capture').click();await expect(page.locator('#camera-next')).toBeEnabled();
  expect(await page.evaluate(()=>window.scanMessages.filter(type=>type==='detect').length)).toBe(3);
  expect(await page.evaluate(()=>window.scanMessages.includes('process'))).toBe(false);
  await page.locator('#camera-next').click();await expect(page.locator('#scan-dialog')).toBeVisible();await expect(page.locator('.scan-thumb')).toHaveCount(2);
  await expect(page.locator('#scan-add')).toHaveText('Use crop');await page.locator('#scan-add').click();await expect(page.locator('#scan-page')).toBeVisible();
  await expect(page.locator('#scan-add')).toHaveText('Add 2 pages');await expect(page.locator('#scan-add')).toBeEnabled();
  await page.locator('#scan-brightness').fill('7');await page.locator('#scan-retake').click();await expect(page.locator('#camera-batch-count')).toHaveText('2');
  await page.locator('#camera-batch').click();await expect(page.locator('#scan-brightness')).toHaveValue('7');
  await page.locator('#scan-close').click();await openBrowser(page);await page.locator('#camera-batch').click();
  await expect(page.locator('.scan-thumb')).toHaveCount(2);await page.locator('#scan-add').click();await expect(page.locator('#scan-page')).toBeVisible();
  await expect(page.locator('#scan-add')).toBeEnabled();await page.locator('#scan-add').click();
  await expect(page.locator('#scan-dialog')).not.toBeVisible();await expect(page.locator('#grid .pcard')).toHaveCount(2);
  expect(await page.evaluate(()=>window.savedMarkers)).toEqual([50,150]);
  await openBrowser(page);await expect(page.locator('#camera-batch-count')).toHaveText('0');
});

test('phone camera switch and device sheet select real tracks and release the previous camera',async({page})=>{
  await page.addInitScript(()=>{
    const actual=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);window.cameraStreams=[];window.cameraRequests=[];
    navigator.mediaDevices.enumerateDevices=async()=>[{kind:'videoinput',deviceId:'rear',label:'Back camera'},{kind:'videoinput',deviceId:'front',label:'Front camera'}];
    navigator.mediaDevices.getUserMedia=async constraints=>{
      const id=constraints.video.deviceId?.exact||'rear';window.cameraRequests.push({id,audio:constraints.audio});
      const stream=await actual({audio:false,video:true}),track=stream.getVideoTracks()[0],settings=track.getSettings.bind(track);
      track.getSettings=()=>({...settings(),deviceId:id,facingMode:id==='front'?'user':'environment'});
      window.cameraStreams.push(stream);return stream;
    };
  });
  await page.goto('/');await openBrowser(page);await expect(page.locator('#camera-switch')).toBeEnabled();
  await expect(page.locator('#camera-device-name')).toHaveText('Back camera');await page.getByRole('button',{name:'Switch to front camera',exact:true}).click();
  await expect(page.locator('#camera-device-name')).toHaveText('Front camera');await expect(page.locator('#camera-switch')).toBeEnabled();
  expect(await page.evaluate(()=>window.cameraStreams[0].getTracks().every(track=>track.readyState==='ended'))).toBe(true);
  await page.locator('#camera-device').click();await expect(page.locator('#camera-picker')).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.locator('#camera-picker')).not.toBeVisible();await expect(page.locator('#camera-dialog')).toBeVisible();
  await page.locator('#camera-device').click();await page.locator('#camera-devices').getByRole('button',{name:'Back camera',exact:true}).click();
  await expect(page.locator('#camera-device-name')).toHaveText('Back camera');
  expect(await page.evaluate(()=>window.cameraRequests)).toEqual([{id:'rear',audio:false},{id:'front',audio:false},{id:'rear',audio:false}]);
  expect(await page.evaluate(()=>window.cameraStreams[1].getTracks().every(track=>track.readyState==='ended'))).toBe(true);
});

test('discard while edge detection is pending ignores its late result',async({page})=>{
  await page.addInitScript(()=>{
    const NativeWorker=window.Worker;let hold=true;
    window.Worker=class extends NativeWorker{postMessage(message,...rest){
      if(hold&&message.type==='detect'){hold=false;window.releaseEdges=()=>super.postMessage(message,...rest);return;}
      return super.postMessage(message,...rest);
    }};
  });
  await page.goto('/');await openBrowser(page);await expect(page.locator('#camera-capture')).toBeEnabled();
  await page.locator('#camera-capture').click();await expect(page.locator('#camera-review')).toBeVisible();await expect(page.locator('#camera-next')).toBeDisabled();
  await page.locator('#camera-discard').click();await expect(page.locator('#camera-capture')).toBeEnabled();await page.evaluate(()=>window.releaseEdges());
  await expect(page.locator('#camera-review')).not.toBeVisible();await expect(page.locator('#camera-batch-count')).toHaveText('0');
  await page.locator('#camera-capture').click();await expect(page.locator('#camera-next')).toBeEnabled();await page.locator('#camera-more').click();
  await expect(page.locator('#camera-batch-count')).toHaveText('1');await expect(page.locator('#camera-capture')).toBeEnabled();
  await page.locator('#camera-batch').click();await expect(page.locator('.scan-thumb')).toHaveCount(1);
  await page.locator('#scan-remove').click();await expect(page.locator('#scan-add')).toHaveText('Discard captured pages');await page.locator('#scan-add').click();
  await expect(page.locator('#scan-dialog')).not.toBeVisible();await openBrowser(page);await expect(page.locator('#camera-batch-count')).toHaveText('0');
});
