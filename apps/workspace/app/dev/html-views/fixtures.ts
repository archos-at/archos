import { viewLibraryBase, viewLibraryUrl } from '@/lib/html-views/libraries'

export const ROOM_SCHEDULE_VIEW = `<!doctype html>
<html lang="de">
<head>
<title>Raumprogramm Top 4</title>
<style>
  output { font-weight: 500; font-variant-numeric: tabular-nums; }
  .figure { font-size: 24px; font-weight: 500; line-height: 1.2; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<div class="stack">
  <div class="grid">
    <div class="panel"><div style="color:var(--muted-foreground);font-size:12px"><i data-lucide="ruler"></i> Nutzfläche</div><div class="figure">84,6 m²</div></div>
    <div class="panel"><div style="color:var(--muted-foreground);font-size:12px">Räume</div><div class="figure">5</div></div>
    <div class="panel"><div style="color:var(--muted-foreground);font-size:12px"><i data-lucide="sun"></i> Belichtung</div><span class="badge success">erfüllt</span> <span class="badge warning">Bad prüfen</span></div>
  </div>
  <div class="panel">
    <div style="height:240px"><canvas id="rooms" role="img" aria-label="Fläche je Raum"></canvas></div>
  </div>
  <table class="table">
    <thead><tr><th>Raum</th><th>Fläche</th><th>Fenster</th><th>Anteil</th></tr></thead>
    <tbody>
      <tr><td>Wohnen</td><td>32,4 m²</td><td>4,2 m²</td><td>13,0 %</td></tr>
      <tr><td>Zimmer 1</td><td>18,0 m²</td><td>2,1 m²</td><td>11,7 %</td></tr>
      <tr><td>Bad</td><td>6,2 m²</td><td>0,5 m²</td><td>8,1 %</td></tr>
    </tbody>
  </table>
  <form class="panel" id="calc">
    <label>Raumfläche (m²) <input id="area" type="number" value="18" min="1" step="0.1"></label>
    <p>Nötige Lichteintrittsfläche (12 %): <output id="need">2,16</output> m² · <a href="https://www.oib.or.at/">OIB-Richtlinie 3</a></p>
  </form>
</div>
<script src="${viewLibraryUrl('chart.js', 'chart.umd.min.js')}"></script>
<script src="${viewLibraryUrl('lucide', 'lucide.min.js')}"></script>
<script>
  lucide.createIcons();
  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  new Chart(document.getElementById('rooms'), {
    type: 'bar',
    data: {
      labels: ['Wohnen', 'Zimmer 1', 'Zimmer 2', 'Küche', 'Bad'],
      datasets: [{ label: 'm²', data: [32.4, 18.0, 15.1, 12.0, 6.2], backgroundColor: [token('--chart-1'), token('--chart-2')] }],
    },
    options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } } },
  });
  const area = document.getElementById('area'), need = document.getElementById('need');
  area.addEventListener('input', () => { need.textContent = (Number(area.value) * 0.12).toFixed(2).replace('.', ','); });
</script>
</body>
</html>`

export const INBOUND_MAIL_HTML = `<html>
<head>
<meta http-equiv="refresh" content="0;url=https://example.invalid/phish">
<base href="https://example.invalid/">
<style>body { font-family: Georgia, serif; } .cta { background:#1a5fb4; color:#fff; padding:8px 14px; text-decoration:none; }</style>
</head>
<body onload="document.title='script ran'">
  <h2>Angebot Fenstertausch</h2>
  <p id="probe">Sehr geehrte Frau Berger, anbei unser Angebot für den Fenstertausch im 2. OG.</p>
  <p><img src="https://example.invalid/tracker.gif" alt="" width="1" height="1"><a class="cta" href="https://example.com/angebot">Angebot ansehen</a></p>
  <table border="1" cellpadding="6"><tr><th>Position</th><th>Preis</th></tr><tr><td>Fenster 120 × 140</td><td>€ 1.240,–</td></tr></table>
  <script>document.getElementById('probe').textContent = 'A SCRIPT OF THE MAIL RAN';</script>
</body>
</html>`

export const CHAT_ANSWER = `Die Kennzahlen und die Varianten als Antwortblöcke:

:::metrics
- Nutzfläche: 84,6 m²
- Räume: 5
- Lichteintritt Bad: 8,1 % (mind. 12 %)
:::

| Variante | Bauweise | Bauzeit | Budget |
| --- | --- | --- | --- |
| A | Massivbau | 14 Monate | im Budget |
| B | Holzbau | 11 Monate | + 4 % |

So sieht die Gegenüberstellung als kleine Ansicht aus:

\`\`\`html
<div class="grid">
  <div class="panel"><strong>Variante A</strong><p>Massivbau, 14 Monate</p><span class="badge success">im Budget</span></div>
  <div class="panel"><strong>Variante B</strong><p>Holzbau, 11 Monate</p><span class="badge warning">+ 4 %</span></div>
</div>
<table class="table" style="margin-top:12px">
  <thead><tr><th>Variante</th><th>Bauweise</th><th>Bauzeit</th><th>Budget</th></tr></thead>
  <tbody>
    <tr><td>A</td><td>Massivbau</td><td>14 Monate</td><td><span class="badge success">im Budget</span></td></tr>
    <tr><td>B</td><td>Holzbau</td><td>11 Monate</td><td><span class="badge warning">+ 4 %</span></td></tr>
  </tbody>
</table>
\`\`\`

Und der Baukörper zum Drehen:

\`\`\`html
<script type="importmap">{"imports":{"three":"${viewLibraryUrl('three', 'three.module.js')}","three/addons/":"${viewLibraryBase('three')}addons/"}}</script>
<canvas id="model" style="width:100%;height:220px;display:block"></canvas>
<script type="module">
  import * as THREE from 'three';
  import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
  const canvas = document.getElementById('model');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, canvas.clientWidth / canvas.clientHeight, 0.1, 100);
  camera.position.set(14, 10, 16);
  scene.add(new THREE.AmbientLight(0xffffff, 1.5), new THREE.DirectionalLight(0xffffff, 2));
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(12, 9, 8), new THREE.MeshStandardMaterial({ color: 0x9aa7b8 })));
  const controls = new OrbitControls(camera, canvas);
  renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
  canvas.dataset.revision = THREE.REVISION;
</script>
\`\`\`
`

export const DEV_HTML_VIEW_FIXTURES = {
  rooms: { html: ROOM_SCHEDULE_VIEW, trust: 'agent', filename: 'raumprogramm.html' },
  mail: { html: INBOUND_MAIL_HTML, trust: 'foreign', filename: 'angebot.html' },
} as const
