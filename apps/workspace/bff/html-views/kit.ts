export const HTML_VIEW_KIT_VERSION = 1

export const HTML_VIEW_KIT_CLASSES = ['stack', 'grid', 'panel', 'table', 'badge', 'chart'] as const

export const HTML_VIEW_BADGE_TONES = ['success', 'warning', 'destructive', 'info'] as const

export const BADGE_TINT_SHARE = 14
export const BADGE_TEXT_TONE_SHARE = 80

export const HTML_VIEW_BASE_CSS = [
  'html{box-sizing:border-box;padding:8px;background:transparent;color:var(--foreground);font-family:var(--font-sans);font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;scrollbar-width:thin}',
  '*,*::before,*::after{box-sizing:inherit}',
  'body{margin:0}',
  'code,kbd,pre,samp{font-family:var(--font-mono)}',
  ':where(a){color:inherit;text-underline-offset:2px}',
  ':where(h1,h2,h3,h4){margin:0 0 .5em;line-height:1.25;font-weight:600}',
  ':where(h1){font-size:1.25rem}:where(h2){font-size:1.0625rem}:where(h3,h4){font-size:.9375rem}',
  ':where(p){margin:0 0 .75em}',
  ':where(button,input,select,textarea){font:inherit;color:inherit}',
  ':where(input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file]),select,textarea){box-sizing:border-box;min-height:32px;padding:4px 10px;border:1px solid var(--input);border-radius:calc(var(--radius) - 2px);background:var(--background);font-variant-numeric:tabular-nums}',
  ':where(input,select,textarea):focus-visible{border-color:var(--ring)}',
  ':where(button){min-height:32px;padding:4px 12px;border:1px solid var(--border);border-radius:calc(var(--radius) - 2px);background:var(--card);cursor:pointer}',
  ':where(button):hover{background:var(--muted)}',
  ':where(input[type=checkbox],input[type=radio],input[type=range]){accent-color:var(--accent)}',
  ':where(svg.lucide){width:1.15em;height:1.15em;vertical-align:-0.2em;flex:none;stroke-width:2}',
  ':where(:focus-visible){outline:2px solid var(--ring)}',
  ':focus-visible{outline-width:2px!important;outline-offset:-2px!important}',
  '@media (pointer:coarse){:where(input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file]),select,textarea){font-size:16px}:where(button,input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file]),select){min-height:44px}:where(button){min-width:44px}}',
].join('')

export const HTML_VIEW_KIT_CSS = [
  ':where(.stack){display:flex;flex-direction:column;gap:12px}',
  ':where(.grid){display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}',
  ':where(.panel){padding:16px;border:1px solid var(--border);border-radius:var(--radius);background:var(--card);color:var(--card-foreground)}',
  ':where(.table){width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}',
  ':where(.table th,.table td){padding:6px 10px;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}',
  ':where(.table th){color:var(--muted-foreground);font-size:12px;font-weight:500}',
  ':where(.table tr:last-child td){border-bottom:0}',
  ':where(.badge){display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border-radius:999px;background:var(--muted);color:var(--foreground);font-size:12px;font-weight:500;white-space:nowrap}',
  ...HTML_VIEW_BADGE_TONES.map(
    (tone) =>
      `:where(.badge.${tone}){background:color-mix(in srgb,var(--${tone}) ${BADGE_TINT_SHARE}%,transparent);color:color-mix(in srgb,var(--${tone}) ${BADGE_TEXT_TONE_SHARE}%,var(--foreground))}`
  ),
  ':where(.chart){display:block;width:100%;height:240px}',
].join('')
