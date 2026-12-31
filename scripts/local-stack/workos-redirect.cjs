'use strict'

if (process.env.NODE_ENV === 'production' && process.env.LOCAL_STACK_UI_MODE !== 'production') {
  throw new Error('workos-redirect: refusing to load with NODE_ENV=production outside the local stack')
}
const target = process.env.LOCAL_STACK_WORKOS_ORIGIN
if (!target) throw new Error('workos-redirect: LOCAL_STACK_WORKOS_ORIGIN is not set')

const authkit = process.env.LOCAL_STACK_AUTHKIT_DOMAIN
const REAL = ['https://api.workos.com', ...(authkit ? [`https://${authkit}`] : [])]
const realFetch = globalThis.fetch

globalThis.fetch = function fetchThroughLocalWorkos(input, init) {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url
  const real = typeof url === 'string' && REAL.find((origin) => url.startsWith(`${origin}/`))
  if (real) {
    const next = target + url.slice(real.length)
    const rewritten = typeof input === 'string' || input instanceof URL ? next : new Request(next, input)
    return realFetch.call(this, rewritten, init)
  }
  return realFetch.call(this, input, init)
}
