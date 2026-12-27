// @vitest-environment node
import type { OnRequestErrorBeforeCaptureContext, OnRequestErrorOptions } from '@posthog/next'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const createOnRequestError = vi.fn((_options: OnRequestErrorOptions) => async () => {})
vi.mock('@posthog/next', () => ({
  createOnRequestError: (options: OnRequestErrorOptions) => createOnRequestError(options),
}))

import {
  REQUEST_ERROR_BURST,
  REQUEST_ERROR_WINDOW_MS,
  beforeCapture,
  requestErrorHandler,
  requestErrorOptions,
  resetRequestErrorHandlerForTests,
} from './request-error'
import { FilesUnreachable } from '@/lib/files/refusal'
import { scrubServerEvent } from './scrub-server-event'
import {
  ConflictError,
  ForbiddenError,
  NoOrganizationError,
  NotFoundError,
  SessionRequiredError,
} from '@/lib/api/errors'

const request = { path: '/api/projects/p-1/files', method: 'POST', headers: {} }
const context = {
  routerKind: 'App Router',
  routePath: '/api/projects/[projectId]/files',
  routeType: 'route',
}

const capture = (
  error: unknown,
  routePath = context.routePath
): OnRequestErrorBeforeCaptureContext => ({
  error,
  request,
  context: { ...context, routePath },
  properties: {},
})

describe('request errors through @posthog/next', () => {
  beforeEach(() => {
    resetRequestErrorHandlerForTests()
    createOnRequestError.mockClear()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://eu.i.posthog.com/')
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })

  test('is off, and builds nothing, while PostHog is not configured', () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', '')

    expect(requestErrorOptions()).toBeNull()
    expect(requestErrorHandler()).toBeNull()
    expect(createOnRequestError).not.toHaveBeenCalled()
  })

  test('builds one handler from the runtime settings, the scrubber and no GeoIP', () => {
    const first = requestErrorHandler()
    const second = requestErrorHandler()

    expect(first).not.toBeNull()
    expect(second).toBe(first)
    expect(createOnRequestError).toHaveBeenCalledTimes(1)
    expect(createOnRequestError.mock.calls[0]?.[0]).toMatchObject({
      projectToken: 'phc_test',
      host: 'https://eu.i.posthog.com',
      serverOptions: { disableGeoip: true, before_send: scrubServerEvent },
      beforeCapture,
    })
  })

  test.each([
    ['NotFoundError', () => new NotFoundError()],
    ['ForbiddenError', () => new ForbiddenError('This project is closed')],
    ['SessionRequiredError', () => new SessionRequiredError()],
    ['NoOrganizationError', () => new NoOrganizationError()],
  ])('an authorization denial (%s) is not an exception', (_name, denial) => {
    expect(beforeCapture(capture(denial()))).toBe(false)
  })

  test('another API error, and a plain Error that only reads like a denial, still are', () => {
    expect(beforeCapture(capture(new ConflictError('Conflict')))).not.toBe(false)
    expect(beforeCapture(capture(new Error('Forbidden'), '/elsewhere'))).not.toBe(false)
  })

  test('redirect() and notFound() throws are navigation, not exceptions', () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/app/projects;307;' })
    expect(beforeCapture(capture(redirect, '/app/projects'))).toBe(false)
    expect(beforeCapture(capture(Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_NOT_FOUND' })))).toBe(false)
  })

  test('a render aborted because the browser left is not an exception', () => {
    expect(beforeCapture(capture(new Error('The destination stream closed early.'), '/app/chat'))).toBe(false)
    expect(beforeCapture(capture(new Error('The destination stream closed early because of X'), '/app/chat'))).not.toBe(false)
  })

  test('a multipart body the client truncated or aborted is not an exception', () => {
    const truncated = new TypeError('Failed to parse body as FormData.')

    expect(beforeCapture(capture(truncated, '/app/projects'))).toBe(false)
    expect(beforeCapture(capture(new Error('Failed to parse body as FormData.'), '/app/projects'))).toBe(false)
    expect(beforeCapture(capture(new Error('Failed to parse the project body'), '/app/projects'))).not.toBe(false)
  })

  test('the closed-project refusal is dropped even from another copy of the error class', () => {
    const lookalike = Object.assign(new Error('This project is closed and can only be read. Reopen it to change it.'), {
      details: { reason: 'project-closed' },
    })
    expect(beforeCapture(capture(lookalike, '/api/projects/[projectId]/files'))).toBe(false)
  })

  test('a post naming a server action this build lacks is not an exception', () => {
    const unknownAction = new Error(
      'Failed to find Server Action. This request might be from an older or newer deployment.\n' +
        'Read more: https://nextjs.org/docs/messages/failed-to-find-server-action'
    )

    expect(beforeCapture(capture(unknownAction, '/app/projects'))).toBe(false)
    expect(beforeCapture(capture(new Error('Failed to find the project'), '/app/projects'))).not.toBe(false)
  })

  test('one fingerprint gets a burst per window, then nothing until the window ends', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    const failure = new Error('database is down')

    const admitted = Array.from({ length: REQUEST_ERROR_BURST + 20 }, () =>
      beforeCapture(capture(failure))
    ).filter((result) => result !== false)
    expect(admitted).toHaveLength(REQUEST_ERROR_BURST)
    expect(console.warn).toHaveBeenCalledTimes(1)

    vi.setSystemTime(1_000_000 + REQUEST_ERROR_WINDOW_MS)
    expect(beforeCapture(capture(failure))).not.toBe(false)
  })

  test('another route or another message has its own budget', () => {
    for (let i = 0; i < REQUEST_ERROR_BURST + 5; i += 1) beforeCapture(capture(new Error('a')))

    expect(beforeCapture(capture(new Error('b')))).not.toBe(false)
    expect(beforeCapture(capture(new Error('a'), '/other'))).not.toBe(false)
  })

  describe('a file service it cannot reach', () => {
    const unreached = (route: 'adoptable_object' | 'file', code = 'ENOTFOUND'): Error =>
      new FilesUnreachable(route, code, new TypeError('fetch failed', { cause: Object.assign(new Error(`getaddrinfo ${code} files`), { code }) }))

    test('is one issue per reason that names the file service, never the database', () => {
      const adopting = beforeCapture(capture(unreached('adoptable_object'), '/api/internal/maintenance/adopt-stored-objects'))
      const reading = beforeCapture(capture(unreached('file'), '/app/projects/[projectId]'))

      expect(adopting).toMatchObject({
        $exception_fingerprint: 'files-unreachable|ENOTFOUND',
        $issue_name: '[files] file service unreachable (ENOTFOUND)',
        files_unreachable_reason: 'ENOTFOUND',
        files_route: 'adoptable_object',
      })
      expect(reading).toMatchObject({ $exception_fingerprint: 'files-unreachable|ENOTFOUND' })
      expect(adopting).not.toHaveProperty('database_unavailable_code')
    })

    test('a bare fetch failure is no database outage', () => {
      const fetchFailed = new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED 10.0.0.9:8700'), { code: 'ECONNREFUSED' }) })

      const captured = beforeCapture(capture(fetchFailed))

      expect(captured).not.toHaveProperty('database_unavailable_code')
      expect(captured).not.toHaveProperty('$issue_name')
    })
  })

  describe('a database outage', () => {
    const outage = (query: string, code = 'EHOSTUNREACH'): Error =>
      new Error(`Failed query: ${query}\nparams: `, {
        cause: Object.assign(new Error(`connect ${code} 10.0.0.1:5432`), { code }),
      })

    test('is one issue per code, whatever the route and the query', () => {
      const projects = beforeCapture(capture(outage('select "id" from "projects"'), '/app/projects'))
      const files = beforeCapture(capture(outage('select "id" from "documents"'), '/app/projects/[projectId]'))

      expect(projects).toMatchObject({
        $exception_fingerprint: 'database-unavailable|EHOSTUNREACH',
        $issue_name: '[db] database unavailable (EHOSTUNREACH)',
        database_unavailable_code: 'EHOSTUNREACH',
      })
      expect(files).toMatchObject({ $exception_fingerprint: 'database-unavailable|EHOSTUNREACH' })
      expect(beforeCapture(capture(outage('select 1', '57P03')))).toMatchObject({
        $exception_fingerprint: 'database-unavailable|57P03',
      })
    })

    test('shares one burst per window across every route and query', () => {
      const admitted = Array.from({ length: REQUEST_ERROR_BURST + 5 }, (_, i) =>
        beforeCapture(capture(outage(`select ${i}`), `/route-${i}`))
      ).filter((result) => result !== false)

      expect(admitted).toHaveLength(REQUEST_ERROR_BURST)
    })

    test('a query that is wrong keeps the default grouping', () => {
      const wrong = new Error('Failed query: select nope\nparams: ', {
        cause: Object.assign(new Error('column "nope" does not exist'), { code: '42703' }),
      })

      expect(beforeCapture(capture(wrong))).not.toHaveProperty('$exception_fingerprint')
    })
  })
})
