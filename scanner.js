/* Document scanner UI. Original File objects stay untouched; edits are recipes. */
(() => {
  'use strict';
  const core = window.ScanCore;
  const defaults = () => ({ mode: 'document', brightness: 0, contrast: 0, shadow: 100, sharpness: 25, threshold: 12, whiten: 80, ink: 65, deskew: true });
  const defaultPageOptions = () => ({ paper: 'auto', width: 210, height: 297, orientation: 'portrait', margin: 5, dpi: 300 });
  const session = { items: [], active: null, busy: false, view: 'crop', revision: 0, source: null, result: null };
  let worker, nextRequest = 0, previewTimer, lastFocus, comparing = false;
  const pending = new Map();
  const dialog = document.createElement('dialog');
  dialog.id = 'scan-dialog';
  dialog.setAttribute('aria-labelledby', 'scan-title');
  dialog.innerHTML = `
    <header class="scan-header">
      <div class="logo-mark">P</div><div><h2 id="scan-title">Scan / Adjust</h2><p class="scan-sub">Edit your document pages. Save to keep their groups and position.</p></div>
      <div class="spacer"></div><button class="btn" id="scan-close" aria-label="Close photo editor"><span>Cancel</span> ✕</button>
    </header>
    <div class="scan-body">
      <aside class="scan-rail" aria-label="Document pages"><div id="scan-list"></div></aside>
      <section class="scan-work" aria-label="Document editor">
        <div class="scan-tabs"><button class="btn" id="scan-tab-crop" aria-pressed="true">1 · Crop</button><button class="btn" id="scan-tab-result" aria-pressed="false">2 · Preview</button><button class="btn scan-mobile-tab" id="scan-tab-settings" aria-pressed="false">Settings</button><span id="scan-counter">No pages</span></div>
        <div class="scan-viewport" id="scan-viewport">
          <div id="scan-empty"><div class="scan-symbol">▱</div><h3>No pages left.</h3><p>Save changes to remove these pages from the workspace, or cancel to keep them.</p></div>
          <div id="scan-photo" hidden><canvas id="scan-source" aria-label="Original photo"></canvas><svg id="scan-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><path id="scan-shade" fill="rgba(0,0,0,.55)" fill-rule="evenodd"></path><polygon id="scan-polygon" fill="rgba(245,166,35,.06)" stroke="#f5a623" stroke-width="2" vector-effect="non-scaling-stroke"></polygon></svg>${['Top left', 'Top right', 'Bottom right', 'Bottom left'].map((label, i) => `<button class="scan-corner" data-corner="${i}" aria-label="${label} crop corner" title="${label}: drag or use arrow keys; Shift for larger steps">${i + 1}</button>`).join('')}<canvas id="scan-loupe" width="180" height="180" hidden></canvas></div>
          <canvas id="scan-page" hidden aria-label="Processed document on selected paper size"></canvas>
        </div>
        <div class="scan-tools" id="scan-tools"><button class="btn" id="scan-detect">Detect edges</button><button class="btn" id="scan-full">Full image</button><button class="btn" id="scan-rotate">↻ Rotate</button><button class="btn" id="scan-before">Show original</button><button class="btn" id="scan-up" aria-label="Move scan earlier">↑</button><button class="btn" id="scan-down" aria-label="Move scan later">↓</button><button class="btn danger" id="scan-remove">Remove</button></div>
        <p class="scan-help" id="scan-help">Drag the four corners to the paper edges. Arrow keys move a focused corner; Shift moves faster.</p>
      </section>
      <aside class="scan-settings" aria-label="Scan settings">
        <label class="scan-check" id="scan-sync-label" hidden><input type="checkbox" id="scan-sync"> Sync settings across selected pages</label>
        <p class="scan-note" id="scan-sync-help" hidden>Cleanup and paper options sync. Every page keeps its own corners and automatic text alignment; Free size is calculated per page.</p>
        <fieldset id="scan-image-settings"><legend>Document finish</legend>
          <label class="scan-check"><input type="checkbox" id="scan-deskew" checked> Auto straighten text and columns</label>
          <label class="scan-setting"><span>Appearance</span><select id="scan-mode"><option value="document">Document · white paper</option><option value="color">Clean color</option><option value="gray">Grayscale</option><option value="bw">Black & white</option><option value="original">Original color</option></select></label>
          ${[['brightness','Brightness',-50,50,0],['contrast','Contrast',-50,80,0],['shadow','Shadow reduction',0,100,100],['whiten','Paper whitening',0,100,80],['ink','Ink strength',0,100,65],['sharpness','Sharpen',0,100,25],['threshold','Text threshold',2,30,12]].map(([id,label,min,max,value]) => `<label class="scan-setting" id="scan-setting-${id}"><span>${label}<output id="scan-value-${id}" for="scan-${id}">${value}</output></span><input type="range" id="scan-${id}" min="${min}" max="${max}" value="${value}"></label>`).join('')}
          <p class="scan-note">Document finish makes printed text darker and paper white. Choose Clean color for photos, artwork, or faint gray marks you need to keep.</p>
          <div class="scan-pair"><button class="btn" id="scan-reset">Reset finish</button><button class="btn" id="scan-apply">Apply to all</button></div><p class="scan-note">Apply to all copies the finish. Every photo keeps its own crop.</p>
        </fieldset>
        <fieldset><legend>Paper size · edited pages</legend>
          <label class="scan-setting"><span>Paper size</span><select id="scan-paper"><option value="auto">Auto · match cropped page</option><option value="a3">A3 · 297 × 420 mm</option><option value="a4">A4 · 210 × 297 mm</option><option value="a5">A5 · 148 × 210 mm</option><option value="letter">US Letter · 8.5 × 11 in</option><option value="legal">US Legal · 8.5 × 14 in</option><option value="tabloid">Tabloid · 11 × 17 in</option><option value="original">Free · auto from each crop</option><option value="custom">Custom size</option></select></label>
          <p class="scan-note" id="scan-paper-info">Auto estimates size from the crop. A-series shapes default to A4; physical size needs a reference or manual choice.</p>
          <div class="scan-pair" id="scan-custom" hidden><label class="scan-setting"><span>Width (mm)</span><input id="scan-width" type="number" min="10" max="2000" value="210" step="0.1"></label><label class="scan-setting"><span>Height (mm)</span><input id="scan-height" type="number" min="10" max="2000" value="297" step="0.1"></label></div>
          <label class="scan-setting"><span>Orientation</span><select id="scan-orientation"><option value="portrait">Portrait / as entered</option><option value="landscape">Landscape / swap sides</option></select></label>
          <div class="scan-pair"><label class="scan-setting"><span>Margin (mm)</span><input id="scan-margin" type="number" min="0" max="100" value="5" step="1"></label><label class="scan-setting"><span>Resolution</span><select id="scan-dpi"><option value="150">150 DPI</option><option value="200">200 DPI</option><option value="300" selected>300 DPI</option></select></label></div>
          <p class="scan-note">Fits the whole document without stretching. White space fills any difference in shape. Resolution is limited by the source photo.</p>
        </fieldset>
      </aside>
    </div>
    <div id="scan-status" role="status" aria-live="polite">Ready. Choose document photos to get started.</div>
    <footer class="scan-footer"><button class="btn" id="scan-retake" hidden>Retake</button><span class="scan-note">Save, then use your usual PDF export controls.</span><span class="spacer"></span><button class="btn gold" id="scan-add">Save changes</button></footer>
    <input id="scan-files" type="file" accept="image/*" multiple hidden>`;
  document.body.append(dialog);
  const $ = id => document.getElementById('scan-' + id);
  dialog.insertBefore($('tab-crop').parentElement, dialog.querySelector('.scan-body'));
  const current = () => session.items.find(item => item.id === session.active);
  const say = (message, error = false) => { $('status').textContent = message; $('status').dataset.error = String(error); };
  const cameraButton = document.createElement('button'); cameraButton.id = 'btn-camera'; cameraButton.className = 'btn'; cameraButton.setAttribute('aria-label', 'Camera');
  cameraButton.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 6h4l2-3h4l2 3h4a1 1 0 0 1 1 1v13H3V7a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></svg><span>Camera</span>';
  document.getElementById('topbar').insertBefore(cameraButton, document.getElementById('btn-add-top'));
  const welcome = document.createElement('div'); welcome.className = 'scan-welcome';
  welcome.innerHTML = 'Or photograph a document.<br><button class="btn" id="btn-camera-welcome">Open camera</button>';
  document.getElementById('drop-ring').append(welcome);
  function open() {
    lastFocus = document.activeElement; dialog.showModal(); updateControls();
    if (location.protocol === 'file:') say('Scanning needs a local server. Run python -m http.server 8000 in the PDFolio folder, then open http://localhost:8000.', true);
  }
  cameraButton.addEventListener('click', openCamera);
  document.getElementById('btn-camera-welcome').addEventListener('click', event => { event.stopPropagation(); openCamera(); });
  function close() { if (!session.busy || session.preparingCapture) dialog.close(); }
  $('close').onclick = close;
  dialog.addEventListener('cancel', event => { if (session.busy && !session.preparingCapture) event.preventDefault(); });
  dialog.addEventListener('close', () => { ++session.revision; if (session.preparingCapture) { session.preparingCapture = false; session.busy = false; } lastFocus?.focus(); });
  // Keep workspace keyboard shortcuts away from scans, including Delete and Ctrl+A.
  dialog.addEventListener('keydown', event => event.stopPropagation());
  $('files').onchange = async event => {
    const files = [...event.target.files]; event.target.value = '';
    if (window.pdfolioScannerBridge) await window.pdfolioScannerBridge.importFiles(files);
  };
  dialog.addEventListener('dragover', event => { event.preventDefault(); event.stopPropagation(); });
  dialog.addEventListener('drop', event => { event.preventDefault(); event.stopPropagation(); say('Save or cancel your edits, then drop new files into the workspace.'); });
  const camera = document.createElement('dialog'); camera.id = 'camera-dialog'; camera.setAttribute('aria-labelledby', 'camera-title');
  camera.innerHTML = `<header class="scan-header"><div><h2 id="camera-title">Photograph a document</h2><p class="scan-sub">Capture, check the crop, then clean the page.</p></div><span class="spacer"></span><button class="btn" id="camera-close" aria-label="Close camera">Close ✕</button></header>
    <div class="camera-view"><video id="camera-video" autoplay muted playsinline aria-label="Live camera preview"></video></div>
    <p id="camera-status" role="status" aria-live="polite">Starting camera…</p>
    <footer class="scan-footer camera-controls"><select id="camera-device" aria-label="Choose camera" hidden></select><label id="camera-light-label"><span id="camera-light-name">Flash</span><select id="camera-light" aria-label="Flash or torch" disabled><option value="off">Unavailable</option></select></label><button class="btn" id="camera-native" hidden>Phone camera app</button><button class="btn" id="camera-retry">Retry camera</button><button class="btn" id="camera-file">Choose a photo</button><span class="spacer"></span><button class="btn gold" id="camera-capture" disabled>Capture page</button></footer><input type="file" id="camera-native-file" accept="image/*" capture="environment" hidden>`;
  document.body.append(camera);
  const cam = name => document.getElementById('camera-' + name);
  let cameraStream, cameraRun = 0, cameraFocus, cameraCapturing = false, photoCapture, photoFlash = false, torchAvailable = false, torchOn = false;
  const cameraStatus = (message, error = false) => { cam('status').textContent = message; cam('status').dataset.error = String(error); };
  function stopCamera() {
    if (torchOn) cameraStream?.getVideoTracks().forEach(track => { try { track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {}); } catch (_) {} });
    ++cameraRun; cameraStream?.getTracks().forEach(track => track.stop()); cameraStream = null;
    photoCapture = null; torchOn = false; photoFlash = false; torchAvailable = false;
    cam('light').disabled = true; cam('light').replaceChildren(new Option('Unavailable', 'off'));
    cam('video').srcObject = null; cam('capture').disabled = true; cam('device').disabled = true;
  }
  async function startCamera(deviceId) {
    stopCamera(); const run = cameraRun;
    cam('retry').hidden = false; cam('retry').disabled = true; cameraStatus('Allow camera access in your browser to see a live preview.');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access needs HTTPS or localhost in a supported browser.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
        width: { ideal: 3840 }, height: { ideal: 2160 }
      } });
      if (run !== cameraRun || !camera.open) { stream.getTracks().forEach(track => track.stop()); return; }
      cameraStream = stream; const video = cam('video'); video.srcObject = stream; await video.play();
      if (run !== cameraRun || !camera.open) return;
      const track = stream.getVideoTracks()[0];
      let capabilities = {};
      try { capabilities = track.getCapabilities?.() || {}; } catch (_) { /* Camera can still work without optional capability APIs. */ }
      torchAvailable = capabilities.torch === true || (Array.isArray(capabilities.torch) && capabilities.torch.includes(true));
      let fillModes = [];
      if (typeof window.ImageCapture === 'function') {
        try {
          photoCapture = new ImageCapture(track);
          let timer;
          const native = await Promise.race([photoCapture.getPhotoCapabilities?.(), new Promise(resolve => { timer = setTimeout(() => resolve(null), 2500); })]).finally(() => clearTimeout(timer));
          if (run !== cameraRun || !camera.open) return;
          if (!native) photoCapture = null;
          fillModes = native?.fillLightMode || [];
        } catch (_) { if (run !== cameraRun || !camera.open) return; photoCapture = null; }
      }
      if (run !== cameraRun || !camera.open) return;
      photoFlash = fillModes.includes('flash') || fillModes.includes('auto');
      const lightModes = [new Option(photoFlash || torchAvailable ? 'Off' : 'Unavailable', 'off')];
      if (fillModes.includes('flash') || (!photoFlash && torchAvailable)) lightModes.push(new Option(photoFlash ? 'On' : 'On · continuous light', 'flash'));
      if (photoFlash && fillModes.includes('auto')) lightModes.push(new Option('Auto', 'auto'));
      cam('light-name').textContent = photoFlash ? 'Flash' : torchAvailable ? 'Torch' : 'Flash';
      cam('light').replaceChildren(...lightModes); cam('light').disabled = !photoFlash && !torchAvailable;
      cam('light-label').title = photoFlash ? 'Flash fires when the photo is taken.' : torchAvailable ? 'Keeps the camera light on while framing and capturing.' : 'This camera/browser does not expose flash control. The phone camera app may offer it.';
      cam('native').hidden = !window.matchMedia('(pointer: coarse)').matches && !navigator.maxTouchPoints;
      const ready = () => {
        if (run !== cameraRun || !camera.open) return;
        cam('capture').disabled = !video.videoWidth || !video.videoHeight;
        if (!cam('capture').disabled) cameraStatus(photoFlash || torchAvailable ? 'Frame the whole page. Capture, then review the crop.' : 'Frame the whole page. Flash is not exposed by this camera/browser; the phone camera app may offer it.');
      };
      video.onloadeddata = ready; ready();
      stream.getVideoTracks()[0].onended = () => {
        if (run === cameraRun && camera.open) { cam('capture').disabled = true; cam('retry').hidden = false; cameraStatus('The camera stopped. Click Retry camera to reconnect.', true); }
      };
      try {
        const devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
        if (run !== cameraRun || !camera.open) return;
        cam('device').replaceChildren(...devices.map((device, index) => new Option(device.label || `Camera ${index + 1}`, device.deviceId)));
        cam('device').value = stream.getVideoTracks()[0].getSettings().deviceId || devices[0]?.deviceId || '';
        cam('device').hidden = devices.length < 2; cam('device').disabled = false;
      } catch (_) { cam('device').hidden = true; }
    } catch (error) {
      if (run !== cameraRun || !camera.open) return;
      stopCamera();
      const messages = {
        NotAllowedError: 'Camera permission was denied. Allow camera access in your browser settings, then click Retry camera.',
        NotFoundError: 'No camera was found. Connect a camera and retry, or choose an existing photo.',
        NotReadableError: 'The camera is unavailable or in use by another app. Close that app, then retry.',
        OverconstrainedError: 'That camera is unavailable. Click Retry camera to use the default camera.'
      };
      cameraStatus(messages[error.name] || error.message, true);
    } finally { if (camera.open && (run === cameraRun || !cameraStream)) { cam('retry').disabled = false; cam('retry').hidden = !!cameraStream; } }
  }
  function openCamera() {
    if (camera.open) return;
    cameraFocus = document.activeElement; camera.showModal(); cameraCapturing = false; startCamera();
  }
  camera.addEventListener('keydown', event => event.stopPropagation());
  camera.addEventListener('cancel', stopCamera);
  camera.addEventListener('close', () => { stopCamera(); cameraFocus?.focus(); });
  cam('close').onclick = () => { stopCamera(); camera.close(); };
  cam('retry').onclick = () => startCamera();
  cam('device').onchange = () => startCamera(cam('device').value);
  cam('light').onchange = async () => {
    if (!cameraStream || photoFlash || !torchAvailable) return;
    const run = cameraRun, enabled = cam('light').value === 'flash'; cam('light').disabled = true;
    try {
      await cameraStream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: enabled }] });
      if (run !== cameraRun || !camera.open) return;
      const actual = cameraStream.getVideoTracks()[0].getSettings?.().torch;
      if (typeof actual === 'boolean' && actual !== enabled) throw new Error('The camera did not change torch state.');
      torchOn = enabled; cameraStatus(enabled ? 'Torch on. Check the crop after capture.' : 'Torch off.');
    } catch (_) { if (run === cameraRun && camera.open) { cam('light').value = torchOn ? 'flash' : 'off'; cameraStatus('The browser could not change the light. Try the phone camera app for flash control.', true); } }
    finally { if (run === cameraRun && camera.open) cam('light').disabled = false; }
  };
  cam('native').onclick = () => {
    stopCamera(); cam('retry').hidden = false; cam('retry').disabled = false;
    cameraStatus('Use your phone camera’s flash controls. After taking the photo, review its crop here.');
    cam('native-file').click();
  };
  cam('native-file').onchange = async event => {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    stopCamera(); camera.close(); await reviewCapture(file);
  };
  cam('file').onclick = () => { stopCamera(); camera.close(); document.getElementById('fi-add').click(); };
  window.addEventListener('pagehide', stopCamera);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && camera.open && !cameraCapturing) { stopCamera(); cam('retry').hidden = false; cam('retry').disabled = false; cameraStatus('Camera paused. Retry to resume the preview.'); }
  });
  cam('capture').onclick = async () => {
    if (cameraCapturing || !cameraStream || !cam('video').videoWidth) return;
    cameraCapturing = true; const run = cameraRun;
    cam('capture').disabled = true; cam('device').disabled = true; cam('retry').disabled = true;
    cam('light').disabled = true;
    try {
      const video = cam('video'), canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      let photo;
      if (photoCapture?.takePhoto) {
        try { photo = await photoCapture.takePhoto(photoFlash ? { fillLightMode: cam('light').value } : undefined); }
        catch (error) { if (photoFlash && cam('light').value !== 'off') throw new Error('Flash capture failed. Switch flash off, or use the phone camera app.'); }
      }
      photo ||= await blob(canvas, 'image/jpeg', .96); canvas.width = canvas.height = 1;
      if (run !== cameraRun || !camera.open) return;
      if (!window.pdfolioScannerBridge) throw new Error('Workspace tools have not loaded. Check your connection and retry.');
      const file = new File([photo], 'Camera ' + new Date().toISOString().replace(/[:.]/g, '-') + (photo.type === 'image/png' ? '.png' : '.jpg'), { type: photo.type || 'image/jpeg' });
      stopCamera(); camera.close(); await reviewCapture(file);
    } catch (error) {
      if (camera.open && run === cameraRun) { cameraStatus(error.message, true); cam('capture').disabled = false; cam('device').disabled = false; cam('retry').disabled = false; cam('light').disabled = !photoFlash && !torchAvailable; }
    } finally { cameraCapturing = false; }
  };
  function failWorker(message) {
    worker?.terminate(); worker = null;
    for (const job of pending.values()) { clearTimeout(job.timer); job.reject(new Error(message)); }
    pending.clear();
  }
  function request(type, image, extra = {}) {
    return new Promise((resolve, reject) => {
      if (!worker) {
        if (location.protocol === 'file:') { reject(new Error('Serve PDFolio over http://localhost to use the scanner.')); return; }
        worker = new Worker('scanner-worker.js');
        worker.onmessage = ({ data }) => {
          const job = pending.get(data.id); if (!job) return;
          clearTimeout(job.timer); pending.delete(data.id);
          data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
        };
        worker.onerror = event => { event.preventDefault(); failWorker('Could not load the scanning engine. Check your connection and try Detect edges again.'); };
      }
      const id = ++nextRequest;
      pending.set(id, { resolve, reject, timer: setTimeout(() => failWorker('Scanning timed out. Try again with a smaller photo or check your connection.'), 90000) });
      worker.postMessage({ id, type, image, ...extra }, [image.data.buffer]);
    });
  }
  async function decode(file, maxEdge) {
    let image, url;
    try {
      // Browsers apply camera EXIF orientation during decoding.
      if (typeof createImageBitmap === 'function') {
        try { image = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { /* use HTMLImage fallback */ }
      }
      if (!image) {
        url = URL.createObjectURL(file); image = new Image(); image.src = url; await image.decode();
      }
      const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
      const scale = Math.min(1, maxEdge / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(width * scale)); canvas.height = Math.max(2, Math.round(height * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas;
    } catch (_) { throw new Error(`Cannot read “${file.name}”. Try a JPEG, PNG, or WebP photo (convert HEIC first if needed).`); }
    finally { image?.close?.(); if (url) URL.revokeObjectURL(url); }
  }
  const pixels = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  function setBusy(busy) { session.busy = busy; updateControls(); }
  function updateControls() {
    const noItem = !current(), busy = session.busy || session.preparingCapture;
    for (const button of dialog.querySelectorAll('button')) button.disabled = busy;
    $('close').disabled = session.busy && !session.preparingCapture;
    for (const id of ['tools', 'image-settings']) {
      if (id === 'image-settings') $(id).disabled = busy || noItem || (session.capture && !session.cropConfirmed);
      else $(id).querySelectorAll('button').forEach(button => button.disabled = busy || noItem);
    }
    for (const id of ['tab-crop', 'tab-result']) $(id).disabled = busy || !session.items.length;
    $('tab-settings').disabled = busy || noItem || (session.capture && !session.cropConfirmed);
    $('add').disabled = busy || (session.capture && session.cropConfirmed && !session.result);
    const fullFrame = current()?.corners.every((point, index) => Math.hypot(point.x - core.fullFrame()[index].x, point.y - core.fullFrame()[index].y) < .001);
    $('add').textContent = session.capture ? session.cropConfirmed ? 'Add page' : fullFrame && !current()?.detected ? 'Keep full image' : 'Use crop' : 'Save changes';
    for (const input of dialog.querySelectorAll('.scan-settings input,.scan-settings select,.scan-footer input')) input.disabled = busy || (input.closest('#scan-image-settings') && noItem);
    $('orientation').disabled = busy || ['original', 'auto'].includes($('paper').value);
    $('up').disabled = busy || noItem || session.items.indexOf(current()) === 0;
    $('down').disabled = busy || noItem || session.items.indexOf(current()) === session.items.length - 1;
    for (const id of ['rotate', 'before']) $(id).disabled = busy || noItem || (session.capture && !session.cropConfirmed);
    $('counter').textContent = session.items.length ? `${session.items.indexOf(current()) + 1} / ${session.items.length} pages` : 'No pages';
  }
  function setPageOptions(options = defaultPageOptions()) {
    for (const [key, value] of Object.entries(options)) if ($(key)) $(key).value = value;
    $('custom').hidden = $('paper').value !== 'custom'; updateControls();
  }
  async function prepareRecipe(file, options = {}) {
    if (file.size > 50 * 1024 * 1024) throw new Error('Photo exceeds 50 MB: ' + file.name);
    const canvas = await decode(file, 1200);
    let detection, warning;
    try { detection = options.autoProcess === false ? { corners: core.fullFrame(), detected: false } : await request('detect', pixels(canvas)); }
    catch (error) { detection = { corners: core.fullFrame(), detected: false }; warning = 'Photo imported without cleanup. Open Scan / Adjust to retry. ' + error.message; }
    const thumb = document.createElement('canvas'); thumb.width = 130; thumb.height = Math.round(canvas.height / canvas.width * 130);
    thumb.getContext('2d').drawImage(canvas, 0, 0, thumb.width, thumb.height);
    const settings = options.autoProcess === false ? { ...defaults(), mode: 'original', shadow: 0, sharpness: 0, deskew: false } : defaults();
    return { file, thumbnail: thumb.toDataURL('image/jpeg', .65), ...detection, autoCrop: options.autoProcess !== false, rotation: 0, settings, pageOptions: defaultPageOptions(), warning };
  }
  async function processRecipe(scan, skipProcessing = false) {
    let bytes;
    try { bytes = await buildPage(scan, scan.pageOptions, skipProcessing || !!scan.warning); }
    catch (error) {
      scan.warning = 'Photo imported without cleanup. Open Scan / Adjust to retry. ' + error.message;
      scan.corners = core.fullFrame(); scan.detected = false;
      bytes = await buildPage(scan, scan.pageOptions, true);
    }
    return { bytes, scan };
  }
  async function prepareImage(file, options = {}) {
    return processRecipe(await prepareRecipe(file, options), options.autoProcess === false);
  }
  async function editPages(entries, options = {}) {
    if (session.busy) return;
    session.items = entries.map(entry => ({ ...entry.scan, id: entry.id,
      corners: entry.scan.corners.map(point => ({ ...point })), settings: { ...entry.scan.settings },
      pageOptions: { ...entry.scan.pageOptions }, rotation: (entry.scan.rotation + entry.rotation) % 360
    }));
    session.originalIds = entries.map(entry => entry.id); session.view = 'crop'; session.capture = !!options.capture; session.cropConfirmed = !session.capture; session.preparingCapture = session.capture;
    dialog.dataset.capture = String(session.capture); dialog.dataset.panel = 'crop'; $('retake').hidden = !session.capture;
    $('sync').checked = false; $('sync-label').hidden = entries.length < 2; $('sync-help').hidden = entries.length < 2;
    dialog.querySelector('.scan-footer .scan-note').textContent = session.capture ? 'First crop the original photo. Whitening starts after you confirm.' : entries.some(entry => entry.scan.fromPdf)
      ? 'Saving cleanup turns edited PDF pages into scanned images. Other PDF pages keep their text and graphics.'
      : 'Save, then use your usual PDF export controls.';
    setPageOptions(session.items[0]?.pageOptions); open(); await selectItem(session.items[0]?.id || null);
    if (current()?.warning) say(current().warning, true);
  }
  async function reviewCapture(file) {
    let canvas;
    try { canvas = await decode(file, 1600); }
    catch (error) { window.pdfolioScannerBridge?.notify(error.message, 'err'); return; }
    const thumb = document.createElement('canvas');
    thumb.width = 130; thumb.height = Math.round(canvas.height / canvas.width * 130); thumb.getContext('2d').drawImage(canvas, 0, 0, thumb.width, thumb.height);
    const scan = { file, thumbnail: thumb.toDataURL('image/jpeg', .65), corners: core.fullFrame(), detected: false, autoCrop: true,
      rotation: 0, settings: defaults(), pageOptions: defaultPageOptions() };
    await editPages([{ id: 'capture_' + crypto.randomUUID(), rotation: 0, scan }], { capture: true });
    const id = session.active;
    if (!dialog.open) { canvas.width = canvas.height = 1; return; }
    setBusy(true); say('Finding the paper edges on the original photo…');
    try {
      const detection = await request('detect', pixels(canvas));
      if (!dialog.open || session.active !== id) return;
      Object.assign(current(), detection); drawCorners(); updatePaperInfo();
      say(detection.detected ? 'Check the proposed crop, adjust the corners, then tap Use crop.' : 'No reliable crop found. Drag the four corners around the paper, or explicitly keep the full image.');
    } catch (_) { if (dialog.open && session.active === id) say('Automatic detection is unavailable. You can adjust the corners manually before processing.', true); }
    finally { if (dialog.open && session.active === id) { session.preparingCapture = false; setBusy(false); } canvas.width = canvas.height = 1; }
  }
  function confirmCaptureCrop() {
    if (session.busy || !session.source) return;
    session.cropConfirmed = true; session.view = 'result'; dialog.dataset.panel = 'result';
    showViews(); updateControls(); say('Cropping first, then cleaning the page…'); schedulePreview();
  }
  $('retake').onclick = () => { dialog.close(); setTimeout(openCamera, 0); };
  function renderList() {
    $('list').replaceChildren();
    session.items.forEach((item, index) => {
      const button = document.createElement('button'); button.className = 'scan-thumb'; button.setAttribute('aria-current', String(item.id === session.active));
      const image = document.createElement('img'); image.src = item.thumbnail; image.alt = ''; const label = document.createElement('span'); label.textContent = `${index + 1} · ${item.file.name}`;
      button.append(image, label); button.onclick = () => selectItem(item.id); button.title = item.file.name; button.disabled = session.busy; $('list').append(button);
    });
  }
  async function selectItem(id) {
    if (session.busy) return;
    session.active = id; session.source = null; session.result = null; ++session.revision;
    $('source').width = $('source').height = 2;
    const item = current(); renderList(); updateControls(); showViews();
    if (!item) return;
    readSettings();
    setPageOptions(item.pageOptions);
    say('Loading photo…');
    try {
      const canvas = await decode(item.file, 1600);
      if (session.active !== id) return;
      session.source = canvas;
      const source = $('source'); source.width = canvas.width; source.height = canvas.height; source.getContext('2d').drawImage(canvas, 0, 0);
      drawCorners(); showViews(); fitPhoto(); updatePaperInfo();
      say(item.boundaryLimited ? 'Kept the full image to protect text near folded or incomplete page edges. Text alignment is automatic.' : item.protectedText ? 'Kept the full image because the detected crop could exclude text. Adjust corners if needed.' : item.detected ? 'Edges detected with room around the paper. Check all four corners.' : 'No clear document boundary found. Drag the corners to the paper edges, or keep the full image.');
      schedulePreview();
    } catch (error) { say(error.message, true); }
  }
  function readSettings() {
    const settings = { ...defaults(), ...current()?.settings };
    for (const [key, value] of Object.entries(settings)) {
      if (typeof value === 'boolean') $(key).checked = value;
      else $(key).value = value;
      if ($('value-' + key)) $('value-' + key).value = value;
    }
    $('setting-threshold').hidden = settings.mode !== 'bw';
    $('setting-sharpness').hidden = settings.mode === 'bw';
    $('setting-shadow').hidden = settings.mode === 'original';
    $('setting-whiten').hidden = settings.mode !== 'document';
    $('setting-ink').hidden = settings.mode !== 'document';
  }
  function showViews() {
    comparing = false;
    $('before').textContent = 'Show original'; $('overlay').hidden = false;
    dialog.querySelectorAll('[data-corner]').forEach(button => button.hidden = false);
    const hasItem = !!current();
    $('empty').hidden = hasItem;
    $('photo').hidden = !hasItem || !session.source || session.view !== 'crop';
    $('page').hidden = !hasItem || session.view !== 'result' || !session.result;
    $('tab-crop').setAttribute('aria-pressed', String(dialog.dataset.panel !== 'settings' && session.view === 'crop'));
    $('tab-result').setAttribute('aria-pressed', String(dialog.dataset.panel !== 'settings' && session.view === 'result'));
    $('tab-settings').setAttribute('aria-pressed', String(dialog.dataset.panel === 'settings'));
    $('help').textContent = session.view === 'crop' ? 'Drag the four corners to the paper edges. Arrow keys move a focused corner; Shift moves faster.' : 'This is your PDF page layout. Compare with the original, then tune the finish on the right.';
  }
  $('tab-crop').onclick = () => { session.view = 'crop'; dialog.dataset.panel = 'crop'; showViews(); fitPhoto(); };
  $('tab-result').onclick = () => {
    if (session.capture && !session.cropConfirmed) { confirmCaptureCrop(); return; }
    session.view = 'result'; dialog.dataset.panel = 'result'; showViews(); schedulePreview();
  };
  $('tab-settings').onclick = () => {
    if (session.capture && !session.cropConfirmed) { say('Confirm the crop before applying cleanup settings.'); return; }
    dialog.dataset.panel = 'settings'; showViews();
  };
  function fitPhoto() {
    if (!session.source) return;
    const viewport = $('viewport');
    const available = Math.max(60, viewport.clientHeight - 50);
    $('photo').style.setProperty('--scan-fit', Math.min(780, available * session.source.width / session.source.height) + 'px');
    const page = $('page');
    page.style.width = Math.max(100, Math.min(viewport.clientWidth - 60, available * page.width / page.height)) + 'px';
  }
  new ResizeObserver(fitPhoto).observe($('viewport'));
  function drawCorners() {
    if (!current()) return;
    const corners = current().corners;
    const coords = corners.map(p => `${p.x * 1000},${p.y * 1000}`).join(' ');
    $('polygon').setAttribute('points', coords);
    $('shade').setAttribute('d', 'M0,0 H1000 V1000 H0 Z M' + corners.map(p => `${p.x * 1000},${p.y * 1000}`).join(' L') + ' Z');
    dialog.querySelectorAll('[data-corner]').forEach((button, i) => { button.style.left = corners[i].x * 100 + '%'; button.style.top = corners[i].y * 100 + '%'; });
  }
  function moveCorner(index, point) {
    if (session.busy || !current() || !session.source) return;
    const corners = current().corners.map(p => ({ ...p }));
    corners[index] = { x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) };
    if (!core.validQuad(corners)) return;
    current().corners = corners; current().autoCrop = false; cropChanged(); drawCorners(); schedulePreview();
  }
  function cropChanged() {
    if (session.capture) { session.cropConfirmed = false; session.result = null; session.view = 'crop'; dialog.dataset.panel = 'crop'; showViews(); }
    updateControls(); updatePaperInfo();
  }
  function loupe(index) {
    if (!session.source) return;
    const p = current().corners[index], source = session.source, canvas = $('loupe'), ctx = canvas.getContext('2d');
    canvas.hidden = false;
    canvas.style.right = p.x > .5 ? 'auto' : '8px'; canvas.style.left = p.x > .5 ? '8px' : 'auto';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 180, 180);
    ctx.drawImage(source, p.x * source.width - 45, p.y * source.height - 45, 90, 90, 0, 0, 180, 180);
    ctx.strokeStyle = '#f5a623'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(80, 90); ctx.lineTo(100, 90); ctx.moveTo(90, 80); ctx.lineTo(90, 100); ctx.stroke();
  }
  dialog.querySelectorAll('[data-corner]').forEach(button => {
    const index = Number(button.dataset.corner); let dragging = false;
    button.onpointerdown = event => {
      if (session.busy || !session.source) return;
      event.preventDefault(); button.focus(); dragging = true; button.setPointerCapture(event.pointerId); loupe(index);
    };
    button.onpointermove = event => {
      if (!dragging) return;
      const bounds = $('photo').getBoundingClientRect(); moveCorner(index, { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height }); loupe(index);
    };
    button.onpointerup = button.onpointercancel = () => { dragging = false; $('loupe').hidden = true; };
    button.onkeydown = event => {
      if (!current() || !session.source) return;
      const movement = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!movement) return;
      event.preventDefault(); const step = event.shiftKey ? .01 : .001, p = current().corners[index];
      moveCorner(index, { x: p.x + movement[0] * step, y: p.y + movement[1] * step });
    };
  });
  const editTargets = () => $('sync').checked ? session.items : [current()].filter(Boolean);
  for (const key of Object.keys(defaults())) $(key).addEventListener('input', () => {
    if (!current() || session.busy) return;
    const value = key === 'deskew' ? $(key).checked : key === 'mode' ? $(key).value : Number($(key).value);
    editTargets().forEach(item => { item.settings[key] = value; }); readSettings(); schedulePreview();
  });
  $('sync').onchange = () => {
    if ($('sync').checked && current()) session.items.forEach(item => {
      item.settings = { ...current().settings }; item.pageOptions = { ...current().pageOptions };
    });
    say($('sync').checked ? 'Settings are linked across these pages. Crops and text angles remain independent.' : 'Settings now affect only the current page.');
    schedulePreview();
  };
  $('reset').onclick = () => { editTargets().forEach(item => item.settings = defaults()); readSettings(); schedulePreview(); };
  $('apply').onclick = () => { session.items.forEach(item => item.settings = { ...current().settings }); say('Finish applied to all scans. Each crop is preserved.'); schedulePreview(); };
  $('full').onclick = () => { current().corners = core.fullFrame(); current().autoCrop = false; cropChanged(); drawCorners(); schedulePreview(); say('Using the whole image.'); };
  $('rotate').onclick = () => { current().rotation = (current().rotation + 90) % 360; session.view = 'result'; showViews(); schedulePreview(); };
  $('detect').onclick = async () => {
    if (!session.source) return;
    const item = current(); setBusy(true); say('Looking for document edges…');
    try {
      const detection = await request('detect', pixels(session.source)); Object.assign(item, detection, { autoCrop: true }); cropChanged(); drawCorners();
      session.view = 'crop'; showViews(); say(detection.detected ? 'Edges detected. Check each corner.' : 'No clear boundary found. Adjust the corners manually.');
    } catch (error) { say(error.message, true); }
    finally { setBusy(false); schedulePreview(); }
  };
  $('remove').onclick = () => {
    const index = session.items.indexOf(current()); session.items.splice(index, 1); selectItem(session.items[Math.min(index, session.items.length - 1)]?.id || null);
  };
  function reorder(direction) {
    const index = session.items.indexOf(current()), target = index + direction;
    if (target < 0 || target >= session.items.length) return;
    [session.items[index], session.items[target]] = [session.items[target], session.items[index]]; renderList(); updateControls();
  }
  $('up').onclick = () => reorder(-1); $('down').onclick = () => reorder(1);
  const pageOptions = () => ({ paper: $('paper').value, width: $('width').value, height: $('height').value, orientation: $('orientation').value, margin: $('margin').value, dpi: Number($('dpi').value) });
  function updatePaperInfo() {
    if (!current() || !session.source) return;
    try {
      const dimensions = core.cropSize(current().corners, session.source.width, session.source.height, current().rotation);
      const match = core.matchPaper(dimensions[0] / dimensions[1]);
      $('paper-info').textContent = current().pageOptions.paper === 'auto'
        ? match.paper === 'original' ? 'No close standard match: Free size will follow this crop. You can choose a standard size.' : 'Estimated ' + ({ a4: 'A4 (A-series shapes default to A4)', letter: 'US Letter', legal: 'US Legal', tabloid: 'Tabloid' })[match.paper] + '. Based on crop proportions; override if needed.'
        : 'Your chosen paper size is used. Free size follows each page’s own crop.';
    } catch (_) { /* Crop controls already validate the geometry. */ }
  }
  for (const id of ['paper', 'width', 'height', 'orientation', 'margin', 'dpi']) $(id).addEventListener('input', () => {
    editTargets().forEach(item => { item.pageOptions = { ...pageOptions() }; });
    $('custom').hidden = $('paper').value !== 'custom'; updateControls();
    updatePaperInfo();
    if (session.result) drawPage(session.result); // Page layout does not need another image cleanup.
  });
  function schedulePreview() {
    ++session.revision; clearTimeout(previewTimer);
    if (!session.source || session.busy || !current() || (session.capture && !session.cropConfirmed)) return;
    previewTimer = setTimeout(renderPreview, 160);
  }
  async function renderPreview() {
    if (!session.source || !current() || session.busy || (session.capture && !session.cropConfirmed)) return;
    const revision = session.revision, item = current();
    try {
      const result = await request('process', pixels(session.source), { corners: item.corners, settings: item.settings, rotation: item.rotation, maxEdge: 1600, cleanBackground: item.autoCrop });
      if (revision !== session.revision || session.busy) return;
      const canvas = document.createElement('canvas'); canvas.width = result.width; canvas.height = result.height;
      const crop = core.cropSize(item.corners, session.source.width, session.source.height, item.rotation); canvas.scanAspect = crop[0] / crop[1];
      canvas.getContext('2d').putImageData(new ImageData(result.data, result.width, result.height), 0, 0);
      session.result = canvas; drawPage(canvas); if (!comparing) showViews();
      updateControls();
      if (session.capture && !layoutError) say('Crop applied. Review the cleaned page, adjust settings, or add it to the document.');
      if (session.view === 'result' && result.deskewAngle && !layoutError) $('help').textContent += ` Text straightened ${Math.abs(result.deskewAngle).toFixed(2)}° on this page.`;
      if (session.view === 'result' && result.columnShear && !layoutError) $('help').textContent += ' Text columns aligned.';
    } catch (error) { if (revision === session.revision) say(error.message, true); }
  }
  let layoutError = false;
  function drawPage(image) {
    try {
      const layout = core.pageLayout(current().pageOptions, image.width, image.height, image.scanAspect);
      const page = $('page'), scale = Math.min(1000 / layout.width, 1100 / layout.height);
      page.width = Math.round(layout.width * scale); page.height = Math.round(layout.height * scale);
      const ctx = page.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, page.width, page.height);
      ctx.drawImage(image, layout.x * scale, layout.y * scale, layout.imageWidth * scale, layout.imageHeight * scale);
      fitPhoto();
      if (layoutError) { layoutError = false; say('Page layout updated.'); }
    } catch (error) { layoutError = true; say(error.message, true); }
  }
  function endCompare() { if (!comparing) return; comparing = false; $('before').textContent = 'Show original'; showViews(); }
  $('before').onclick = () => {
    if (comparing) { endCompare(); return; }
    comparing = true; $('before').textContent = 'Back to edit'; $('photo').hidden = false; $('overlay').hidden = true;
    dialog.querySelectorAll('[data-corner]').forEach(button => button.hidden = true); $('page').hidden = true;
  };
  function blob(canvas, type, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Image encoding failed.')), type, quality));
  }
  async function buildPage(item, options, skipProcessing = false) {
    if (!window.PDFLib) throw new Error('PDF tools have not loaded. Check your connection and reload.');
    const source = await decode(item.file, 4096);
    const size = core.cropSize(item.corners, source.width, source.height, item.rotation);
    const cropAspect = size[0] / size[1], estimate = core.pageLayout(options, ...size, cropAspect);
    let canvas = source;
    if (!skipProcessing) {
      const result = await request('process', pixels(source), { corners: item.corners, settings: item.settings,
        rotation: item.rotation, maxEdge: Math.min(4096, Math.max(estimate.rasterWidth, estimate.rasterHeight)), cleanBackground: item.autoCrop });
      item.lastDeskewAngle = result.deskewAngle;
      source.width = source.height = 1;
      canvas = document.createElement('canvas'); canvas.width = result.width; canvas.height = result.height;
      canvas.getContext('2d').putImageData(new ImageData(result.data, result.width, result.height), 0, 0);
    }
    const width = canvas.width, height = canvas.height;
    const binary = !skipProcessing && item.settings.mode === 'bw';
    const data = await (await blob(canvas, binary ? 'image/png' : 'image/jpeg', item.settings.mode === 'document' ? .85 : .94)).arrayBuffer(); canvas.width = canvas.height = 1;
    const pdf = await PDFLib.PDFDocument.create(); pdf.setCreator('PDFolio');
    const embedded = binary ? await pdf.embedPng(data) : await pdf.embedJpg(data);
    const layout = core.pageLayout(options, width, height, cropAspect), page = pdf.addPage([layout.width, layout.height]);
    page.drawRectangle({ x: 0, y: 0, width: layout.width, height: layout.height, color: PDFLib.rgb(1, 1, 1) });
    page.drawImage(embedded, { x: layout.x, y: layout.y, width: layout.imageWidth, height: layout.imageHeight });
    return pdf.save();
  }
  async function saveChanges() {
    if (session.busy) return;
    if (session.capture && !session.cropConfirmed) { confirmCaptureCrop(); return; }
    setBusy(true); ++session.revision; clearTimeout(previewTimer);
    try {
      const edits = [];
      for (let i = 0; i < session.items.length; i++) {
        const item = session.items[i]; say('Saving photo page ' + (i + 1) + '/' + session.items.length + '…');
        const options = item.pageOptions;
        const bytes = await buildPage(item, options);
        const scan = { ...item, pageOptions: { ...options }, warning: undefined };
        edits.push({ id: item.id, bytes, scan });
      }
      if (session.capture) await window.pdfolioScannerBridge.addScans(edits);
      else await window.pdfolioScannerBridge.savePhotos(edits, session.originalIds);
      dialog.close();
    } catch (error) { say(error.message, true); }
    finally { setBusy(false); }
  }
  $('add').onclick = saveChanges;
  window.pdfolioScanner = { prepareImage, prepareRecipe, processRecipe, editPages };
  updateControls();
})();
