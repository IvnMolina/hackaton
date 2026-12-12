// Ayuda para las pruebas: controla Edge o Chrome sin interfaz con el protocolo de
// depuración (CDP). Lo usan los demás archivos de esta carpeta; no se corre solo.
// Requiere Node 22 o más nuevo (trae fetch y WebSocket).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const PORT = Number(process.env.CDP_PORT ?? 9333);
export const BASE = (process.env.STARK_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let failures = 0;

// Imprime una comprobación y la cuenta si falla.
export function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${name}${detail ? `  (${detail})` : ''}`);
}

export function finish() {
  console.log(failures ? `\n${failures} comprobación(es) fallaron` : '\nTodo bien');
  process.exit(failures ? 1 : 0);
}

// Abre una pestaña nueva. `inject` es código que corre antes que la página.
export async function newPage(path, { width = 1280, height = 800, inject } = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));

  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`.slice(0, 240));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      logs.push(`EXCEPCIÓN: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  if (inject) await send('Page.addScriptToEvaluateOnNewDocument', { source: inject });
  await send('Page.navigate', { url: BASE + path });

  return {
    logs,
    async evaluate(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
      }
      return r.result?.result?.value;
    },
    async shot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    },
    // Trae la pestaña al frente: en segundo plano el navegador pausa la animación.
    front: () => send('Page.bringToFront'),
  };
}

// Errores de consola que importan (sin los avisos normales de MediaPipe).
export const realErrors = (logs) => logs.filter((l) => /^(error|EXCEPCIÓN)/.test(l));
