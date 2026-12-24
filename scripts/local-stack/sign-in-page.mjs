import { USERS } from './workos-office.mjs'

const escaped = (text) => String(text).replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)

const STYLE = `
  :root { color-scheme: light dark; font: 15px/1.5 system-ui, sans-serif; }
  body { max-width: 34rem; margin: 4rem auto; padding: 0 1rem; }
  h1 { font-size: 1.25rem; margin: 0; }
  p { margin: .25rem 0 1.5rem; opacity: .7; }
  button { font: inherit; cursor: pointer; border: 1px solid color-mix(in srgb, currentColor 25%, transparent); border-radius: .5rem; background: none; color: inherit; }
  .people { display: grid; gap: .5rem; margin-bottom: 2rem; }
  .people button { display: flex; justify-content: space-between; padding: .75rem 1rem; text-align: left; }
  .people span, legend span { opacity: .6; }
  fieldset { border: 0; padding: 0; margin: 0; columns: 2; }
  legend { display: flex; gap: .5rem; align-items: baseline; padding: 0 0 .5rem; }
  legend button { padding: 0 .5rem; }
  label { display: block; break-inside: avoid; }
`

const PRESETS = `
  for (const button of document.querySelectorAll('[data-preset]')) {
    button.addEventListener('click', () => {
      for (const box of document.querySelectorAll('[name=flag]')) box.checked = button.dataset.preset === 'all'
    })
  }
`

/** The switches a person moved on the page, as changes: one left open does not undo what was set since. */
export function flagsMoved(asked) {
  const shown = new Set((asked.get('flags_shown') ?? '').split(' ').filter(Boolean))
  const picked = new Set(asked.getAll('flag'))
  return [...[...picked].filter((slug) => !shown.has(slug)).map((slug) => `+${slug}`), ...[...shown].filter((slug) => !picked.has(slug)).map((slug) => `-${slug}`)]
}

/** The page AuthKit sends a signed-out person to: who to be, and with which feature flags. */
export function signInPage(asked, flags) {
  const carried = [...asked].filter(([name]) => !['login_hint', 'flag', 'flags_shown'].includes(name))
  const hidden = carried.map(([name, value]) => `<input type="hidden" name="${escaped(name)}" value="${escaped(value)}">`)
  const people = Object.values(USERS).map(
    ({ email, firstName, lastName, role }) =>
      `<button name="login_hint" value="${email}">${firstName} ${lastName} <span>${role}</span></button>`
  )
  const on = new Set(flags.on())
  const boxes = [...flags.kinds.keys()].map(
    (slug) => `<label><input type="checkbox" name="flag" value="${slug}"${on.has(slug) ? ' checked' : ''}> ${slug}</label>`
  )
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Local sign-in</title><style>${STYLE}</style>
<h1>Local sign-in</h1><p>A stand-in for WorkOS. Pick a person; no password.</p>
<form>${hidden.join('')}<input type="hidden" name="flags_shown" value="${[...on].join(' ')}">
<div class="people">${people.join('')}</div>
<fieldset><legend>Feature flags of the office <button type="button" data-preset="all">all</button><button type="button" data-preset="none">none</button></legend>${boxes.join('')}</fieldset>
</form><script>${PRESETS}</script></html>`
}
