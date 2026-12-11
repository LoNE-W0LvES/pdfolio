const { fork } = require('node:child_process');
const path = require('node:path');
module.exports = async () => {
  // Fork directly so cleanup works on Windows without spawning taskkill through a shell.
  const server = fork(path.join(__dirname, 'server.cjs'), [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  server.stderr.on('data', chunk => process.stderr.write(chunk));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { server.kill(); reject(new Error('Test server did not start.')); }, 10000);
    server.once('message', () => { clearTimeout(timer); resolve(); });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error(`Test server exited (${code}).`)); });
  });
  return () => new Promise(resolve => { server.once('exit', resolve); server.kill(); });
};
