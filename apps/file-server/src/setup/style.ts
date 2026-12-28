/** The workspace's own colours, type and spacing (packages/brand, apps/workspace/ui/styles), written out: this page has nothing to load them from. */
export const COLOURS = {
  light: {
    paper: '#fafaf9',
    sheet: '#ffffff',
    desk: '#f2f1f0',
    line: '#e7e5e3',
    field: '#8a8784',
    ink: '#0f0e0d',
    'ink-hover': '#2e2c29',
    muted: '#5e5b57',
    done: '#0f7a3d',
    fault: '#b13b2a',
    'fault-tint': '#f9e7e3',
    ring: '0 0 0 2px #fafaf9, 0 0 0 4px #0f0e0d',
  },
  dark: {
    paper: '#0f0e0d',
    sheet: '#1a1918',
    desk: '#222120',
    line: '#2c2a27',
    field: '#75726e',
    ink: '#f5f4f2',
    'ink-hover': '#dad8d5',
    muted: '#a6a39e',
    done: '#5cc98a',
    fault: '#ff9a8c',
    'fault-tint': '#3a1511',
    ring: '0 0 0 2px #0f0e0d, 0 0 0 4px #f5f4f2',
  },
} as const

const properties = (colours: Record<string, string>): string => Object.entries(colours).map(([name, value]) => `--${name}:${value}`).join(';')

export const STYLE = `
@font-face{font-family:"General Sans";src:url(/font.woff2) format("woff2");font-weight:200 700;font-display:block}
:root{color-scheme:light;--settle:cubic-bezier(.16,1,.3,1);${properties(COLOURS.light)}}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;${properties(COLOURS.dark)}}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font:440 16px/24px "General Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.005em;-webkit-font-smoothing:antialiased}
h1,h2,p,ul,ol,form,fieldset,legend{margin:0;padding:0;border:0}
ul,ol{list-style:none}
[hidden]{display:none!important}
.page{display:flex;flex-direction:column;max-width:624px;min-height:100vh;margin:0 auto;padding:32px 32px 0}
.brand{display:flex;align-items:center;gap:9px;font-size:15px;line-height:22px;font-weight:600;letter-spacing:-.005em}
.brand svg{width:20px;height:20px;fill:currentColor}
main,main>form{flex:1;display:flex;flex-direction:column}
main{margin-top:48px}
h1{font-size:28px;line-height:34px;font-weight:500;letter-spacing:-.015em;text-wrap:balance;overflow-wrap:break-word}
h2{font-size:14px;line-height:20px;font-weight:500}
h2{margin:32px 0 8px}
.lead{margin-top:10px;color:var(--muted);text-wrap:pretty}
.stack{margin-top:28px}
.gap{margin-top:20px}
.small{font-size:14px;line-height:20px}
.muted{color:var(--muted)}
.list{border:1px solid var(--line);border-radius:10px;background:var(--sheet);overflow:hidden}
.list>li+li{border-top:1px solid var(--line)}
.name{font-weight:500;overflow-wrap:anywhere}
.note{color:var(--muted);font-size:14px;line-height:20px;overflow-wrap:anywhere}
.box{appearance:none;flex:none;display:grid;place-items:center;width:20px;height:20px;margin:0;border:1px solid var(--field);border-radius:5px;background:var(--sheet);cursor:pointer;transition:background-color 120ms,border-color 120ms}
.box::before{content:"";width:12px;height:12px;background:var(--paper);clip-path:polygon(9% 50%,22% 37%,40% 55%,78% 15%,92% 28%,41% 82%);transform:scale(.6);opacity:0;transition:transform 180ms var(--settle),opacity 120ms}
.box:checked{border-color:var(--ink);background:var(--ink)}
.box:checked::before{transform:none;opacity:1}
label:hover .box:not(:checked){border-color:var(--ink)}
.small .box{width:16px;height:16px;border-radius:4px;margin-top:2px}
.small .box::before{width:10px;height:10px}
.folder label{display:flex;cursor:pointer}
.folder .main{gap:14px;padding:14px 16px 14px}
.folder .main .box{margin-top:2px}
.folder .what{flex:1;min-width:0}
.folder .head{display:flex;align-items:baseline;justify-content:space-between;gap:2px 16px}
.folder .where{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.folder .head .name{flex:none;max-width:65%}
.saves{display:grid;grid-template-rows:0fr;visibility:hidden;transition:grid-template-rows 180ms var(--settle),visibility 180ms}
.saves>label{min-height:0;overflow:hidden;gap:10px;padding:0 16px 0 50px;color:var(--muted)}
.saves>label::after{content:"";height:36px;margin-left:-10px}
.folder:has(.main .box:checked) .saves{grid-template-rows:1fr;visibility:visible}
.saves label:hover,.saves:has(:checked)>label{color:var(--ink)}
.below{margin-top:12px;scroll-margin-bottom:112px}
div.below{display:flex;align-items:center;justify-content:space-between;gap:16px}
.names{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;padding:8px 16px}
.names+*{border-top:1px solid var(--line)}
.names label{display:flex;gap:12px;padding:7px 0;cursor:pointer;line-height:22px;overflow-wrap:anywhere}
.names .box{margin-top:1px}
.names .muted{white-space:nowrap}
.list>details{margin:0}
.list summary{display:block;padding:12px 16px}
.list details .names{margin:0;padding-top:0}
.row{display:flex;align-items:center;min-height:46px}
.row a{flex:1;min-width:0;display:flex;align-items:center;gap:12px;padding:11px 16px;color:inherit;text-decoration:none;overflow-wrap:anywhere}
.row a:hover{background:var(--desk)}
.row svg{flex:none;width:18px;height:18px;stroke:var(--muted);fill:none;stroke-width:1.5;stroke-linejoin:round}
.row .text{margin:0 16px 0 12px}
.empty{padding:24px 16px;color:var(--muted);text-align:center}
.trail{display:flex;flex-wrap:wrap;gap:2px 8px;margin:24px 0 12px;font-size:14px;line-height:20px;color:var(--muted)}
.trail li+li::before{content:"/";margin-right:8px}
.trail a{color:inherit;text-underline-offset:.25em}
.trail li{overflow-wrap:anywhere}
.trail [aria-current]{color:var(--ink);font-weight:500}
label.field{display:block;font-size:14px;line-height:20px;font-weight:500}
.input{display:block;width:100%;margin-top:6px;padding:9px 12px;border:1px solid var(--field);border-radius:6px;background:var(--sheet);color:var(--ink);font-family:inherit;font-size:16px;line-height:24px;font-weight:440}
.input:hover{border-color:var(--ink)}
.input[aria-invalid=true]{border-color:var(--fault)}
.code{font:500 20px/28px ui-monospace,"SF Mono","Cascadia Code",Consolas,monospace;letter-spacing:.04em;text-transform:uppercase}
.hint{margin-top:6px;color:var(--muted);font-size:14px;line-height:20px;font-weight:440}
.inline{display:flex;gap:8px}
.inline .input{flex:1;min-width:0;margin:0}
.bar{position:sticky;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:auto;padding:32px 0 28px;background:linear-gradient(to top,var(--paper) 78%,transparent)}
.bar .button:only-child,.bar form:only-child{margin-left:auto}
.button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:8px 20px;border:1px solid var(--ink);border-radius:6px;background:var(--ink);color:var(--paper);font-family:inherit;font-size:15px;line-height:20px;font-weight:500;text-decoration:none;cursor:pointer;overflow-wrap:anywhere;transition:background-color 120ms,border-color 120ms,opacity 120ms}
.button:hover{background:var(--ink-hover);border-color:var(--ink-hover)}
.quiet{background:transparent;color:var(--ink);border-color:var(--field)}
.quiet:hover{background:var(--desk);border-color:var(--ink)}
.text{flex:none;padding:4px 0;border:0;background:none;color:var(--muted);font-family:inherit;font-size:14px;line-height:20px;font-weight:500;text-decoration:none;cursor:pointer;transition:color 120ms}
.text:hover,summary:hover{color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.25em}
.row .text{color:var(--ink)}
.button[aria-busy=true]{cursor:progress;opacity:.6}
a:focus-visible,button:focus-visible,summary:focus-visible,.input:focus-visible,.box:focus-visible{outline:none;box-shadow:var(--ring);border-radius:6px}
.row a:focus-visible{outline:2px solid var(--ink);outline-offset:-2px;box-shadow:none}
.notice{margin-top:24px;padding:14px 16px;border-radius:10px;background:var(--desk)}
.fault{background:var(--fault-tint)}
.fault .name{color:var(--fault)}
.notice p+p{margin-top:4px}
.notice p{overflow-wrap:anywhere;text-wrap:pretty}
summary{display:inline-block;padding:4px 0;list-style:none;cursor:pointer;font-size:14px;line-height:20px;font-weight:500;color:var(--muted)}
summary::-webkit-details-marker{display:none}
details>*:not(summary){margin-top:8px}
.settled{margin:32px 0}
.arrival{align-items:center;justify-content:center;text-align:center;margin:0;padding-bottom:32px}
.arrival .mark{width:72px;height:72px;margin-bottom:24px;fill:currentColor}
.arrival h1{font-size:32px;line-height:38px}
.arrival .lead{text-wrap:balance}
.arrival .notice{max-width:480px;text-align:left}
.arrival .onward{display:flex;flex-direction:column;align-items:center;gap:12px;margin-top:36px}
.arrival .reading{margin:28px auto 0}
.reading{max-width:320px;margin-top:20px;min-height:52px}
.reading p{margin-top:10px;color:var(--muted);font-size:14px;line-height:20px;font-variant-numeric:tabular-nums}
.reading p+p{margin-top:2px}
progress{appearance:none;display:block;width:100%;height:4px;border:0;border-radius:2px;background:var(--line);overflow:hidden}
progress::-webkit-progress-bar{background:var(--line)}
progress::-webkit-progress-value{background:var(--ink);border-radius:2px;transition:width 1.6s linear}
progress::-moz-progress-bar{background:var(--ink)}
progress:indeterminate::-webkit-progress-value{width:0}
.done-reading::before{content:"";display:inline-block;width:12px;height:12px;margin-right:6px;vertical-align:-1px;background:var(--done);clip-path:polygon(9% 50%,22% 37%,40% 55%,78% 15%,92% 28%,41% 82%)}
.reading .done-reading{margin-top:14px}
@media (prefers-reduced-motion:no-preference){
@view-transition{navigation:auto}
::view-transition-group(root){animation-duration:180ms}
.mark path{animation:lock 240ms var(--settle) 60ms backwards}
.mark path+path{animation-name:lock-back}
progress:indeterminate{background:linear-gradient(90deg,var(--line) 35%,var(--field) 50%,var(--line) 65%) 100% 0/300% 100%;animation:seek 1600ms linear infinite}
progress:indeterminate::-webkit-progress-bar{background:transparent}
@keyframes seek{to{background-position:0 0}}
@keyframes lock{from{opacity:0;transform:translate(-14px,8.1px)}}
@keyframes lock-back{from{opacity:0;transform:translate(14px,-8.1px)}}
}
@media (prefers-reduced-motion:reduce){*,*::before{transition:none!important}}
@media (forced-colors:active){.box{appearance:auto}.box::before{content:none}}
@media (max-width:480px){
.page{padding:20px 20px 0}
main{margin-top:32px}
h1{font-size:26px;line-height:32px}
.names{grid-template-columns:minmax(0,1fr)}
.folder .head,.folder .head span{display:block}
.folder .head .name{max-width:none}
.bar{padding-bottom:20px;gap:12px}
.bar .button{flex:1}
.bar form:has(.button){flex:1}
.bar form .button{width:100%}
.code{font-size:17px;letter-spacing:0}
}
`
