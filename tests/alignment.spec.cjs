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
