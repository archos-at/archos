/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { scrubDeep, scrubSensitiveQuery } from './posthog-scrub'

describe('scrubSensitiveQuery', () => {
  test('removes the OAuth callback grant and state, keeping the path', () => {
    expect(scrubSensitiveQuery('https://app.example/api/auth/callback?code=abc123&state=xyz')).toBe(
      'https://app.example/api/auth/callback'
    )
  })

  test('removes only the sensitive parameters and keeps the rest in order', () => {
    expect(scrubSensitiveQuery('/api/documents/d1/image?org=o1&u=u1&v=thumb&exp=17&sig=deadbeef')).toBe(
      '/api/documents/d1/image?org=o1&u=u1&v=thumb&exp=17'
    )
    expect(scrubSensitiveQuery('/x?sig=1&a=b')).toBe('/x?a=b')
    expect(scrubSensitiveQuery('/x?a=b&token=t&c=d')).toBe('/x?a=b&c=d')
  })

  test('removes secrets from the fragment too (implicit OAuth flow)', () => {
    expect(scrubSensitiveQuery('/cb#access_token=abc&token_type=bearer')).toBe('/cb#token_type=bearer')
    expect(scrubSensitiveQuery('/cb#id_token=abc')).toBe('/cb')
  })

  test.each(['sig', 'token', 'secret', 'key', 'code', 'state', 'api_key', 'client_secret', 'refresh_token'])(
    'removes %s',
    (name) => {
      expect(scrubSensitiveQuery(`/p?${name}=value&keep=1`)).toBe('/p?keep=1')
    }
  )

  test('removes the signature from the percent-encoded URL next/image builds', () => {
    const src =
      '/_next/image?url=%2Fapi%2Fdocuments%2Fd1%2Fimage%3Forg%3Do1%26exp%3D17%26sig%3Ddeadbeef&w=640&q=75'
    const scrubbed = scrubSensitiveQuery(src)
    expect(scrubbed).not.toContain('deadbeef')
    expect(scrubbed).toBe('/_next/image?url=%2Fapi%2Fdocuments%2Fd1%2Fimage%3Forg%3Do1%26exp%3D17&w=640&q=75')
  })

  test('removes a secret inside prose or a stack line without eating the rest', () => {
    expect(scrubSensitiveQuery('at load (https://app.example/_next/x.js?token=abc:1:2)')).toBe(
      'at load (https://app.example/_next/x.js)'
    )
    expect(scrubSensitiveQuery('GET /a?code=1 failed')).toBe('GET /a failed')
  })

  test('leaves other parameters and unrelated text alone', () => {
    expect(scrubSensitiveQuery('/p?keyboard=1&monkey=2&statement=3')).toBe('/p?keyboard=1&monkey=2&statement=3')
    expect(scrubSensitiveQuery('Q&A: code is fun')).toBe('Q&A: code is fun')
    expect(scrubSensitiveQuery('')).toBe('')
  })
})

describe('scrubDeep', () => {
  test('leaves out the folder and the number of a decision, which an office named itself', () => {
    expect(
      scrubDeep({
        $pathname: '/app/projects/p1/files/decisions/Streit%20mit%20Huber/12',
        $current_url: 'https://app.example/app/projects/p1/files/decisions/Fenster?waiting=me',
        $elements_chain: 'a:attr__href="/app/projects/p1/files/decisions/Fenster/3"nth-child="1"',
        $referrer: "https://app.example/app/projects/p1/files/decisions/Umbau%20(Familie%20Huber)%20O'Brien/12#x",
        $prev_pageview_pathname: '/app/projects/p1/files?doc=d1&back=%2Fapp%2Fprojects%2Fp1%2Ffiles%2Fdecisions%2FFamilie%2520Huber%2F12&x=1',
        plain: '/app/projects/p1/files/decisions',
      })
    ).toEqual({
      $pathname: '/app/projects/p1/files/decisions',
      $current_url: 'https://app.example/app/projects/p1/files/decisions?waiting=me',
      $elements_chain: 'a:attr__href="/app/projects/p1/files/decisions"nth-child="1"',
      $referrer: 'https://app.example/app/projects/p1/files/decisions#x',
      $prev_pageview_pathname: '/app/projects/p1/files?doc=d1&back=%2Fapp%2Fprojects%2Fp1%2Ffiles%2Fdecisions&x=1',
      plain: '/app/projects/p1/files/decisions',
    })
  })

  test('leaves out what an office named on its own server', () => {
    expect(
      scrubDeep({
        $pathname: '/app/projects/p1/files/server/2024_017%20Lindengasse/Pl%C3%A4ne',
        $elements_chain: 'a:attr__href="/api/projects/p1/server-files/content?path=%2Fserver%2FLindengasse%2FBescheid+Huber.pdf"nth-child="1"',
        plain: '/app/projects/p1/files/server',
      })
    ).toEqual({
      $pathname: '/app/projects/p1/files/server',
      $elements_chain: 'a:attr__href="/api/projects/p1/server-files/content"nth-child="1"',
      plain: '/app/projects/p1/files/server',
    })
  })

  test('cleans what stands in a key like what stands in a value', () => {
    expect(scrubDeep({ 'https://app.example/a#code=7K3QD': [{ x: 1 }], '/b?sig=abc&page=2': 'kept' })).toEqual({ 'https://app.example/a': [{ x: 1 }], '/b?page=2': 'kept' })
  })

  test('reaches URLs nested in element chains, exception frames and person properties', () => {
    const event = {
      $current_url: 'https://app.example/cb?code=x&state=y',
      $elements: [{ tag_name: 'a', attr__href: '/api/documents/d/image?sig=zzz&exp=1' }],
      $exception_list: [
        { stacktrace: { frames: [{ filename: 'https://app.example/_next/a.js?key=k' }] } },
      ],
      $set_once: { $initial_referrer: 'https://idp.example/?code=c' },
      count: 3,
      flag: true,
      nothing: null,
    }
    const scrubbed = scrubDeep(event)
    expect(scrubbed.$current_url).toBe('https://app.example/cb')
    expect(scrubbed.$elements[0]!.attr__href).toBe('/api/documents/d/image?exp=1')
    expect(scrubbed.$exception_list[0]!.stacktrace.frames[0]!.filename).toBe('https://app.example/_next/a.js')
    expect(scrubbed.$set_once.$initial_referrer).toBe('https://idp.example/')
    expect(scrubbed).toMatchObject({ count: 3, flag: true, nothing: null })
  })
})
