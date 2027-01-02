# Drawing a view

A view is a small page in a sandboxed frame inside the answer. It has no network, no storage and no way into the app, and it takes the app's theme in light and dark mode.

## When a view earns its place

A view carries what words cannot: the shape of data, a structure, a sequence, a layout in space, a quantity the reader varies. Pick the form by what the reader must do with it:

- look up exact values: a table, which is the answer's own Markdown table or block, not a view;
- see a pattern, a trend, a share or an outlier: a chart;
- understand how something works or fits together: a drawing;
- try what changes if a value changes: a control that recomputes.

A view never decorates, never redraws a table or block the answer already has, and shows only figures this conversation established; it invents, rounds or extrapolates nothing. It adds to the written answer and its sources and replaces neither.

A view never states whether a requirement is met: no `erfüllt`, `nicht erfüllt`, `zulässig`, no green or red against a limit. Nothing checks a page's arithmetic, so a verdict comes from a `formula` or `calculation` card, which works it out, or from a table row with its Fundstelle. A view may draw the limit as a labelled line or print it beside the value.

Pairs, each with its reason:

1. "Was ist ein Fluchtniveau?" No view. A definition is words: one sentence and its source.
2. "Wie hoch darf eine Stufe sein?" No view. One value goes in the verdict line, and a chart of one number adds nothing.
3. Brandabschnittsflächen of six storeys against their limit. A `:::metrics` table, not a bar chart: the reader looks up each value against its limit, and the status words carry the result.
4. Costs of eight variants over three cost groups. A stacked bar chart: the pattern across the variants is the point; exact numbers sit in the tooltip.
5. Daylight factor of a room as its window area changes. A control: a range input for the window area recomputes the factor with the formula the conversation established and prints the limit beside it; whether the room passes stays with the answer.
6. An escape route over three storeys, explained step by step. A drawing per storey placed at its step, each with its takeaway after it, rather than three views back to back.

## Placement

The tool result names the view's marker, `[[card:N]]`. Write it on a line of its own where the reader needs the view: a sentence before it says what it shows, the sentence after it gives the one takeaway. Several views are fine when each carries a different step; never two back to back. A view you do not place lands after the answer. The marker is the only mention: never describe what the view already shows, and never speak of HTML, code, libraries or file names.

## The page

- `html` is one self-contained page: styles and scripts inline, nothing from another host, images `data:` or `blob:`, at most 256 KB.
- Colours come only from the theme variables on `:root`, in CSS, in SVG `fill` and `stroke` and in script: `var(--chart-1)`, and on a canvas `getComputedStyle(document.documentElement).getPropertyValue('--chart-1').trim()`. A literal colour (`#b53c2e`, `rgb(…)`, `hsl(…)`, `red`) is refused, because it breaks in dark mode. A tint is `color-mix(in srgb, var(--destructive) 20%, transparent)`.
- Theme variables: --background --foreground --card --popover --secondary --muted --primary --accent --destructive --warning --success --info, each with a -foreground for text on it (--muted-foreground is secondary text); --success-subtle --warning-subtle --info-subtle --destructive-subtle tint a status area; --border --input --ring; --chart-1 to --chart-6 for series, in that order; --radius --font-sans --font-mono.
- The base sheet sets text and font and styles button, input, select, textarea, checkbox and range. Classes: .stack column, .row wrapping row of controls, .grid tiles, .panel muted tile, .table bordered table, .badge status chip (.success .warning .destructive .info), .tabs segmented switch of `<button role=tab aria-selected>` (you set aria-selected), button.primary the one main action, .chart 240px chart box.
- Layout: leave html, body and the outer element without background, outer card, border, banner title or side padding; the answer frames the view. A box with its own background gets 16px padding and var(--radius) corners. Text 14px or more, headings at most 18px.
- Height: the content sets it. Charts and canvases get fixed pixel heights; never vh, dvh or `height: 100%` on html or body, which the tool refuses.
- Labels: units on every axis and value, numbers in the answer's language and convention, a legend only for two or more series.

## Libraries

Only these load, from our host:

- Chart.js: `<script src="/view-libs/chart.js@4.6.3/chart.umd.min.js"></script>`. Set `maintainAspectRatio: false` inside a `.chart` box, and take every colour from the theme as above.
- d3: `<script src="/view-libs/d3@7.9.2/d3.min.js"></script>`, for a drawing or a chart Chart.js cannot draw.
- three.js: `<script type="importmap">{"imports":{"three":"/view-libs/three@0.187.0/three.module.js","three/addons/":"/view-libs/three@0.187.0/addons/"}}</script>`, then a module script; only `controls/OrbitControls.js` among the addons. Give the canvas a fixed pixel height.
- Icons: no emoji. `<script src="/view-libs/lucide@1.92.0/lucide.min.js"></script>`, `<i data-lucide="flame"></i>` with Lucide names, then `lucide.createIcons()`.

## A good interactive view

```html
<div class="stack">
  <div class="row">
    <label for="window">Fensterfläche</label>
    <input id="window" type="range" min="1" max="12" step="0.5" value="4">
    <output id="area"></output>
  </div>
  <div class="row"><span id="factor"></span><span>Grenzwert 12 %</span></div>
</div>
<script>
  const floor = 24
  const input = document.getElementById('window')
  const show = () => {
    const share = Number(input.value) / floor
    document.getElementById('area').textContent = `${input.value.replace('.', ',')} m²`
    document.getElementById('factor').textContent = `Belichtungsfläche ${(share * 100).toFixed(1).replace('.', ',')} % der Bodenfläche`
  }
  input.addEventListener('input', show)
  show()
</script>
```

It holds only figures the conversation established (floor area and limit), recomputes on every change, states units, and prints the limit beside the result without judging it.

## A next question, more room

- When the natural next step is a question about what the person picks in the view, offer it as a button that calls `view.ask(text)`: the text lands in the chat box and the person sends it. Never name a variable of your own `view`.
- When the view genuinely needs room (a 3D model, a wide table), give it a button that calls `view.fullscreen()`, below the content (the top right corner holds the frame's own buttons); `view.displayMode` and `html[data-display-mode]` say which it is.

```html
<button onclick="view.ask('Was bedeutet das für das 1. OG?')">Was bedeutet das für das 1. OG?</button>
<button onclick="view.fullscreen()"><i data-lucide="maximize-2"></i> Vollbild</button>
```
