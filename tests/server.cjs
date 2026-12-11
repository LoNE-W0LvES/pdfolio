// Development/test server. Production still uses ordinary static hosting.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const preview = process.argv.includes('--preview');
const mappings = {
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs': '/node_modules/pdfjs-dist/build/pdf.min.mjs',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs': '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js': '/node_modules/pdf-lib/dist/pdf-lib.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js': '/node_modules/jszip/dist/jszip.min.js',
  'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.12.0-release.1/dist/opencv.js': '/node_modules/@techstark/opencv-js/dist/opencv.js'
};
http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const target = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!target.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(target, (error, buffer) => {
    if (error) { res.writeHead(404).end('Not found'); return; }
    const ext = path.extname(target);
    // Keep CI deterministic: load the same pinned libraries locally in tests.
    if (!preview && ['.html', '.js'].includes(ext) && !target.includes('node_modules')) {
      let source = buffer.toString();
      for (const [url, local] of Object.entries(mappings)) source = source.split(url).join(local);
      buffer = Buffer.from(source);
    }
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png' })[ext] || 'application/octet-stream');
    res.end(buffer);
  });
}).listen(preview ? 8000 : 8021, '127.0.0.1', () => {
  console.log(`PDFolio: http://127.0.0.1:${preview ? 8000 : 8021}`);
  if (process.send) process.send('ready');
});
