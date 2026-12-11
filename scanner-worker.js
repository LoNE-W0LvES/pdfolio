/* OpenCV runs here so contour detection and full-size cleanup do not block the UI. */
importScripts('scanner-core.js');
let runtime;
function loadCV() {
  if (!runtime) runtime = new Promise((resolve, reject) => {
    importScripts('https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.12.0-release.1/dist/opencv.js');
    const api = self.cv;
    // This build exposes an Emscripten thenable that resolves to itself.
    // Wrapping the module avoids an endless Promise assimilation loop.
    if (api.Mat) resolve({ cv: api });
    else {
      api.onRuntimeInitialized = () => resolve({ cv: api });
      api.onAbort = () => reject(new Error('The scanning engine could not start.'));
    }
  }).catch(error => { runtime = null; throw error; });
  return runtime;
}

function textMask(cv, gray) {
  const binary = new cv.Mat(), clean = cv.Mat.zeros(gray.rows, gray.cols, cv.CV_8U);
  const contours = new cv.MatVector(), hierarchy = new cv.Mat();
  const boxes = [];
  try {
    cv.adaptiveThreshold(gray, binary, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 16);
    cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const destination = clean.data, source = binary.data;
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      try {
        const box = cv.boundingRect(contour), area = cv.contourArea(contour);
        if (box.height < 3 || box.height > gray.rows * .07 || box.width > gray.cols * .18 || area < 3 || area > gray.rows * gray.cols * .005) continue;
        if (area / (box.width * box.height) < .08) continue;
        boxes.push(box);
        for (let y = box.y; y < box.y + box.height; y++) {
          const start = y * gray.cols + box.x;
          destination.set(source.subarray(start, start + box.width), start);
        }
      } finally { contour.delete(); }
    }
    return { mask: clean, boxes };
  } catch (error) { clean.delete(); throw error; }
  finally { binary.delete(); contours.delete(); hierarchy.delete(); }
}

function includesPoint(quad, point) {
  return quad.every((a, i) => {
    const b = quad[(i + 1) % 4];
    return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x) >= -0.0001;
  });
}

function fitPaperEdges(cv, mask, width, height) {
  const contours = new cv.MatVector(), hierarchy = new cv.Mat();
  let best = null, bestArea = 0;
  try {
    cv.findContours(mask, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i), hull = new cv.Mat(), polygon = new cv.Mat();
      try {
        const area = Math.abs(cv.contourArea(contour)) / (width * height);
        if (area < .5 || area < bestArea) continue;
        cv.convexHull(contour, hull);
        cv.approxPolyDP(hull, polygon, cv.arcLength(hull, true) * .003, true);
        const sides = {};
        for (let j = 0; j < polygon.rows; j++) {
          const next = (j + 1) % polygon.rows;
          const a = { x: polygon.data32S[j * 2], y: polygon.data32S[j * 2 + 1] };
          const b = { x: polygon.data32S[next * 2], y: polygon.data32S[next * 2 + 1] };
          const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
          let side;
          if (Math.abs(dy) < Math.abs(dx) * .4 && Math.abs(dx) > width * .35) {
            const y = (a.y + b.y) / 2;
            if (y < height * .3) side = 'top';
            else if (y > height * .7) side = 'bottom';
          } else if (Math.abs(dx) < Math.abs(dy) * .4 && Math.abs(dy) > height * .35) {
            const x = (a.x + b.x) / 2;
            if (x < width * .3) side = 'left';
            else if (x > width * .7) side = 'right';
          }
          if (side && (!sides[side] || length > sides[side].length)) sides[side] = { a, b, length };
        }
        if (!['top', 'right', 'bottom', 'left'].every(side => sides[side])) continue;
        const intersection = (one, two) => {
          const dx = one.b.x - one.a.x, dy = one.b.y - one.a.y;
          const ex = two.b.x - two.a.x, ey = two.b.y - two.a.y;
          const determinant = dx * ey - dy * ex;
          if (Math.abs(determinant) < 1) return null;
          const t = ((two.a.x - one.a.x) * ey - (two.a.y - one.a.y) * ex) / determinant;
          return { x: (one.a.x + t * dx) / (width - 1), y: (one.a.y + t * dy) / (height - 1) };
        };
        const corners = [intersection(sides.top, sides.left), intersection(sides.top, sides.right),
          intersection(sides.bottom, sides.right), intersection(sides.bottom, sides.left)];
        if (corners.some(p => !p || p.x < -.025 || p.x > 1.025 || p.y < -.025 || p.y > 1.025)) continue;
        const clipped = corners.map(p => ({ x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) }));
        if (!ScanCore.validQuad(clipped) || ScanCore.area(clipped) < .5) continue;
        // Four frame edges give no information about where the sheet ends.
        if (clipped.every((p, j) => Math.hypot(p.x - ScanCore.fullFrame()[j].x, p.y - ScanCore.fullFrame()[j].y) < .004)) continue;
        best = clipped; bestArea = area;
      } finally { contour.delete(); hull.delete(); polygon.delete(); }
    }
    return best;
  } finally { contours.delete(); hierarchy.delete(); }
}

function preserveEdgeMarks(corners, boxes, width, height) {
  const points = boxes.flatMap(box => [{x:box.x/width,y:box.y/height}, {x:(box.x+box.width)/width,y:box.y/height},
    {x:(box.x+box.width)/width,y:(box.y+box.height)/height}, {x:box.x/width,y:(box.y+box.height)/height}]);
  const lines = corners.map((a, i) => {
    const b = corners[(i + 1) % 4], nx = a.y - b.y, ny = b.x - a.x;
    const padding = Math.hypot(nx / width, ny / height);
    return { nx, ny, c: points.reduce((c, p) => Math.min(c, nx * p.x + ny * p.y - padding), nx * a.x + ny * a.y) };
  });
  const expanded = lines.map((line, i) => {
    const previous = lines[(i + 3) % 4], determinant = line.nx * previous.ny - previous.nx * line.ny;
    return { x: Math.max(0, Math.min(1, (line.c * previous.ny - previous.c * line.ny) / determinant)),
      y: Math.max(0, Math.min(1, (line.nx * previous.c - previous.nx * line.c) / determinant)) };
  });
  // A nearby edge mark needs a slight outward shift. A distant header or note
  // means the proposed document itself is wrong and still requires full frame.
  if (!ScanCore.validQuad(expanded) || expanded.some((p, i) => Math.hypot(p.x - corners[i].x, p.y - corners[i].y) > .02)
    || points.some(point => !includesPoint(expanded, point))) return null;
  return expanded;
}

function detect(cv, image) {
  const mats = [];
  const mat = () => { const m = new cv.Mat(); mats.push(m); return m; };
  try {
    const src = cv.matFromImageData(image); mats.push(src);
    const gray = mat(), blur = mat(), edges = mat(), threshold = mat(), closed = mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    cv.Canny(blur, edges, 35, 110);
    const kernel = cv.Mat.ones(5, 5, cv.CV_8U); mats.push(kernel);
    cv.morphologyEx(edges, closed, cv.MORPH_CLOSE, kernel);
    cv.threshold(blur, threshold, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    let best = null, bestScore = 0;
    // Edges catch dark paper too; Otsu catches clean light sheets with soft edges.
    for (const mask of [closed, threshold]) {
      const contours = new cv.MatVector(), hierarchy = new cv.Mat();
      try {
        cv.findContours(mask, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
        for (let i = 0; i < contours.size(); i++) {
          const contour = contours.get(i), approx = new cv.Mat();
          try {
            const contourArea = Math.abs(cv.contourArea(contour)) / (image.width * image.height);
            if (contourArea < 0.08) continue;
            const perimeter = cv.arcLength(contour, true);
            for (const epsilon of [0.005, 0.01, 0.015, 0.025, 0.04]) {
              cv.approxPolyDP(contour, approx, epsilon * perimeter, true);
              if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
              const points = ScanCore.orderCorners(Array.from({ length: 4 }, (_, j) => ({
                x: approx.data32S[j * 2] / (image.width - 1), y: approx.data32S[j * 2 + 1] / (image.height - 1)
              })));
              if (!ScanCore.validQuad(points)) continue;
              const coverage = ScanCore.area(points);
              // Reject frame borders and thin strips, favor large solid quadrilaterals.
              const touching = points.filter(p => p.x < 0.008 || p.y < 0.008 || p.x > 0.992 || p.y > 0.992).length;
              const isFrame = points.every(p => (p.x < 0.005 || p.x > 0.995) && (p.y < 0.005 || p.y > 0.995));
              if (isFrame) continue;
              const lengths = points.map((p, j) => Math.hypot((p.x - points[(j + 1) % 4].x) * image.width, (p.y - points[(j + 1) % 4].y) * image.height));
              if (Math.min(...lengths) / Math.max(...lengths) < 0.15) continue;
              const solidity = Math.min(contourArea, coverage) / Math.max(contourArea, coverage);
              const score = coverage * solidity * (touching ? 0.8 : 1);
              if (score > bestScore) { best = points; bestScore = score; }
            }
          } finally { contour.delete(); approx.delete(); }
        }
      } finally { contours.delete(); hierarchy.delete(); }
    }
    // A folded corner makes a five-sided silhouette. Recover the missing corner
    // by intersecting the long paper edges instead of treating the fold as a
    // perspective corner, or giving up and keeping the surrounding table.
    const fitted = fitPaperEdges(cv, threshold, image.width, image.height);
    if (fitted) best = fitted;
    let protectedText = false, boundaryLimited = false;
    if (best && !fitted) {
      const frameContacts = best.filter(p => p.x < .012 || p.x > .988 || p.y < .012 || p.y > .988).length;
      const insetCorner = best.some(p => ((p.y < .012 || p.y > .988) && Math.min(p.x, 1 - p.x) > .035)
        || ((p.x < .012 || p.x > .988) && Math.min(p.y, 1 - p.y) > .035));
      // A fold or a page extending beyond the photo is not a reliable paper corner.
      if (frameContacts >= 3 && ScanCore.area(best) > .8 && insetCorner) { best = null; boundaryLimited = true; }
    }
    if (best) {
      best = ScanCore.expandQuad(best, fitted ? .003 : .008);
      const evidence = textMask(cv, gray);
      try {
        const tones = [], samples = gray.data, stride = Math.max(1, Math.ceil(Math.max(image.width, image.height) / 120));
        for (let y = 0; y < image.height; y += stride) for (let x = 0; x < image.width; x += stride) {
          if (includesPoint(best, { x: x / image.width, y: y / image.height })) tones.push(samples[y * image.width + x]);
        }
        tones.sort((a, b) => a - b); const paperTone = tones[Math.floor(tones.length * .85)] || 255;
        const outside = [];
        for (const box of evidence.boxes) {
          const points = [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y },
            { x: box.x + box.width, y: box.y + box.height }, { x: box.x, y: box.y + box.height }];
          if (points.some(point => !includesPoint(best, { x: point.x / image.width, y: point.y / image.height }))) {
            const center = { x: (box.x + box.width / 2) / image.width, y: (box.y + box.height / 2) / image.height };
            const distance = Math.min(...best.map((a, i) => {
              const b = best[(i + 1) % 4], dx = b.x - a.x, dy = b.y - a.y;
              const t = Math.max(0, Math.min(1, ((center.x - a.x) * dx + (center.y - a.y) * dy) / (dx * dx + dy * dy)));
              return Math.hypot(center.x - a.x - t * dx, center.y - a.y - t * dy);
            }));
            const neighborhood = [], exterior = [], pad = Math.max(5, box.height);
            for (let y = Math.max(0, box.y - pad); y < Math.min(image.height, box.y + box.height + pad); y += 3)
              for (let x = Math.max(0, box.x - pad); x < Math.min(image.width, box.x + box.width + pad); x += 3) {
                neighborhood.push(samples[y * image.width + x]);
                if ((x < box.x || x >= box.x + box.width || y < box.y || y >= box.y + box.height)
                  && !includesPoint(best, { x: x / image.width, y: y / image.height })) exterior.push(samples[y * image.width + x]);
              }
            neighborhood.sort((a, b) => a - b);
            const surroundingTone = neighborhood[Math.floor(neighborhood.length * .9)] || 0;
            exterior.sort((a, b) => a - b);
            const exteriorTone = exterior[Math.floor(exterior.length * .8)] ?? 255;
            // Desk texture is not a reason to keep the entire camera frame. Keep
            // the conservative text guard for bright paper and near-edge glyphs.
            if (distance > .025 && surroundingTone < paperTone * .85) continue;
            if (exterior.length >= 8 && exteriorTone < paperTone * .75) continue;
            outside.push(box);
          }
        }
        // Favor keeping a note/header over a confident-looking inner rectangle.
        if (outside.length) {
          best = preserveEdgeMarks(best, outside, image.width, image.height);
          if (!best) protectedText = true;
        }
      } finally { evidence.mask.delete(); }
    }
    return { corners: best || ScanCore.fullFrame(), detected: !!best, protectedText, boundaryLimited };
  } finally { mats.forEach(m => m.delete()); }
}

function cleanCameraBackground(cv, src) {
  const gray = new cv.Mat(), small = new cv.Mat(), binary = new cv.Mat(), hierarchy = new cv.Mat(), mask = new cv.Mat(), full = new cv.Mat();
  const ink = new cv.Mat(), inkHierarchy = new cv.Mat(), protectedFull = new cv.Mat(), expanded = new cv.Mat();
  const contours = new cv.MatVector(), inkContours = new cv.MatVector(); let content, kernel;
  try {
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    const scale = Math.min(1, 1000 / Math.max(src.cols, src.rows));
    cv.resize(gray, small, new cv.Size(Math.round(src.cols * scale), Math.round(src.rows * scale)), 0, 0, cv.INTER_AREA);
    cv.GaussianBlur(small, binary, new cv.Size(3, 3), 0);
    cv.threshold(binary, binary, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    let largest = -1, area = 0;
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i); try { const value = Math.abs(cv.contourArea(contour)); if (value > area) { largest = i; area = value; } } finally { contour.delete(); }
    }
    if (largest < 0 || area < small.rows * small.cols * .55) return;
    mask.create(small.rows, small.cols, cv.CV_8U); mask.setTo(new cv.Scalar(0));
    cv.drawContours(mask, contours, largest, new cv.Scalar(255), cv.FILLED);
    cv.resize(mask, full, new cv.Size(src.cols, src.rows), 0, 0, cv.INTER_NEAREST);
    content = textMask(cv, small);
    cv.threshold(small, ink, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
    cv.findContours(ink, inkContours, inkHierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    for (let i = 0; i < inkContours.size(); i++) {
      const contour = inkContours.get(i);
      try {
        const box = cv.boundingRect(contour), area = Math.abs(cv.contourArea(contour));
        if (area < 3 || area > small.cols * small.rows * .3 || box.width > small.cols * .85 || box.height > small.rows * .6) continue;
        // Also protect large headings, stamps and drawings that are not character-sized.
        cv.rectangle(content.mask, new cv.Point(Math.max(0, box.x - 2), Math.max(0, box.y - 2)),
          new cv.Point(Math.min(small.cols - 1, box.x + box.width + 2), Math.min(small.rows - 1, box.y + box.height + 2)), new cv.Scalar(255), cv.FILLED);
      } finally { contour.delete(); }
    }
    kernel = cv.Mat.ones(3, 3, cv.CV_8U); cv.dilate(content.mask, expanded, kernel);
    cv.resize(expanded, protectedFull, new cv.Size(src.cols, src.rows), 0, 0, cv.INTER_NEAREST);
    const rgba = src.data, paper = full.data, protect = protectedFull.data;
    const edge = Math.round(Math.min(src.cols, src.rows) * .06);
    for (let y = 0; y < src.rows; y++) for (let x = 0; x < src.cols; x++) {
      const p = y * src.cols + x, i = p * 4;
      const neutral = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) < 25;
      const nearEdge = x < edge || y < edge || x >= src.cols - edge || y >= src.rows - edge;
      if (!paper[p] || (!protect[p] && nearEdge && neutral)) rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 255;
    }
  } finally {
    gray.delete(); small.delete(); binary.delete(); hierarchy.delete(); mask.delete(); full.delete(); contours.delete();
    ink.delete(); inkHierarchy.delete(); protectedFull.delete(); expanded.delete(); inkContours.delete(); content?.mask.delete(); kernel?.delete();
  }
}

function estimateDeskew(cv, image) {
  const gray = new cv.Mat(), small = new cv.Mat(), rotated = new cv.Mat();
  let evidence;
  try {
    cv.cvtColor(image, gray, cv.COLOR_RGBA2GRAY);
    const scale = Math.min(1, 900 / Math.max(gray.cols, gray.rows));
    cv.resize(gray, small, new cv.Size(Math.round(gray.cols * scale), Math.round(gray.rows * scale)), 0, 0, cv.INTER_AREA);
    evidence = textMask(cv, small);
    if (evidence.boxes.length < 15) return 0;
    const center = new cv.Point(small.cols / 2, small.rows / 2);
    const score = angle => {
      const transform = cv.getRotationMatrix2D(center, angle, 1);
      try { cv.warpAffine(evidence.mask, rotated, transform, new cv.Size(small.cols, small.rows), cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0)); }
      finally { transform.delete(); }
      let sum = 0; const pixels = rotated.data;
      for (let y = 0; y < rotated.rows; y++) {
        let count = 0;
        for (let x = 0, offset = y * rotated.cols; x < rotated.cols; x++) if (pixels[offset + x]) count++;
        sum += count * count;
      }
      return sum;
    };
    const baseline = score(0); let best = baseline, angle = 0;
    for (let candidate = -6; candidate <= 6; candidate += .25) {
      const value = score(candidate);
      if (value > best) { best = value; angle = candidate; }
    }
    const coarse = angle;
    for (let candidate = coarse - .2; candidate <= coarse + .2; candidate += .05) {
      const value = score(candidate);
      if (value > best) { best = value; angle = candidate; }
    }
    return Math.abs(angle) >= .15 && Math.abs(angle) < 5.9 && best > baseline * 1.012 ? Math.round(angle * 20) / 20 : 0;
  } finally { gray.delete(); small.delete(); rotated.delete(); evidence?.mask.delete(); }
}

function estimateColumnShear(cv, image, angle) {
  const gray = new cv.Mat(), small = new cv.Mat(), aligned = new cv.Mat(), joined = new cv.Mat();
  const contours = new cv.MatVector(), hierarchy = new cv.Mat();
  let evidence, kernel;
  try {
    cv.cvtColor(image, gray, cv.COLOR_RGBA2GRAY);
    const scale = Math.min(1, 1000 / Math.max(gray.cols, gray.rows));
    cv.resize(gray, small, new cv.Size(Math.round(gray.cols * scale), Math.round(gray.rows * scale)), 0, 0, cv.INTER_AREA);
    evidence = textMask(cv, small);
    if (evidence.boxes.length < 40) return 0;
    const heights = evidence.boxes.map(box => box.height).sort((a, b) => a - b);
    const glyphHeight = heights[Math.floor(heights.length / 2)];
    const transform = cv.getRotationMatrix2D(new cv.Point(small.cols / 2, small.rows / 2), angle, 1);
    try { cv.warpAffine(evidence.mask, aligned, transform, new cv.Size(small.cols, small.rows), cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0)); }
    finally { transform.delete(); }
    // Join letters into words/lines, leaving the wide gaps between columns open.
    kernel = cv.Mat.ones(3, Math.max(3, Math.round(glyphHeight * 1.6) | 1), cv.CV_8U);
    cv.dilate(aligned, joined, kernel);
    cv.findContours(joined, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const starts = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      try {
        const box = cv.boundingRect(contour);
        if (box.width >= glyphHeight * 2 && box.height >= glyphHeight * .5 && box.height <= glyphHeight * 3)
          starts.push({ x: box.x, y: box.y + box.height / 2 });
      } finally { contour.delete(); }
    }
    if (starts.length < 10 || starts.length > 300) return 0;
    const tolerance = Math.max(2, glyphHeight * .22);
    const score = slope => {
      const sorted = starts.map(p => ({ ...p, intercept: p.x - slope * p.y })).sort((a, b) => a.intercept - b.intercept);
      let value = 0; const groups = [];
      for (let i = 0; i < sorted.length;) {
        let end = i + 1;
        while (end < sorted.length && sorted[end].intercept - sorted[i].intercept <= tolerance * 2) end++;
        const points = sorted.slice(i, end).sort((a, b) => a.y - b.y);
        const rows = points.filter((p, j) => !j || p.y - points[j - 1].y > glyphHeight);
        const span = rows.length ? rows.at(-1).y - rows[0].y : 0;
        if (rows.length >= 5 && span > small.rows * .28) {
          value += rows.length * rows.length * span / small.rows;
          groups.push(rows);
        }
        i = end;
      }
      return { value, groups };
    };
    const baseline = score(0); let best = baseline, slope = 0;
    for (let candidate = -.10; candidate <= .1001; candidate += .002) {
      const result = score(candidate);
      if (result.value > best.value) { best = result; slope = candidate; }
    }
    const coarse = slope;
    for (let candidate = coarse - .002; candidate <= coarse + .002; candidate += .00025) {
      const result = score(candidate);
      if (result.value > best.value) { best = result; slope = candidate; }
    }
    const count = best.groups.reduce((sum, group) => sum + group.length, 0);
    if (Math.abs(slope) < .006 || Math.abs(slope) > .095 || best.value < baseline.value * 1.2 || count < 10) return 0;
    if (best.groups.length < 2 && (count < 12 || best.groups[0].at(-1).y - best.groups[0][0].y < small.rows * .55)) return 0;
    // Fit each column with its own intercept; shared slope corrects lean without
    // forcing paragraph indents or separate table columns onto a common margin.
    let numerator = 0, denominator = 0;
    for (const group of best.groups) {
      const mx = group.reduce((sum, p) => sum + p.x, 0) / group.length;
      const my = group.reduce((sum, p) => sum + p.y, 0) / group.length;
      for (const p of group) { numerator += (p.y - my) * (p.x - mx); denominator += (p.y - my) ** 2; }
    }
    const fitted = denominator ? numerator / denominator : 0;
    return Math.abs(fitted - slope) < .008 ? fitted : slope;
  } finally {
    gray.delete(); small.delete(); aligned.delete(); joined.delete(); contours.delete(); hierarchy.delete(); evidence?.mask.delete(); kernel?.delete();
  }
}

function process(cv, image, corners, settings, rotation, maxEdge, cleanBackground = false) {
  const mats = [];
  const mat = () => { const m = new cv.Mat(); mats.push(m); return m; };
  try {
    const src = cv.matFromImageData(image); mats.push(src);
    const [width, height] = ScanCore.cropSize(corners, image.width, image.height, 0, maxEdge);
    const from = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap(p => [p.x * (image.width - 1), p.y * (image.height - 1)]));
    const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width - 1, 0, width - 1, height - 1, 0, height - 1]);
    mats.push(from, to);
    const transform = cv.getPerspectiveTransform(from, to); mats.push(transform);
    const warped = mat();
    cv.warpPerspective(src, warped, transform, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
    let output = warped;
    if (rotation) {
      output = mat();
      cv.rotate(warped, output, rotation === 90 ? cv.ROTATE_90_CLOCKWISE : rotation === 180 ? cv.ROTATE_180 : cv.ROTATE_90_COUNTERCLOCKWISE);
    }
    const deskewAngle = settings.deskew ? estimateDeskew(cv, output) : 0;
    const columnShear = settings.deskew ? estimateColumnShear(cv, output, deskewAngle) : 0;
    const gray = mat(); cv.cvtColor(output, gray, cv.COLOR_RGBA2GRAY);
    let background;
    if (settings.shadow > 0 && settings.mode !== 'original') {
      // Estimate paper illumination at low resolution, suppressing text before smoothing.
      const small = mat(), expanded = mat(); background = mat();
      const scale = Math.min(1, 320 / Math.max(output.cols, output.rows));
      cv.resize(gray, small, new cv.Size(Math.max(2, Math.round(output.cols * scale)), Math.max(2, Math.round(output.rows * scale))), 0, 0, cv.INTER_AREA);
      const kernel = cv.Mat.ones(9, 9, cv.CV_8U); mats.push(kernel);
      cv.dilate(small, expanded, kernel);
      cv.GaussianBlur(expanded, small, new cv.Size(31, 31), 0);
      cv.resize(small, background, new cv.Size(output.cols, output.rows), 0, 0, cv.INTER_LINEAR);
    }
    const rgba = output.data, luminance = gray.data, illumination = background?.data;
    const documentMode = settings.mode === 'document';
    const paper = Math.max(0, Math.min(100, settings.whiten ?? 80));
    const ink = Math.max(0, Math.min(100, settings.ink ?? 65));
    const shadow = settings.shadow / 100;
    let blackPoint = 45, whitePoint = 255 - paper * 0.3;
    if (documentMode) {
      // Estimate the dark end from text, not the whole page (which is mostly paper).
      // A fixed contrast boost leaves faint strokes gray and amplifies paper texture.
      const histogram = new Uint32Array(160); let count = 0;
      for (let p = 0; p < luminance.length; p++) {
        const gain = illumination ? 1 + (255 / Math.max(35, illumination[p]) - 1) * shadow : 1;
        const value = Math.round(luminance[p] * gain);
        if (value < histogram.length) { histogram[value]++; count++; }
      }
      if (count > luminance.length * .001) {
        let cumulative = 0;
        for (let value = 0; value < histogram.length; value++) {
          cumulative += histogram[value];
          if (cumulative >= count * .7) { blackPoint = Math.max(35, Math.min(130, value)); break; }
        }
      }
      blackPoint *= .4 + ink / 100;
    }
    const contrast = Math.pow((100 + settings.contrast) / 100, 2);
    const brightness = settings.brightness * 2.55;
    const color = documentMode || settings.mode === 'color' || settings.mode === 'original';
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      const gain = illumination ? 1 + ((documentMode ? 255 : 245) / Math.max(35, illumination[p]) - 1) * shadow : 1;
      let documentTone, colorWeight;
      if (documentMode) {
        const level = Math.max(0, Math.min(1, (luminance[p] * gain - blackPoint) / (whitePoint - blackPoint)));
        documentTone = Math.pow(level, .8) * 255;
        const chroma = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
        colorWeight = Math.max(0, Math.min(1, (chroma * gain - 18) / 40)) * .7;
      }
      for (let c = 0; c < 3; c++) {
        const normalized = Math.min(255, (color ? rgba[i + c] : luminance[p]) * gain);
        const value = documentMode ? documentTone * (1 - colorWeight) + normalized * colorWeight : normalized;
        rgba[i + c] = Math.max(0, Math.min(255, (value - 128) * contrast + 128 + brightness));
      }
    }
    if (settings.sharpness > 0 && settings.mode !== 'bw') {
      const softened = mat(), sharpened = mat();
      cv.GaussianBlur(output, softened, new cv.Size(0, 0), 1);
      const amount = settings.sharpness / 100;
      cv.addWeighted(output, 1 + amount, softened, -amount, 0, sharpened);
      output = sharpened;
    }
    if (settings.mode === 'bw') {
      const cleaned = mat(), binary = mat(), result = mat();
      cv.cvtColor(output, cleaned, cv.COLOR_RGBA2GRAY);
      // Keep the neighborhood proportional to resolution so preview and export agree.
      const block = Math.max(3, Math.round(Math.min(output.cols, output.rows) * 0.035) | 1);
      cv.adaptiveThreshold(cleaned, binary, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, settings.threshold);
      cv.cvtColor(binary, result, cv.COLOR_GRAY2RGBA); output = result;
    }
    // Normalize lighting before cleaning edges; rotate last so the added white
    // canvas cannot bias the paper estimate or create a gray frame around it.
    if (cleanBackground && settings.mode === 'document') cleanCameraBackground(cv, output);
    if (deskewAngle || columnShear) {
      const affine = cv.getRotationMatrix2D(new cv.Point(output.cols / 2, output.rows / 2), deskewAngle, 1); mats.push(affine);
      const coefficients = affine.data64F;
      // Correct horizontal baselines and vertical columns independently. A pure
      // rotation cannot make both perpendicular when the camera introduced shear.
      for (let i = 0; i < 3; i++) coefficients[i] -= columnShear * coefficients[i + 3];
      const bounds = [[0, 0], [output.cols, 0], [output.cols, output.rows], [0, output.rows]].map(([x, y]) => ({
        x: coefficients[0] * x + coefficients[1] * y + coefficients[2],
        y: coefficients[3] * x + coefficients[4] * y + coefficients[5]
      }));
      const left = Math.min(...bounds.map(p => p.x)), top = Math.min(...bounds.map(p => p.y));
      const outWidth = Math.ceil(Math.max(...bounds.map(p => p.x)) - left) + 4;
      const outHeight = Math.ceil(Math.max(...bounds.map(p => p.y)) - top) + 4;
      coefficients[2] += 2 - left; coefficients[5] += 2 - top;
      const straightened = mat();
      cv.warpAffine(output, straightened, affine, new cv.Size(outWidth, outHeight), settings.mode === 'bw' ? cv.INTER_NEAREST : cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
      output = straightened;
    }
    return { width: output.cols, height: output.rows, deskewAngle, columnShear, data: new Uint8ClampedArray(output.data) };
  } finally { mats.forEach(m => m.delete()); }
}

self.onmessage = async ({ data: request }) => {
  try {
    const { cv } = await loadCV();
    const result = request.type === 'detect' ? detect(cv, request.image) : process(cv, request.image, request.corners, request.settings, request.rotation, request.maxEdge || 4096, request.cleanBackground);
    self.postMessage({ id: request.id, result }, result.data ? [result.data.buffer] : []);
  } catch (error) {
    self.postMessage({ id: request.id, error: typeof error === 'number' ? 'The image could not be processed. Try a smaller photo.' : (error.message || String(error)) });
  }
};
