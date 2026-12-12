const { test, expect } = require('@playwright/test');

test('text deskew straightens lines without cutting off marks close to the four edges', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 1200;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1000, 1200);
    ctx.fillStyle = '#c91616'; for (const [x,y] of [[8,8],[972,8],[8,1172],[972,1172]]) ctx.fillRect(x,y,20,20);
    ctx.save(); ctx.translate(500,600); ctx.rotate(3 * Math.PI / 180); ctx.translate(-500,-600);
    ctx.fillStyle = '#222'; ctx.font = '22px sans-serif';
    for (let i=0;i<23;i++) ctx.fillText('Keep every word and straighten the whole line.',120,140+i*38);
    ctx.restore();
    const original = ctx.getImageData(0,0,1000,1200);
    const worker = new Worker('scanner-worker.js');
    const corners = [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
    const settings = {mode:'original',brightness:0,contrast:0,shadow:0,sharpness:0,deskew:true};
    const call = image => new Promise((resolve,reject) => { worker.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data.result); worker.onerror=reject; worker.postMessage({id:1,type:'process',image,corners,settings,rotation:0}); });
    try {
      const first = await call(original);
      const second = await call(new ImageData(new Uint8ClampedArray(first.data),first.width,first.height));
      let red = 0; const quadrants = [0,0,0,0];
      for(let y=0;y<first.height;y++) for(let x=0;x<first.width;x++) {
        const i=(y*first.width+x)*4;
        if(first.data[i]>100 && first.data[i]>first.data[i+1]+70) { red++; quadrants[(y>first.height/2?2:0)+(x>first.width/2?1:0)]++; }
      }
      return {angle:first.deskewAngle,shear:first.columnShear,residual:second.deskewAngle,width:first.width,height:first.height,red,quadrants};
    } finally { worker.terminate(); }
  });
  expect(result.angle).toBeCloseTo(3,0); expect(Math.abs(result.residual)).toBeLessThanOrEqual(.25);
  expect(Math.abs(result.shear)).toBeLessThan(.006);
  expect(result.width).toBeGreaterThan(1000); expect(result.height).toBeGreaterThan(1200);
  expect(result.red).toBeGreaterThan(1300); result.quadrants.forEach(count=>expect(count).toBeGreaterThan(300));
});

for (const lean of [.055, -.065]) test(`straightening aligns text columns with lean ${lean} and preserves edge marks`, async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(async lean => {
    const c = document.createElement('canvas'); c.width = 1100; c.height = 1250;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle = '#c91616'; for (const [x,y] of [[8,8],[1072,8],[8,1222],[1072,1222]]) ctx.fillRect(x,y,20,20);
    // A camera can tilt the baselines without tilting the vertical text columns
    // by the same angle. Rotation alone leaves a pronounced sideways lean.
    ctx.save(); ctx.transform(1,.035,lean,1,0,0); ctx.font = '22px sans-serif'; ctx.fillStyle = '#222';
    for (let i=0;i<22;i++) {
      ctx.fillText('Aligned column of words.',100,100+i*45);
      ctx.fillText('Second column of words.',600,100+i*45);
    }
    ctx.restore();
    const image=ctx.getImageData(0,0,c.width,c.height), worker=new Worker('scanner-worker.js');
    const settings={mode:'original',brightness:0,contrast:0,shadow:0,sharpness:0,deskew:true};
    const call=()=>new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);worker.onerror=reject;worker.postMessage({id:1,type:'process',image,corners:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}],settings,rotation:0});});
    try {
      const output=await call();
      // Measure actual ink positions, independently of the worker's estimator.
      const lines=[]; let current;
      for(let y=45;y<output.height-45;y++) {
        let left=Infinity,right=0,count=0;
        for(let x=45;x<output.width*.42;x++) {
          const i=(y*output.width+x)*4;
          if(output.data[i]<90&&output.data[i+1]<90&&output.data[i+2]<90){left=Math.min(left,x);right=x;count++;}
        }
        if(count>5) {
          if(!current || y-current.bottom>6){current={left,right,top:y,bottom:y};lines.push(current);}
          else {current.left=Math.min(current.left,left);current.right=Math.max(current.right,right);current.bottom=y;}
        }
      }
      const quadrants=[0,0,0,0];
      for(let y=0;y<output.height;y++)for(let x=0;x<output.width;x++) {
        const i=(y*output.width+x)*4;
        if(output.data[i]>100&&output.data[i]>output.data[i+1]+70)quadrants[(y>output.height/2?2:0)+(x>output.width/2?1:0)]++;
      }
      return {angle:output.deskewAngle,shear:output.columnShear,lines,quadrants};
    } finally {worker.terminate();}
  }, lean);
  expect(result.angle).toBeCloseTo(2,0);
  if(lean>0) expect(result.shear).toBeGreaterThan(.07);
  else expect(result.shear).toBeLessThan(-.02);
  expect(result.lines).toHaveLength(22);
  expect(Math.max(...result.lines.map(line=>line.left))-Math.min(...result.lines.map(line=>line.left))).toBeLessThanOrEqual(4);
  result.quadrants.forEach(count=>expect(count).toBeGreaterThan(300));
});

test('automatic crop rejects an inner rectangle when it would discard headers or side text', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const canvas=document.createElement('canvas'); canvas.width=1000; canvas.height=1200;
    const ctx=canvas.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,1000,1200);
    ctx.strokeStyle='#111'; ctx.lineWidth=5; ctx.strokeRect(220,240,560,720);
    ctx.font='24px sans-serif'; ctx.fillStyle='#111';
    ctx.fillText('Do not lose this header or any of these words.',20,70);
    ctx.fillText('Keep this footer complete.',20,1140);
    const worker=new Worker('scanner-worker.js');
    try { return await new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);worker.onerror=reject;worker.postMessage({id:1,type:'detect',image:ctx.getImageData(0,0,1000,1200)});}); }
    finally {worker.terminate();}
  });
  expect(result.protectedText).toBe(true); expect(result.corners).toEqual([{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]);
});

test('a folded corner is not used to warp the text and edge cleanup keeps nearby colored content', async ({ page }) => {
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=1000;c.height=1200;const ctx=c.getContext('2d');
    ctx.fillStyle='#eee';ctx.fillRect(0,0,1000,1200);ctx.fillStyle='#174773';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(150,0);ctx.lineTo(0,150);ctx.closePath();ctx.fill();
    ctx.fillStyle='#222';ctx.font='24px sans-serif';for(let i=0;i<20;i++)ctx.fillText('Preserve each letter and its natural shape.',180,170+i*42);
    ctx.fillStyle='#d41414';ctx.fillRect(900,10,30,30);
    const worker=new Worker('scanner-worker.js');const call=(type,image,extra={})=>new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);worker.onerror=reject;worker.postMessage({id:1,type,image,...extra});});
    try{
      const image=ctx.getImageData(0,0,1000,1200),detection=await call('detect',image);
      const output=await call('process',image,{corners:detection.corners,rotation:0,cleanBackground:true,settings:{mode:'document',brightness:0,contrast:0,shadow:100,sharpness:0,whiten:80,ink:65,deskew:false}});
      let red=0;for(let i=0;i<output.data.length;i+=4)if(output.data[i]>100&&output.data[i]>output.data[i+1]+60)red++;
      return{detection,red};
    }finally{worker.terminate();}
  });
  expect(result.detection.boundaryLimited).toBe(true);expect(result.detection.corners).toEqual([{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]);
  expect(result.red).toBeGreaterThan(800);
});

test('dark desk texture outside a bright sheet does not force a full-frame crop',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=1000;c.height=1200;const ctx=c.getContext('2d');ctx.fillStyle='#716049';ctx.fillRect(0,0,1000,1200);
    ctx.font='20px sans-serif';ctx.fillStyle='#151515';for(let y=40;y<1180;y+=42){ctx.fillText('desk grain marks',4,y);ctx.fillText('table pattern',830,y);}
    ctx.fillStyle='#f0ede6';ctx.fillRect(200,90,600,1000);ctx.fillStyle='#222';
    for(let i=0;i<20;i++)ctx.fillText('The document itself is the crop.',240,160+i*41);
    const worker=new Worker('scanner-worker.js');
    try{return await new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);worker.onerror=reject;worker.postMessage({id:1,type:'detect',image:ctx.getImageData(0,0,1000,1200)});});}finally{worker.terminate();}
  });
  expect(result.detected).toBe(true);expect(result.corners[0].x).toBeGreaterThan(.15);expect(result.corners[2].x).toBeLessThan(.85);
});

test('a folded sheet touching the photo frame still crops the visible table before cleanup',async({page},testInfo)=>{
  await page.setViewportSize({width:515,height:1100}); await page.goto('/');
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=1000;c.height=1400;const ctx=c.getContext('2d');
    ctx.fillStyle='#174773';ctx.fillRect(0,0,1000,1400);ctx.fillStyle='#111';ctx.font='14px sans-serif';
    for(let y=20;y<1400;y+=28)ctx.fillText('grain',970,y);
    ctx.fillStyle='#e9e7e0';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(875,0);ctx.lineTo(955,70);ctx.lineTo(965,1330);ctx.lineTo(0,1360);ctx.closePath();ctx.fill();
    ctx.fillStyle='#222';ctx.font='22px sans-serif';for(let i=0;i<28;i++)ctx.fillText('Keep every word on the folded document.',120,70+i*40);
    ctx.fillText('Keep this complete footer.',60,1290);ctx.fillStyle='#c91616';ctx.fillRect(12,1250,20,20);
    const worker=new Worker('scanner-worker.js');const image=ctx.getImageData(0,0,c.width,c.height);
    const call=(type,extra={})=>new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);worker.onerror=reject;worker.postMessage({id:1,type,image,...extra});});
    try{
      const detection=await call('detect');
      const settings={mode:'original',brightness:0,contrast:0,shadow:0,sharpness:0,deskew:false};
      const cropped=await call('process',{corners:detection.corners,rotation:0,settings});
      const cleaned=await call('process',{corners:detection.corners,rotation:0,cleanBackground:true,settings:{...settings,mode:'document',shadow:100,whiten:80,ink:65}});
      let blue=0,red=0;for(let i=0;i<cleaned.data.length;i+=4){
        if(cleaned.data[i+2]>cleaned.data[i]+35&&cleaned.data[i+2]>cleaned.data[i+1]+15)blue++;
        if(cleaned.data[i]>100&&cleaned.data[i]>cleaned.data[i+1]+70)red++;
      }
      return {detection,width:cropped.width,height:cropped.height,blue,red,url:c.toDataURL('image/png')};
    }finally{worker.terminate();}
  });
  expect(result.detection.detected).toBe(true);
  expect(result.detection.corners[1].x).toBeGreaterThan(.95);expect(result.detection.corners[1].x).toBeLessThan(.97);
  expect(result.detection.corners[1].y).toBeLessThan(.005);
  expect(result.detection.corners[2].y).toBeGreaterThan(.94);expect(result.detection.corners[2].y).toBeLessThan(.97);
  expect(result.width).toBeLessThan(980);expect(result.height).toBeLessThan(1380);
  expect(result.blue).toBeLessThan(50);expect(result.red).toBeGreaterThan(300);
  await page.locator('#scan-files').setInputFiles({name:'folded-sheet.png',mimeType:'image/png',buffer:Buffer.from(result.url.split(',')[1],'base64')});
  await expect(page.locator('#grid .pcard')).toHaveCount(1);await page.locator('.scan-page-edit').click();
  await expect(page.locator('#scan-photo')).toBeVisible();await expect(page.locator('#scan-status')).toContainText('Edges detected');
  expect(await page.locator('[data-corner="1"]').evaluate(el=>parseFloat(el.style.left))).toBeLessThan(97);
  expect(await page.locator('[data-corner="2"]').evaluate(el=>parseFloat(el.style.top))).toBeLessThan(97);
  await page.screenshot({path:testInfo.outputPath('folded-sheet-crop.png')});
  await expect(page.locator('#scan-help')).not.toContainText('Text columns aligned');
  await page.locator('#scan-tab-result').click();await expect(page.locator('#scan-page')).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('folded-sheet-preview.png')});
});

test('a small mark crossing the detected edge expands that edge without abandoning the crop',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=1000;c.height=1400;const ctx=c.getContext('2d');
    ctx.fillStyle='#c7c3b9';ctx.fillRect(0,0,1000,1400);ctx.fillStyle='#eee';
    ctx.beginPath();ctx.moveTo(20,0);ctx.lineTo(960,30);ctx.lineTo(980,1400);ctx.lineTo(20,1380);ctx.closePath();ctx.fill();
    ctx.fillStyle='#222';ctx.font='22px sans-serif';for(let i=0;i<25;i++)ctx.fillText('Preserve nearby ink without retaining the whole table.',120,100+i*42);
    ctx.fillStyle='#c916c9';ctx.fillRect(16,1390,20,10);
    const worker=new Worker('scanner-worker.js'), image=ctx.getImageData(0,0,1000,1400);
    const call=(type,extra={})=>new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);worker.onerror=reject;worker.postMessage({id:1,type,image,...extra});});
    try{
      const detection=await call('detect');
      const output=await call('process',{corners:detection.corners,rotation:0,settings:{mode:'original',brightness:0,contrast:0,shadow:0,sharpness:0,deskew:false}});
      let magenta=0;for(let i=0;i<output.data.length;i+=4)if(output.data[i]>100&&output.data[i+2]>100&&output.data[i+1]<80)magenta++;
      return{detection,magenta,width:output.width};
    }finally{worker.terminate();}
  });
  expect(result.detection.detected).toBe(true);expect(result.detection.protectedText).toBe(false);
  expect(result.detection.corners[3].y).toBe(1);expect(result.detection.corners[3].x).toBeLessThan(.017);
  expect(result.width).toBeLessThan(980);expect(result.magenta).toBeGreaterThan(150);
});

test('a sheet overlapping a printed book and another white page wins over the enclosing background',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=800;c.height=1100;const ctx=c.getContext('2d');
    ctx.fillStyle='#45423d';ctx.fillRect(0,0,800,1100);
    ctx.fillStyle='#e8e5dc';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(330,0);ctx.lineTo(90,700);ctx.lineTo(0,800);ctx.closePath();ctx.fill();
    ctx.fillStyle='#5553a5';ctx.beginPath();ctx.moveTo(250,50);ctx.lineTo(780,120);ctx.lineTo(750,710);ctx.lineTo(50,600);ctx.closePath();ctx.fill();
    ctx.fillStyle='#fff';ctx.font='bold 36px serif';ctx.fillText('STUDENT HANDBOOK',270,170);
    ctx.fillStyle='#eee9df';ctx.beginPath();ctx.moveTo(160,200);ctx.lineTo(630,198);ctx.lineTo(650,930);ctx.lineTo(145,920);ctx.closePath();ctx.fill();
    ctx.fillStyle='#222';ctx.font='18px sans-serif';for(let i=0;i<22;i++)ctx.fillText('Preserve the document, exclude the book.',185,260+i*26);
    ctx.fillText('Keep the complete footer.',180,875);
    const w=new Worker('scanner-worker.js');try{return await new Promise((resolve,reject)=>{w.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);w.onerror=reject;w.postMessage({id:1,type:'detect',image:ctx.getImageData(0,0,800,1100)});});}finally{w.terminate();}
  });
  expect(result.detected).toBe(true);
  const expected=[{x:.2,y:200/1100},{x:630/800,y:198/1100},{x:650/800,y:930/1100},{x:145/800,y:920/1100}];
  result.corners.forEach((p,i)=>{expect(Math.abs(p.x-expected[i].x),JSON.stringify(result)).toBeLessThan(.045);expect(Math.abs(p.y-expected[i].y),JSON.stringify(result)).toBeLessThan(.045);});
});

for(const recoverable of [true,false])test(`a printed rule cannot discard a header when the outer top is ${recoverable?'visible':'outside the photo'}`,async({page})=>{
  const seed=[{x:.16,y:.17},{x:.9,y:.18},{x:.9,y:.92},{x:.1,y:.9}];
  // Reproduce the bad candidate independently of contour extraction, then run
  // the real recovery and text validation on the image. No private photo fixture.
  await page.route('**/scanner-worker.js*',async route=>{
    const response=await route.fetch(),source=await response.text();
    const anchor=/let protectedText\s*=\s*false\b[^;]*;/;
    expect(source).toMatch(anchor);
    const body=source.replace(anchor,match=>`best=${JSON.stringify(seed)}; usedFitted=false; ${match}`);
    await route.fulfill({response,body});
  });
  await page.goto('/');
  const results=await page.evaluate(async recoverable=>{
    const c=document.createElement('canvas');c.width=1000;c.height=1400;const ctx=c.getContext('2d');
    ctx.fillStyle='#414b74';ctx.fillRect(0,0,c.width,c.height);
    const top=recoverable?125:0;
    ctx.fillStyle='#e8e3d8';ctx.beginPath();ctx.moveTo(170,top);ctx.lineTo(900,top+10);ctx.lineTo(900,1290);ctx.lineTo(100,1260);ctx.closePath();ctx.fill();
    ctx.fillStyle='#222';ctx.font='bold 24px sans-serif';ctx.fillText('DOCUMENT HEADER — KEEP THIS',205,top+43);
    ctx.font='18px sans-serif';ctx.fillText('Reference and account details above the table',205,top+72);
    ctx.strokeStyle='#444';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(160,238);ctx.lineTo(900,252);ctx.stroke();
    for(let row=0;row<3;row++){
      ctx.strokeRect(200,290+row*235,660,130);
      for(let i=0;i<4;i++)ctx.fillText('Printed form details and values',215,315+row*235+i*25);
    }
    const w=new Worker('scanner-worker.js'),results=[];
    try{
      for(const height of [800,1400,2200]){
        const scaled=document.createElement('canvas');scaled.width=Math.round(height*1000/1400);scaled.height=height;scaled.getContext('2d').drawImage(c,0,0,scaled.width,height);
        const result=await new Promise((resolve,reject)=>{w.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.result);w.onerror=reject;w.postMessage({id:height,type:'detect',image:scaled.getContext('2d').getImageData(0,0,scaled.width,height)});});
        results.push({height,...result});
      }
    }finally{w.terminate();}
    return results;
  },recoverable);
  for(const result of results){
    if(recoverable){
      expect(result.detected,JSON.stringify(result)).toBe(true);
      expect(Math.max(result.corners[0].y,result.corners[1].y),JSON.stringify(result)).toBeLessThan(.12);
      const header=[{x:.205,y:153/1400},{x:.78,y:197/1400}];
      for(const p of header)expect(result.corners.every((a,i)=>{const b=result.corners[(i+1)%4];return(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)>=0;})).toBe(true);
    }else{
      expect(result.detected,JSON.stringify(result)).toBe(false);expect(result.protectedText).toBe(true);
      expect(result.corners).toEqual([{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]);
    }
  }
});
