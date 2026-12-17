// Starts `vite preview` on a free port for the browser scripts and resolves with { url, stop }.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

const freePort = () => new Promise((res, rej) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  s.on('error', rej);
});

export async function serveDist() {
  const port = await freePort();
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--bypass-lock', ...(process.env.DIST_DIR ? ['--outDir', process.env.DIST_DIR] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
  const url = `http://127.0.0.1:${port}/`;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('vite preview did not start in 90 s')), 90000);
    child.stdout.on('data', (d) => { if (String(d).includes('127.0.0.1')) { clearTimeout(timer); resolve(); } });
    child.on('exit', (code) => reject(new Error(`vite preview exited with ${code}`)));
  });
  return { url, stop: () => child.kill('SIGTERM') };
}
