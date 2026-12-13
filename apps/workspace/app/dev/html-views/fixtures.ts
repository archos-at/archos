import { viewLibraryBase, viewLibraryUrl } from '@/lib/html-views/libraries'

export const ROOM_PROGRAMME_VIEW = `<!doctype html>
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

export const ESCAPE_ROUTE_VIEW = `<!doctype html>
<html lang="de">
<head>
<title>Fluchtwege 2. OG</title>
<style>
  .plan { display:block; width:100%; height:260px; }
  .plan .room { fill: var(--card); stroke: var(--border); stroke-width: 1.5; }
  .plan .stair { fill: var(--success-subtle); stroke: var(--success); stroke-width: 1.5; }
  .plan .long { fill: var(--warning-subtle); stroke: var(--warning); stroke-width: 1.5; }
  .plan .route { fill: none; stroke: var(--chart-1); stroke-width: 3; stroke-dasharray: 6 5; stroke-linecap: round; }
  .plan text { fill: var(--foreground); font: 500 12px var(--font-sans); }
  .plan .dim { fill: var(--muted-foreground); font-weight: 440; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<div class="stack">
  <div class="row">
    <div class="tabs" role="tablist" aria-label="Darstellung">
      <button role="tab" aria-selected="true" aria-controls="p-plan" id="t-plan">Grundriss</button>
      <button role="tab" aria-selected="false" aria-controls="p-table" id="t-table">Tabelle</button>
    </div>
    <span class="badge warning"><i data-lucide="triangle-alert"></i> 1 Weg zu lang</span>
  </div>
  <section id="p-plan" role="tabpanel" aria-labelledby="t-plan">
    <svg class="plan" viewBox="0 0 640 260" role="img" aria-label="Fluchtwege im 2. Obergeschoss">
      <rect class="room" x="10" y="10" width="200" height="110" rx="4"/>
      <rect class="room" x="10" y="130" width="200" height="120" rx="4"/>
      <rect class="long" x="430" y="10" width="200" height="110" rx="4"/>
      <rect class="room" x="430" y="130" width="200" height="120" rx="4"/>
      <rect class="stair" x="220" y="80" width="80" height="100" rx="4"/>
      <rect class="room" x="310" y="80" width="110" height="100" rx="4"/>
      <path class="route" d="M120 95 L260 165"/>
      <path class="route" d="M120 215 L260 165"/>
      <path class="route" d="M540 95 L365 165 L260 165"/>
      <path class="route" d="M540 215 L365 165"/>
      <text x="22" y="32">Büro 2.01</text><text class="dim" x="22" y="50">18 m</text>
      <text x="22" y="152">Büro 2.02</text><text class="dim" x="22" y="170">21 m</text>
      <text x="442" y="32">Büro 2.03</text><text class="dim" x="442" y="50">43 m</text>
      <text x="442" y="152">Büro 2.04</text><text class="dim" x="442" y="170">34 m</text>
      <text x="232" y="102">Treppe</text><text class="dim" x="232" y="120">TH 1</text>
      <text x="322" y="102">Flur</text>
    </svg>
  </section>
  <section id="p-table" role="tabpanel" aria-labelledby="t-table" hidden>
    <table class="table">
      <thead><tr><th>Raum</th><th>Weglänge</th><th>Grenze</th><th>Status</th></tr></thead>
      <tbody>
        <tr><td>Büro 2.01</td><td>18 m</td><td>40 m</td><td><span class="badge success">erfüllt</span></td></tr>
        <tr><td>Büro 2.02</td><td>21 m</td><td>40 m</td><td><span class="badge success">erfüllt</span></td></tr>
        <tr><td>Büro 2.03</td><td>43 m</td><td>40 m</td><td><span class="badge destructive">nicht erfüllt</span></td></tr>
        <tr><td>Büro 2.04</td><td>34 m</td><td>40 m</td><td><span class="badge success">erfüllt</span></td></tr>
      </tbody>
    </table>
  </section>
  <div class="row">
    <label>Grenze <select id="limit"><option value="35">35 m</option><option value="40" selected>40 m</option></select></label>
    <button class="primary" id="check" type="button">Neu prüfen</button>
    <small id="result">1 von 4 Räumen über der Grenze</small>
  </div>
</div>
<script src="${viewLibraryUrl('lucide', 'lucide.min.js')}"></script>
<script>
  lucide.createIcons();
  const tabs = [...document.querySelectorAll('[role=tab]')];
  for (const tab of tabs) tab.addEventListener('click', () => {
    for (const other of tabs) {
      other.setAttribute('aria-selected', String(other === tab));
      document.getElementById(other.getAttribute('aria-controls')).hidden = other !== tab;
    }
  });
  const lengths = [18, 21, 43, 34];
  document.getElementById('check').addEventListener('click', () => {
    const limit = Number(document.getElementById('limit').value);
    const over = lengths.filter((value) => value > limit).length;
    document.getElementById('result').textContent = over + ' von 4 Räumen über der Grenze';
  });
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

export const STOREY_AREAS_VIEW = `<!doctype html>
<html lang="de">
<head><meta charset="utf-8"><style>
  .bars{display:grid;grid-template-columns:56px 1fr 72px;gap:8px 12px;align-items:center}
  .bar{height:20px;border-radius:calc(var(--radius) / 2);background:var(--chart-1)}
  .bar.over{background:var(--destructive)}
  .limit{border-left:2px dashed var(--muted-foreground);height:20px}
  .value{text-align:right;font-variant-numeric:tabular-nums}
  small{display:block;margin-top:8px}
</style></head>
<body>
  <div class="bars" id="bars"></div>
  <small>Gestrichelt: zulässige Brandabschnittsfläche 1.200 m²</small>
  <script>
    const rows = [['KG', 980], ['EG', 1140], ['1. OG', 1260], ['2. OG', 1050]]
    const limit = 1200, scale = 1400
    const root = document.getElementById('bars')
    for (const [name, area] of rows) {
      const track = document.createElement('div')
      track.style.position = 'relative'
      track.innerHTML = '<div class="bar' + (area > limit ? ' over' : '') + '" style="width:' + (area / scale * 100) + '%"></div>'
        + '<div class="limit" style="position:absolute;top:0;left:' + (limit / scale * 100) + '%"></div>'
      root.append(Object.assign(document.createElement('span'), { textContent: name }), track,
        Object.assign(document.createElement('span'), { className: 'value', textContent: area.toLocaleString('de-AT') + ' m²' }))
    }
  </script>
</body>
</html>`

export const PLACED_VIEWS_ANSWER = `Das 1. OG überschreitet die zulässige Brandabschnittsfläche, die übrigen Geschosse bleiben darunter.

Die Flächen je Geschoss gegen die Grenze von 1.200 m²:

[[card:1]]

Nur das 1. OG liegt mit 1.260 m² darüber; dort braucht es eine zusätzliche Brandwand oder eine Kompensation.

Wie sich das Geschoss teilen lässt, zeigen die Fluchtwege des Regelgeschosses:

[[card:2]]

Eine Brandwand zwischen Stiege 1 und Stiege 2 teilt das Geschoss in zwei Abschnitte, ohne einen Fluchtweg zu verlängern.`

export const ASKING_VIEW = `<!doctype html>
<html lang="de">
<head><meta charset="utf-8"><style>
  .bars{display:grid;grid-template-columns:56px 1fr 80px;gap:8px 12px;align-items:center}
  .bars button{all:unset;cursor:pointer;display:contents}
  .bar{height:20px;border-radius:calc(var(--radius) / 2);background:var(--chart-1)}
  .bar.over{background:var(--destructive)}
  [aria-pressed=true] .name{font-weight:600}
  html[data-display-mode=fullscreen] .bar{height:36px}
  html[data-display-mode=fullscreen] #room{display:none}
  .value{text-align:right;font-variant-numeric:tabular-nums}
</style></head>
<body>
  <div class="stack">
    <span>Geschoss wählen, Grenze 1.200 m²</span>
    <div class="bars" id="bars"></div>
    <div class="row"><button class="primary" id="ask"></button><button id="room">Vollbild</button></div>
  </div>
  <script>
    const rows = [['KG', 980], ['EG', 1140], ['1. OG', 1260], ['2. OG', 1050]]
    const limit = 1200, scale = 1400
    const root = document.getElementById('bars'), ask = document.getElementById('ask')
    let picked = '1. OG'
    const question = () => 'Was bedeutet das für das ' + picked + '?'
    const draw = () => {
      root.replaceChildren()
      for (const [name, area] of rows) {
        const pick = document.createElement('button')
        pick.setAttribute('aria-pressed', String(name === picked))
        pick.innerHTML = '<span class="name">' + name + '</span><div class="bar' + (area > limit ? ' over' : '') + '" style="width:' + (area / scale * 100) + '%"></div><span class="value">' + area.toLocaleString('de-AT') + ' m²</span>'
        pick.addEventListener('click', () => { picked = name; draw() })
        root.append(pick)
      }
      ask.textContent = question()
    }
    ask.addEventListener('click', () => view.ask(question()))
    document.getElementById('room').addEventListener('click', () => view.fullscreen())
    draw()
  </script>
</body>
</html>`

export const DEV_HTML_VIEW_FIXTURES = {
  asks: { html: ASKING_VIEW, trust: 'agent', filename: 'geschoss-fragen.html' },
  areas: { html: STOREY_AREAS_VIEW, trust: 'agent', filename: 'brandabschnitte.html' },
  rooms: { html: ROOM_PROGRAMME_VIEW, trust: 'agent', filename: 'raumprogramm.html' },
  routes: { html: ESCAPE_ROUTE_VIEW, trust: 'agent', filename: 'fluchtwege-2-og.html' },
  mail: { html: INBOUND_MAIL_HTML, trust: 'foreign', filename: 'angebot.html' },
} as const
