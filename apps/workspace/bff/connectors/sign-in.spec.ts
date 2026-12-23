/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SERVICE_URL, json, outsideService } from './outside-service.fixtures'
import { RegisteredAppNeeded, SignInLapsed, clientMetadataDocument, finishSignIn, renewSignIn, revokeSignIn, startSignIn } from './sign-in'

describe('signing in to a service', () => {
  beforeEach(() => vi.stubEnv('WORKOS_REDIRECT_URI', 'https://app.example/callback'))
  afterEach(() => vi.unstubAllEnvs())

  const signedIn = async (service: ReturnType<typeof outsideService>) => {
    const { record, signInUrl } = await startSignIn(SERVICE_URL, null, 'state-1', service.fetch)
    const { code, iss } = service.approve(signInUrl)
    return finishSignIn(SERVICE_URL, null, record, { code, iss }, service.fetch)
  }

  it('sends the person to the service with proof only this sign-in can answer', async () => {
    const { signInUrl } = await startSignIn(SERVICE_URL, null, 'state-1', outsideService().fetch, { scope: 'files' })
    const asked = new URL(signInUrl)
    expect(asked.origin + asked.pathname).toBe('https://login.example/authorize')
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      state: 'state-1',
      scope: 'files',
      resource: SERVICE_URL,
      code_challenge_method: 'S256',
      redirect_uri: 'https://app.example/api/connectors/callback',
    })
  })

  it('names itself by its public document where the service reads one, and registers where it does not', async () => {
    const reads = outsideService({ readsClientDocuments: true })
    const { signInUrl } = await startSignIn(SERVICE_URL, null, 's', reads.fetch)
    expect(new URL(signInUrl).searchParams.get('client_id')).toBe(clientMetadataDocument().client_id)
    expect(reads.requests).not.toContain('POST https://login.example/register')

    const registers = outsideService()
    await startSignIn(SERVICE_URL, null, 's', registers.fetch)
    expect(registers.requests).toContain('POST https://login.example/register')
  })

  it('says when the service wants a registered app, and uses one it is given', async () => {
    const service = outsideService({ registersApps: false })
    await expect(startSignIn(SERVICE_URL, null, 's', service.fetch)).rejects.toBeInstanceOf(RegisteredAppNeeded)
    const { signInUrl } = await startSignIn(SERVICE_URL, { clientId: 'office-app', clientSecret: 'hush' }, 's', service.fetch)
    expect(new URL(signInUrl).searchParams.get('client_id')).toBe('office-app')
  })

  it('keeps the tokens and drops the proof once the person said yes', async () => {
    const record = await signedIn(outsideService())
    expect(record.tokens?.access_token).toMatch(/^access-/)
    expect(record.expiresAt).toBeGreaterThan(Date.now())
    expect(record.verifier).toBeUndefined()
  })

  it('refuses an answer that names another sign-in server', async () => {
    const service = outsideService()
    const { record, signInUrl } = await startSignIn(SERVICE_URL, null, 's', service.fetch)
    const { code } = service.approve(signInUrl)
    await expect(finishSignIn(SERVICE_URL, null, record, { code, iss: 'https://evil.example' }, service.fetch)).rejects.toThrow()
    expect(service.requests).not.toContain('POST https://login.example/token')
  })

  it('renews once, and says when the service has forgotten the sign-in', async () => {
    const service = outsideService()
    const record = await signedIn(service)
    const next = await renewSignIn(record, null, service.fetch)
    expect(next.tokens?.access_token).not.toBe(record.tokens?.access_token)
    await expect(renewSignIn(record, null, service.fetch)).rejects.toBeInstanceOf(SignInLapsed)
  })

  it.each([
    ['words of its own beside a 200', () => json({ error: 'bad_refresh_token' })],
    ['another error', () => json({ error: 'invalid_token' }, 400)],
    ['no error that can be read', () => new Response('Unauthorized', { status: 401 })],
  ])('takes a refused renewal for the end of the sign-in, said with %s', async (_said, refusal) => {
    const service = outsideService()
    const record = await signedIn(service)
    service.answerFromNowOn('/token', refusal)
    await expect(renewSignIn(record, null, service.fetch)).rejects.toBeInstanceOf(SignInLapsed)
  })

  it.each([
    ['is broken', () => json({ error: 'invalid_grant' }, 503)],
    ['is asked too often', () => new Response('Slow down', { status: 429 })],
    ['says it may pass', () => json({ error: 'temporarily_unavailable' }, 400)],
  ])('keeps the sign-in while the service %s', async (_state, answer) => {
    const service = outsideService()
    const record = await signedIn(service)
    service.answerFromNowOn('/token', answer)
    await expect(renewSignIn(record, null, service.fetch)).rejects.not.toBeInstanceOf(SignInLapsed)
  })

  it('does not take an outage for the end of the sign-in', async () => {
    const service = outsideService()
    const record = await signedIn(service)
    service.breakDown(true)
    await expect(renewSignIn(record, null, service.fetch)).rejects.not.toBeInstanceOf(SignInLapsed)
  })

  it('tells the service to forget it', async () => {
    const service = outsideService()
    const record = await signedIn(service)
    await revokeSignIn(record, null, service.fetch)
    expect(service.revoked).toEqual([record.tokens?.refresh_token])
  })
})
