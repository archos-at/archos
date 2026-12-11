import { ADDRESS_VARIANTS } from '../inbound-mail/fixtures'

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let installed = false

export function installFixtureMailAddress(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  const real = window.fetch.bind(window)

  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, window.location.origin)
    if (!/^\/api\/projects\/[^/]+\/inbound-mail-address$/.test(url.pathname)) return real(input, init)
    const mail = new URLSearchParams(window.location.search).get('mail')
    if (mail === 'refused') return json({ error: 'Not found' }, 404)
    return json(mail === 'none' ? ADDRESS_VARIANTS.off : ADDRESS_VARIANTS.member)
  }
}
