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
:root{color-scheme:light;${properties(COLOURS.light)}}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;${properties(COLOURS.dark)}}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font:440 16px/24px "General Sans",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.005em}
h1,h2,p,ul,ol,dl,dd,form,fieldset,legend{margin:0;padding:0;border:0}
ul,ol{list-style:none}
.page{max-width:592px;min-height:100vh;margin:0 auto;padding:32px 24px 64px}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:64px}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;letter-spacing:-.01em}
.brand svg{width:22px;height:22px;fill:currentColor}
.steps{display:flex;gap:20px;font-size:14px;line-height:20px;color:var(--muted)}
.steps li{padding-bottom:4px;border-bottom:2px solid transparent}
.steps [aria-current]{color:var(--ink);font-weight:500;border-color:var(--ink)}
h1{font-size:26px;line-height:32px;font-weight:500;letter-spacing:-.01em;text-wrap:balance;overflow-wrap:break-word}
h2{font-size:14px;line-height:20px;font-weight:500;margin:32px 0 8px}
.lead{margin-top:12px;color:var(--muted);text-wrap:pretty}
.stack{margin-top:32px}
.small{font-size:14px;line-height:20px}
.muted{color:var(--muted)}
.list{border:1px solid var(--line);border-radius:8px;background:var(--sheet);overflow:hidden}
.list>li+li{border-top:1px solid var(--line)}
.shared{padding:16px}
.shared .head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.name{font-weight:500;overflow-wrap:anywhere}
.path{color:var(--muted);font-size:14px;line-height:20px;overflow-wrap:anywhere}
.check{display:flex;gap:10px;margin-top:12px;font-size:14px;line-height:20px;cursor:pointer}
.check input{flex:none;width:18px;height:18px;margin:1px 0 0;accent-color:var(--ink)}
.names{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px}
.names .check{margin:0;padding:6px 0;overflow-wrap:anywhere}
legend{margin-bottom:8px;font-size:14px;line-height:20px;font-weight:500}
@supports selector(:has(*)){.means{visibility:hidden}form:has(.names input:checked,input[name=name]:not(:placeholder-shown)) .means{visibility:visible}}
.row{display:flex;align-items:center;min-height:44px}
.row a{flex:1;min-width:0;display:flex;align-items:center;gap:12px;padding:10px 16px;color:inherit;text-decoration:none;overflow-wrap:anywhere}
.row a>span{min-width:0}
.row a:hover{background:var(--desk)}
.row svg{flex:none;width:18px;height:18px;stroke:var(--muted);fill:none;stroke-width:1.5;stroke-linejoin:round}
.row .text{margin-right:16px}
.empty{padding:24px 16px;color:var(--muted);text-align:center}
.trail{display:flex;flex-wrap:wrap;gap:2px 8px;margin:24px 0 12px;font-size:14px;line-height:20px;color:var(--muted)}
.trail li+li::before{content:"/";margin-right:8px}
.trail a{color:inherit;text-underline-offset:.25em}
.trail li{overflow-wrap:anywhere}
.trail [aria-current]{color:var(--ink);font-weight:500}
label.field{display:block;font-size:14px;line-height:20px;font-weight:500}
.input{display:block;width:100%;margin-top:6px;padding:9px 12px;border:1px solid var(--field);border-radius:4px;background:var(--sheet);color:var(--ink);font-family:inherit;font-size:16px;line-height:24px;font-weight:440}
.input:hover{border-color:var(--ink)}
.input[aria-invalid=true]{border-color:var(--fault)}
.code{font:500 20px/28px ui-monospace,"SF Mono","Cascadia Code",Consolas,monospace;letter-spacing:.04em;text-transform:uppercase}
.hint{margin-top:6px;color:var(--muted);font-size:14px;line-height:20px;font-weight:440}
.field+.field,.gap{margin-top:20px}
.inline{display:flex;gap:8px;align-items:flex-start}
.inline .input{flex:1;min-width:0}
.inline .button{margin-top:6px}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;margin-top:32px}
.button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:8px 20px;border:1px solid var(--ink);border-radius:4px;background:var(--ink);color:var(--paper);font-family:inherit;font-size:15px;line-height:20px;font-weight:500;text-decoration:none;cursor:pointer;overflow-wrap:anywhere}
.button:hover{background:var(--ink-hover);border-color:var(--ink-hover)}
.quiet{background:transparent;color:var(--ink);border-color:var(--field)}
.quiet:hover{background:var(--desk);border-color:var(--ink)}
.text{flex:none;padding:4px 0;border:0;background:none;color:var(--ink);font-family:inherit;font-size:14px;line-height:20px;font-weight:500;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.25em;cursor:pointer}
.text:hover{text-decoration-thickness:2px}
.button[aria-busy=true]{cursor:progress;opacity:.7}
a:focus-visible,button:focus-visible,summary:focus-visible,.input:focus-visible,.check input:focus-visible{outline:none;box-shadow:var(--ring);border-radius:4px}
.row a:focus-visible{outline:2px solid var(--ink);outline-offset:-2px;box-shadow:none}
.notice{margin-top:24px;padding:14px 16px;border-radius:8px;background:var(--desk)}
.fault{background:var(--fault-tint)}
.fault .name{color:var(--fault)}
.notice p+p{margin-top:4px}
.notice p{overflow-wrap:anywhere}
details{margin-top:24px}
summary{display:inline;cursor:pointer;font-size:14px;line-height:20px;color:var(--muted);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.25em}
details>*:not(summary){margin-top:12px}
.state{display:flex;gap:10px;align-items:baseline}
.state::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--field);position:relative;top:-1px}
.good::before{background:var(--done)}
.bad::before{background:var(--fault)}
.count{flex:none;font-variant-numeric:tabular-nums;font-size:14px;line-height:24px}
@media (max-width:480px){
.names{grid-template-columns:minmax(0,1fr)}
.page{padding:20px 16px 48px}
.top{margin-bottom:40px;flex-wrap:wrap}
.steps{gap:16px}
.actions .button,.actions form{flex:1 1 100%}
.actions form .button{width:100%}
.shared .count-row{flex-direction:column;gap:0}
.code{font-size:17px;letter-spacing:0}
}
`
