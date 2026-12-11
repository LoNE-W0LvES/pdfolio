const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../scanner-core');
test('rejects crossed, degenerate, out-of-frame and nonfinite crop corners', () => {
  const full = core.fullFrame();
  assert.equal(core.validQuad(full), true);
  assert.equal(core.validQuad([full[0], full[2], full[1], full[3]]), false);
  assert.equal(core.validQuad(full.map(() => ({ x: .5, y: .5 }))), false);
  assert.equal(core.validQuad([{ x: -1, y: 0 }, ...full.slice(1)]), false);
  assert.equal(core.validQuad([{ x: NaN, y: 0 }, ...full.slice(1)]), false);
});
test('paper dimensions and margins have correct physical size without distorting the photo', () => {
  const layout = core.pageLayout({ paper: 'a4', orientation: 'portrait', margin: 5, dpi: 300 }, 1000, 2000);
  assert.ok(Math.abs(layout.width - 595.2756) < .001);
  assert.ok(Math.abs(layout.height - 841.8898) < .001);
  assert.equal(layout.imageWidth / layout.imageHeight, .5);
  assert.ok(layout.x >= 5 * 72 / 25.4 && layout.y >= 5 * 72 / 25.4 - .001);
  assert.throws(() => core.pageLayout({ paper: 'custom', width: 0, height: 297, margin: 0, dpi: 300 }, 100, 100));
  assert.throws(() => core.pageLayout({ paper: 'a4', margin: 110, dpi: 300 }, 100, 100));
});
test('landscape, custom and original-image size preserve the requested units', () => {
  const landscape = core.pageLayout({ paper: 'letter', orientation: 'landscape', margin: 0, dpi: 300 }, 1000, 1500);
  assert.equal(landscape.width, 792); assert.ok(Math.abs(landscape.height - 612) < .0001);
  const custom = core.pageLayout({ paper: 'custom', width: 100, height: 200, margin: 0, dpi: 200 }, 1000, 2000);
  assert.ok(Math.abs(custom.width - 100 * 72 / 25.4) < .0001);
  const original = core.pageLayout({ paper: 'original', margin: 0, dpi: 300 }, 1200, 1800);
  assert.ok(Math.abs(original.width - 288) < .0001); assert.ok(Math.abs(original.height - 432) < .0001);
});
