// Prueba de la calibración automática con una "cámara" falsa que ve la proyección
// girada 7°, al 62 %, desplazada, en espejo, con luz ambiente y ruido.
// No usa la ventana de la mesa: prueba src/calibration.js directamente.

import { newPage, sleep, check, finish } from './cdp.mjs';

const page = await newPage('/aplicacion/index.html');
await sleep(1500);

const r = await page.evaluate(`(async () => {
  const calib = await import('./src/calibration.js');
  const { CONFIG } = await import('./src/config.js');
  CONFIG.calibration.settleMs = 30;
  const PW = 1280, PH = 800, CW = 1280, CH = 720;
  const proj = document.createElement('canvas'); proj.width = PW; proj.height = PH;
  const cam = document.createElement('canvas'); cam.width = CW; cam.height = CH;
  cam.videoWidth = CW; cam.videoHeight = CH;
  const ang = 7 * Math.PI / 180, k = 0.62;
  const a = -Math.cos(ang) * k, b = Math.sin(ang) * k, c = Math.sin(ang) * k, d = Math.cos(ang) * k, e = 1000, f = 120;
  const toCam = (x, y) => [a * x + c * y + e, b * x + d * y + f];
  const pc = proj.getContext('2d'), cc = cam.getContext('2d');
  const render = () => {
    cc.setTransform(1, 0, 0, 1, 0, 0);
    cc.fillStyle = 'rgb(60,55,50)'; cc.fillRect(0, 0, CW, CH);
    cc.globalCompositeOperation = 'lighter';
    cc.setTransform(a, b, c, d, e, f); cc.drawImage(proj, 0, 0);
    cc.setTransform(1, 0, 0, 1, 0, 0); cc.globalCompositeOperation = 'source-over';
    const img = cc.getImageData(0, 0, CW, CH);
    for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 16; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
    cc.putImageData(img, 0, 0);
  };
  const show = (i) => {
    pc.fillStyle = '#000'; pc.fillRect(0, 0, PW, PH);
    if (i !== null) {
      const [u, v] = CONFIG.calibration.markers[i];
      pc.fillStyle = '#fff'; pc.beginPath(); pc.arc(u * PW, v * PH, CONFIG.calibration.markerRadius * PW, 0, Math.PI * 2); pc.fill();
    }
    render();
  };
  const found = await calib.findMarkers(cam, show);
  const cal = calib.calibrationFromPoints(found, 'auto', [PW, PH]);
  let maxErrPx = 0;
  for (let i = 0; i < 200; i++) {
    const x = Math.random() * PW, y = Math.random() * PH;
    const [cx, cy] = toCam(x, y);
    const [u, v] = calib.applyHomography(cal.H, cx / CW, cy / CH);
    maxErrPx = Math.max(maxErrPx, Math.hypot(u * PW - x, v * PH - y));
  }
  let crossed = null;
  try { calib.calibrationFromPoints([found[0], found[2], found[1], found[3]], 'auto', [PW, PH]); } catch (err) { crossed = err.message; }
  let blank = null;
  try { await calib.findMarkers(cam, () => { pc.fillStyle = '#000'; pc.fillRect(0, 0, PW, PH); render(); }); } catch (err) { blank = err.message; }
  return { maxErrPx, crossed, blank };
})()`);

check('La calibración encuentra las 4 marcas con error menor a 3 px', r.maxErrPx < 3, `${r.maxErrPx.toFixed(2)} px`);
check('Rechaza marcas en orden cruzado', Boolean(r.crossed), r.crossed ?? 'no la rechazó');
check('Avisa cuando no ve la proyección', /No encuentro la marca 1/.test(r.blank ?? ''), r.blank ?? 'sin error');
finish();
