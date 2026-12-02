export const ROOM_SCHEDULE_VIEW = `<!doctype html>
<html lang="de">
<head>
<title>Raumprogramm Top 4</title>
<style>
  .bar { fill: var(--chart-1); }
  .bar.alt { fill: var(--chart-2); }
  text { fill: var(--muted-foreground); font: 11px var(--font-sans); }
  output { font-weight: 600; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<div class="stack">
  <div class="grid">
    <div class="panel"><div style="color:var(--muted-foreground);font-size:12px">Nutzfläche</div><div style="font-size:1.5rem;font-weight:600">84,6 m²</div></div>
    <div class="panel"><div style="color:var(--muted-foreground);font-size:12px">Räume</div><div style="font-size:1.5rem;font-weight:600">5</div></div>
    <div class="panel"><div style="color:var(--muted-foreground);font-size:12px">Belichtung</div><span class="badge success">erfüllt</span> <span class="badge warning">Bad prüfen</span></div>
  </div>
  <div class="panel">
    <svg class="chart" viewBox="0 0 400 240" role="img" aria-label="Fläche je Raum">
      <rect class="bar" x="20" y="60" width="50" height="150"></rect><text x="45" y="228" text-anchor="middle">Wohnen</text>
      <rect class="bar alt" x="95" y="120" width="50" height="90"></rect><text x="120" y="228" text-anchor="middle">Zimmer 1</text>
      <rect class="bar" x="170" y="135" width="50" height="75"></rect><text x="195" y="228" text-anchor="middle">Zimmer 2</text>
      <rect class="bar alt" x="245" y="150" width="50" height="60"></rect><text x="270" y="228" text-anchor="middle">Küche</text>
      <rect class="bar" x="320" y="180" width="50" height="30"></rect><text x="345" y="228" text-anchor="middle">Bad</text>
    </svg>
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
<script>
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

export const CHAT_ANSWER = `So sieht die Gegenüberstellung als kleine Ansicht aus:

\`\`\`html
<div class="grid">
  <div class="panel"><strong>Variante A</strong><p>Massivbau, 14 Monate</p><span class="badge success">im Budget</span></div>
  <div class="panel"><strong>Variante B</strong><p>Holzbau, 11 Monate</p><span class="badge warning">+ 4 %</span></div>
</div>
\`\`\`
`

export const DEV_HTML_VIEW_FIXTURES = {
  rooms: { html: ROOM_SCHEDULE_VIEW, trust: 'agent', filename: 'raumprogramm.html' },
  mail: { html: INBOUND_MAIL_HTML, trust: 'foreign', filename: 'angebot.html' },
} as const
