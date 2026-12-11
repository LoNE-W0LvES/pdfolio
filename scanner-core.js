/* Shared, DOM-free scan geometry. Coordinates are normalized to the source photo. */
(function (root) {
  'use strict';
  const PAPER = { a3: [297, 420], a4: [210, 297], a5: [148, 210], letter: [215.9, 279.4], legal: [215.9, 355.6], tabloid: [279.4, 431.8] };
  function matchPaper(aspect) {
    if (!Number.isFinite(aspect) || aspect <= 0) throw new Error('Cannot estimate paper size from this crop.');
    const ratio = Math.min(aspect, 1 / aspect);
    const choices = ['a4', 'letter', 'legal', 'tabloid'].map(paper => ({ paper, error: Math.abs(Math.log(ratio / (PAPER[paper][0] / PAPER[paper][1]))) }));
    choices.sort((a, b) => a.error - b.error);
    return { paper: choices[0].error <= .045 ? choices[0].paper : 'original', landscape: aspect > 1 };
  }
  const fullFrame = () => [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  function area(points) {
    return points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length];
      return sum + p.x * q.y - q.x * p.y;
    }, 0) / 2;
  }
  function orderCorners(points) {
    const center = points.reduce((s, p) => ({ x: s.x + p.x / 4, y: s.y + p.y / 4 }), { x: 0, y: 0 });
    const sorted = [...points].sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
    const start = sorted.reduce((best, p, i) => p.x + p.y < sorted[best].x + sorted[best].y ? i : best, 0);
    return sorted.slice(start).concat(sorted.slice(0, start));
  }
  function validQuad(points) {
    if (!Array.isArray(points) || points.length !== 4 || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) return false;
    if (area(points) < 0.01) return false;
    return points.every((p, i) => {
      const q = points[(i + 1) % 4], r = points[(i + 2) % 4];
      return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 0.00001;
    });
  }
  function cropSize(points, width, height, rotation = 0, maxEdge = 4096) {
    if (!validQuad(points)) throw new Error('Corners must form a document without crossing.');
    const p = points.map(v => ({ x: v.x * (width - 1), y: v.y * (height - 1) }));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    let w = Math.max(dist(p[0], p[1]), dist(p[3], p[2]));
    let h = Math.max(dist(p[0], p[3]), dist(p[1], p[2]));
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    w = Math.max(2, Math.round(w * scale)); h = Math.max(2, Math.round(h * scale));
    return rotation % 180 ? [h, w] : [w, h];
  }
  function expandQuad(points, padding = .025) {
    const center = points.reduce((sum, point) => ({ x: sum.x + point.x / 4, y: sum.y + point.y / 4 }), { x: 0, y: 0 });
    const expanded = points.map(point => ({ x: Math.max(0, Math.min(1, center.x + (point.x - center.x) * (1 + padding))),
      y: Math.max(0, Math.min(1, center.y + (point.y - center.y) * (1 + padding))) }));
    return validQuad(expanded) ? expanded : points;
  }
  function pageLayout(options, imageWidth, imageHeight, cropAspect = imageWidth / imageHeight) {
    const dpi = Number(options.dpi);
    if (![150, 200, 300].includes(dpi)) throw new Error('Choose 150, 200, or 300 DPI.');
    const automatic = options.paper === 'auto' ? matchPaper(cropAspect) : null;
    const paper = automatic?.paper || options.paper;
    let mm;
    if (paper === 'original') mm = [imageWidth * 25.4 / dpi, imageHeight * 25.4 / dpi];
    else if (paper === 'custom') mm = [Number(options.width), Number(options.height)];
    else mm = PAPER[paper]?.slice();
    if (!mm || mm.some(v => !Number.isFinite(v) || v < 10 || v > 2000)) throw new Error('Page dimensions must be between 10 and 2000 mm.');
    if (paper !== 'original' && (automatic ? automatic.landscape : options.orientation === 'landscape')) mm.reverse();
    const margin = Number(options.margin);
    if (!Number.isFinite(margin) || margin < 0 || margin * 2 >= Math.min(...mm)) throw new Error('Margins must leave space for the document.');
    const pt = 72 / 25.4;
    const [width, height] = mm.map(v => v * pt);
    const padding = margin * pt;
    const scale = Math.min((width - 2 * padding) / imageWidth, (height - 2 * padding) / imageHeight);
    return { paper, width, height, x: (width - imageWidth * scale) / 2, y: (height - imageHeight * scale) / 2,
      imageWidth: imageWidth * scale, imageHeight: imageHeight * scale,
      rasterWidth: Math.max(2, Math.round(imageWidth * scale * dpi / 72)),
      rasterHeight: Math.max(2, Math.round(imageHeight * scale * dpi / 72)) };
  }
  const api = { PAPER, matchPaper, fullFrame, area, orderCorners, validQuad, cropSize, expandQuad, pageLayout };
  root.ScanCore = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
