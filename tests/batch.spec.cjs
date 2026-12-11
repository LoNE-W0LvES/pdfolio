const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { PDFDocument } = require('pdf-lib');

async function photos(page) {
  return page.evaluate(() => {
    const first=document.createElement('canvas');first.width=1000;first.height=800;
    const ctx=first.getContext('2d');ctx.fillStyle='#36404a';ctx.fillRect(0,0,1000,800);
    ctx.fillStyle='#bdb8b0';ctx.fillRect(100,60,800,680);ctx.fillStyle='#555';ctx.font='22px sans-serif';
    for(let i=0;i<15;i++)ctx.fillText('Every selected page keeps its own document crop.',160,130+i*35);
    const second=document.createElement('canvas');second.width=800;second.height=1000;
    const other=second.getContext('2d');other.translate(800,0);other.rotate(Math.PI/2);other.drawImage(first,0,0);
    return [first.toDataURL(),second.toDataURL()];
  });
}
const payload=(data,name)=>({name,mimeType:'image/png',buffer:Buffer.from(data.split(',')[1],'base64')});
const corners=page=>page.locator('[data-corner]').evaluateAll(elements=>elements.map(el=>[el.style.left,el.style.top]));

test('live multi-edit syncs sidebar settings while keeping independent crops and free page sizes',async({page})=>{
  await page.goto('/');const values=await photos(page);
  await page.locator('#fi').setInputFiles([payload(values[0],'wide.png'),payload(values[1],'tall.png')]);
  await expect(page.locator('#grid .pcard')).toHaveCount(2);await page.locator('#btn-all').click();await page.locator('#btn-scan-edit').click();
  await expect(page.locator('#scan-source')).toHaveJSProperty('width',1000);await expect(page.locator('#scan-sync')).toBeVisible();await expect(page.locator('#scan-sync')).not.toBeChecked();
  await page.locator('[data-corner="0"]').focus();await page.keyboard.press('Shift+ArrowRight');const first=await corners(page);
  await page.locator('.scan-thumb').last().click();await expect(page.locator('#scan-source')).toHaveJSProperty('width',800);const second=await corners(page);
  await page.locator('.scan-thumb').first().click();await expect(page.locator('#scan-source')).toHaveJSProperty('width',1000);await page.locator('#scan-sync').check();
  await page.locator('#scan-brightness').fill('20');await page.locator('#scan-ink').fill('45');await page.locator('#scan-paper').selectOption('original');await page.locator('#scan-margin').fill('0');
  await page.locator('.scan-thumb').last().click();await expect(page.locator('#scan-source')).toHaveJSProperty('width',800);await expect(page.locator('#scan-brightness')).toHaveValue('20');await expect(page.locator('#scan-ink')).toHaveValue('45');await expect(page.locator('#scan-paper')).toHaveValue('original');
  expect(await corners(page)).toEqual(second);
  await page.locator('#scan-sync').uncheck();await page.locator('#scan-brightness').fill('-5');
  await page.locator('.scan-thumb').first().click();await expect(page.locator('#scan-source')).toHaveJSProperty('width',1000);await expect(page.locator('#scan-brightness')).toHaveValue('20');expect(await corners(page)).toEqual(first);
  await page.locator('#scan-add').click();await expect(page.locator('#scan-dialog')).not.toBeVisible();await expect(page.locator('#grid .pcard')).toHaveCount(2);
  await page.locator('#btn-export').click();const promise=page.waitForEvent('download');await page.locator('#btn-quick-export').click();
  const pdf=await PDFDocument.load(await fs.readFile(await(await promise).path()));
  const a=pdf.getPage(0).getSize(),b=pdf.getPage(1).getSize();expect(Math.abs(a.width/a.height-b.width/b.height)).toBeGreaterThan(.2);
});

test('scanned PDF pages clean automatically at import while digital PDF text stays selectable',async({page})=>{
  await page.goto('/');const values=await photos(page);const pdf=await PDFDocument.create();
  pdf.addPage([300,400]).drawText('Preserve original digital text',{x:20,y:350,size:16});
  const image=await pdf.embedPng(Buffer.from(values[0].split(',')[1],'base64'));
  pdf.addPage([500,700]).drawImage(image,{x:0,y:0,width:500,height:700});
  await page.locator('#fi').setInputFiles({name:'mixed.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
  await expect(page.locator('#grid .pcard')).toHaveCount(2);await expect(page.locator('#scan-dialog')).not.toBeVisible();
  await page.locator('#btn-all').click();await page.locator('#btn-export').click();const promise=page.waitForEvent('download');await page.locator('#btn-quick-export').click();
  const bytes=await fs.readFile(await(await promise).path());
  const result=await page.evaluate(async bytes=>{
    const doc=await pdfjsLib.getDocument({data:new Uint8Array(bytes)}).promise;
    const text=await(await doc.getPage(1)).getTextContent();const page=await doc.getPage(2);const view=page.getViewport({scale:.5});
    const c=document.createElement('canvas');c.width=Math.ceil(view.width);c.height=Math.ceil(view.height);const ctx=c.getContext('2d');await page.render({canvasContext:ctx,viewport:view}).promise;
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;let white=0;for(let i=0;i<pixels.length;i+=4)if(Math.min(pixels[i],pixels[i+1],pixels[i+2])>=245)white++;
    await doc.destroy();return{text:text.items.map(item=>item.str).join(' '),white:white/(pixels.length/4)};
  },[...bytes]);
  expect(result.text).toContain('Preserve original digital text');expect(result.white).toBeGreaterThan(.65);
});

test('auto-clean import checkbox can disable processing and stays synchronized between views',async({page})=>{
  await page.goto('/');const values=await photos(page);let requests=0;
  await page.route('**/scanner-worker.js*',route=>{requests++;return route.abort();});
  await page.locator('#auto-clean-start').uncheck();await page.locator('#fi').setInputFiles(payload(values[0],'original.png'));
  await expect(page.locator('#grid .pcard')).toHaveCount(1);await expect(page.locator('#auto-clean-imports')).not.toBeChecked();expect(requests).toBe(0);
  await page.locator('.scan-page-edit').click();await expect(page.locator('#scan-mode')).toHaveValue('original');await expect(page.locator('#scan-deskew')).not.toBeChecked();
});
