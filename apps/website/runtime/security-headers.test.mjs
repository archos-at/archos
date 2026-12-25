import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cmsImageOrigins, contentSecurityPolicy, isPreviewPath, securityHeaders } from './security-headers.mjs'
import { analyticsOrigins } from './web-analytics.mjs'

const OFF = analyticsOrigins(null)
const ON = analyticsOrigins({ host: 'https://eu.i.posthog.com', token: 'phc_test' })

/** @param {string} csp */
function directive(csp, name) {
  const found = csp.split('; ').find((part) => part.startsWith(`${name} `))
  return found ? found.slice(name.length + 1).split(' ') : undefined
}

test('without analytics the policy allows the own origin only', () => {
  const csp = contentSecurityPolicy(OFF)
  assert.deepEqual(directive(csp, 'script-src'), ["'self'"])
  assert.deepEqual(directive(csp, 'connect-src'), ["'self'"])
  assert.doesNotMatch(csp, /posthog/)
  assert.deepEqual(directive(csp, 'worker-src'), ["'self'"])
})

test('with analytics the policy adds exactly the PostHog EU origins', () => {
  const csp = contentSecurityPolicy(ON)
  assert.deepEqual(directive(csp, 'script-src'), ["'self'", 'https://eu-assets.i.posthog.com'])
  assert.deepEqual(directive(csp, 'connect-src'), [
    "'self'",
    'https://eu.i.posthog.com',
    'https://eu-assets.i.posthog.com',
  ])
  assert.deepEqual(directive(csp, 'worker-src'), ["'self'", 'blob:'])
})

test('no inline or eval script is ever allowed, and the site cannot be framed', () => {
  for (const csp of [contentSecurityPolicy(OFF), contentSecurityPolicy(ON)]) {
    assert.doesNotMatch(directive(csp, 'script-src').join(' '), /unsafe/)
    assert.deepEqual(directive(csp, 'frame-ancestors'), ["'none'"])
    assert.deepEqual(directive(csp, 'object-src'), ["'none'"])
    assert.ok(directive(csp, 'form-action').includes('mailto:'), 'the forms fall back to mailto without JS')
  }
})

test('the full header set is present', () => {
  const names = securityHeaders(OFF).map(([name]) => name)
  for (const name of [
    'Content-Security-Policy',
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy',
    'Permissions-Policy',
  ]) {
    assert.ok(names.includes(name), name)
  }
})

test('the CMS origin is allowed for images only, and only with a CMS (ADR-0155)', () => {
  const env = { CMS_URL: 'http://cms.cms.svc.cluster.local:3000', CMS_API_KEY: 't', CMS_PUBLIC_URL: 'https://cms.example.com/' }
  assert.deepEqual(cmsImageOrigins(env), ['https://cms.example.com'])
  assert.deepEqual(cmsImageOrigins({ ...env, CMS_API_KEY: '' }), [])
  assert.deepEqual(cmsImageOrigins({}), [])
  const csp = contentSecurityPolicy(OFF, cmsImageOrigins(env))
  assert.match(csp, /img-src 'self' data: https:\/\/cms\.example\.com;/)
  assert.doesNotMatch(csp.replace(/img-src[^;]*;/, ''), /cms\.example\.com/)
})

test('only the blog preview may be framed, and only by the CMS (ADR-0155)', () => {
  const cms = ['https://cms.example.com']
  const preview = Object.fromEntries(securityHeaders(OFF, cms, cms))
  assert.match(preview['Content-Security-Policy'], /frame-ancestors https:\/\/cms\.example\.com/)
  assert.equal(preview['X-Frame-Options'], undefined)
  assert.equal(preview['Cross-Origin-Opener-Policy'], 'unsafe-none')
  const page = Object.fromEntries(securityHeaders(OFF, cms))
  assert.match(page['Content-Security-Policy'], /frame-ancestors 'none'/)
  assert.equal(page['X-Frame-Options'], 'DENY')
  assert.equal(page['Cross-Origin-Opener-Policy'], 'same-origin')
  assert.ok(isPreviewPath('/blog/preview/') && isPreviewPath('/en/blog/preview'))
  assert.ok(!isPreviewPath('/blog/preview-post/') && !isPreviewPath('/blog/'))
})
