import { VIEW_FONTS } from './libraries'

export const HTML_VIEW_KIT_VERSION = 4

export const HTML_VIEW_KIT_CLASSES = ['stack', 'row', 'grid', 'panel', 'table', 'badge', 'tabs', 'primary', 'chart'] as const

export const HTML_VIEW_BADGE_TONES = ['success', 'warning', 'destructive', 'info'] as const

export const BADGE_TEXT_TONE_SHARE = 80

export const HTML_VIEW_TEXT_WEIGHT = 440

export const HTML_VIEW_FONT_CSS = VIEW_FONTS.map(
  ({ family, weight, url }) =>
    `@font-face{font-family:"${family}";src:url(${url}) format("woff2");font-weight:${weight};font-style:normal;font-display:swap}`
).join('')

const FIELD = 'input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file]),select,textarea'

export const HTML_VIEW_BASE_CSS = [
  `html{box-sizing:border-box;padding:8px;background:transparent;color:var(--foreground);font-family:var(--font-sans);font-size:14px;font-weight:${HTML_VIEW_TEXT_WEIGHT};line-height:1.5;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-text-size-adjust:100%;scrollbar-width:thin}`,
  '*,*::before,*::after{box-sizing:inherit}',
  'body{margin:0}',
  "code,kbd,pre,samp{font-family:var(--font-mono);font-feature-settings:'ss09'}",
  ':where(code,kbd,samp){font-size:.9em}',
  ':where(b,strong,th){font-weight:500}',
  ':where(small){color:var(--muted-foreground);font-size:12px}',
  ':where(a){color:inherit;text-decoration-color:color-mix(in srgb,currentColor 40%,transparent);text-underline-offset:3px}',
  ':where(a):hover{text-decoration-color:currentColor}',
  ':where(h1,h2,h3,h4){margin:0 0 .5em;line-height:1.3;font-weight:500;text-wrap:balance}',
  ':where(h1){font-size:20px}:where(h2){font-size:18px}:where(h3){font-size:16px}:where(h4){font-size:14px}',
  ':where(p){margin:0 0 .75em}',
  ':where(hr){margin:16px 0;border:0;border-top:1px solid var(--border)}',
  ':where(button,input,select,textarea){font:inherit;color:inherit}',
  `:where(${FIELD}){box-sizing:border-box;min-height:36px;padding:6px 12px;border:1px solid var(--input);border-radius:calc(var(--radius) / 2);background:var(--card);font-size:14px;font-variant-numeric:tabular-nums}`,
  `:where(${FIELD}):hover{border-color:color-mix(in srgb,var(--foreground) 30%,transparent)}`,
  ':where(input,textarea)::placeholder{color:var(--muted-foreground);opacity:1}',
  ':where(label){font-size:14px;font-weight:500}',
  ':where(button){min-height:36px;padding:6px 16px;border:1px solid var(--input);border-radius:calc(var(--radius) / 2);background:var(--card);font-size:14px;font-weight:500;cursor:pointer;transition:background-color .12s ease-out,scale .12s ease-out}',
  ':where(button):hover{background:color-mix(in srgb,var(--card) 94.5%,var(--foreground))}',
  ':where(button):active{scale:.98}',
  ':where(button,input,select,textarea):disabled{opacity:.5;cursor:not-allowed}',
  ':where(input[type=checkbox],input[type=radio],input[type=range]){accent-color:var(--accent)}',
  ':where(svg.lucide){width:1.15em;height:1.15em;vertical-align:-0.2em;flex:none;stroke-width:2}',
  ':where(:focus-visible){outline:2px solid var(--ring)}',
  ':focus-visible{outline-width:2px!important;outline-offset:-2px!important}',
  `:where(${FIELD}):focus-visible{border-color:var(--ring);outline:none}`,
  '@media (prefers-reduced-motion:reduce){:where(button){transition:none}:where(button):active{scale:none}}',
  `@media (pointer:coarse){:where(${FIELD}){font-size:16px}:where(button,input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file]),select){min-height:44px}:where(button){min-width:44px}}`,
].join('')

export const HTML_VIEW_KIT_CSS = [
  ':where(.stack){display:flex;flex-direction:column;gap:12px}',
  ':where(.row){display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
  ':where(.grid){display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px}',
  ':where(.panel){padding:12px 14px;border-radius:var(--radius);background:color-mix(in srgb,var(--muted) 40%,transparent);color:var(--card-foreground)}',
  ':where(.table){width:100%;border-collapse:separate;border-spacing:0;border:1px solid var(--border);border-radius:calc(var(--radius) / 2);overflow:hidden;font-size:14px;font-variant-numeric:tabular-nums}',
  ':where(.table th,.table td){padding:8px 12px;border-top:1px solid var(--border);text-align:left;vertical-align:top}',
  ':where(.table>:first-child>tr:first-child>*){border-top:0}',
  ':where(.table thead th){background:color-mix(in srgb,var(--foreground) 8%,transparent);color:var(--foreground);font-weight:500;vertical-align:bottom}',
  ':where(.table thead+tbody>tr:first-child>*){border-top:1px solid color-mix(in srgb,var(--foreground) 35%,transparent)}',
  ':where(.table tbody tr:nth-child(even)){background:color-mix(in srgb,var(--muted) 30%,transparent)}',
  ':where(.badge){display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:2px 10px;border-radius:999px;background:var(--muted);color:var(--muted-foreground);font-size:12px;line-height:20px;font-weight:500;white-space:nowrap;vertical-align:middle}',
  ...HTML_VIEW_BADGE_TONES.map(
    (tone) =>
      `:where(.badge.${tone}){background:var(--${tone}-subtle);color:color-mix(in srgb,var(--${tone}) ${BADGE_TEXT_TONE_SHARE}%,var(--foreground))}`
  ),
  ':where(.tabs){display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px;max-width:100%;padding:3px;border-radius:var(--radius);background:var(--muted)}',
  ':where(.tabs>button){min-height:30px;padding:4px 14px;border:0;border-radius:calc(var(--radius) - 3px);background:transparent;color:color-mix(in srgb,var(--foreground) 70%,transparent);white-space:nowrap}',
  ':where(.tabs>button):hover{background:color-mix(in srgb,var(--foreground) 6%,transparent);color:var(--foreground)}',
  ':where(.tabs>button:is([aria-selected=true],[aria-pressed=true])){background:var(--card);color:var(--foreground);box-shadow:0 1px 2px rgb(0 0 0 / .08),0 0 0 1px var(--border)}',
  ':where(button.primary){border-color:transparent;background:var(--primary);color:var(--primary-foreground)}',
  ':where(button.primary):hover{background:color-mix(in srgb,var(--primary) 88%,var(--background))}',
  '@media (pointer:coarse){:where(.tabs>button){min-height:40px}}',
  ':where(.chart){display:block;width:100%;height:240px}',
].join('')
