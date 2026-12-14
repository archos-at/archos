/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { langfuseApiConfig, langfuseTraceUrl, langfuseUiConfig } from './config'

const TRACE = '6135ac80f26d5f7dab0f1633fe313293'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('langfuseApiConfig', () => {
  it('needs both keys and the host', () => {
    vi.stubEnv('LANGFUSE_PUBLIC_KEY', 'pk-lf-1')
    vi.stubEnv('LANGFUSE_SECRET_KEY', 'sk-lf-1')
    vi.stubEnv('LANGFUSE_HOST', 'http://langfuse-web:3000/')

    expect(langfuseApiConfig()).toEqual({
      publicKey: 'pk-lf-1',
      secretKey: 'sk-lf-1',
      baseUrl: 'http://langfuse-web:3000',
    })
  })

  it('is null with keys but no host, rather than defaulting to Langfuse Cloud', () => {
    vi.stubEnv('LANGFUSE_PUBLIC_KEY', 'pk-lf-1')
    vi.stubEnv('LANGFUSE_SECRET_KEY', 'sk-lf-1')
    vi.stubEnv('LANGFUSE_HOST', '')
    expect(langfuseApiConfig()).toBeNull()
  })

  it('is null without keys', () => {
    vi.stubEnv('LANGFUSE_PUBLIC_KEY', '')
    vi.stubEnv('LANGFUSE_SECRET_KEY', 'sk-lf-1')
    vi.stubEnv('LANGFUSE_HOST', 'http://langfuse-web:3000')
    expect(langfuseApiConfig()).toBeNull()
  })
})

describe('trace and project URLs', () => {
  const ui = { publicUrl: 'https://langfuse.example.at', projectId: 'grid' }

  it('reads the UI from the environment, trailing slash and all', () => {
    vi.stubEnv('LANGFUSE_PUBLIC_URL', 'https://langfuse.example.at//')
    vi.stubEnv('LANGFUSE_PROJECT_ID', 'grid')
    expect(langfuseUiConfig()).toEqual(ui)
    expect(langfuseTraceUrl(TRACE)).toBe(`https://langfuse.example.at/project/grid/traces/${TRACE}`)

    vi.stubEnv('LANGFUSE_PROJECT_ID', '')
    expect(langfuseUiConfig()).toBeNull()
  })
})
