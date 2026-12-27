/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const resolveDesignSystem = vi.fn()
vi.mock('@/lib/document-design/resolve', () => ({ resolveDesignSystem: (...args: unknown[]) => resolveDesignSystem(...args) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))

const { RUN_DESIGN_ROOT, designForRun } = await import('./script-run-design')

const principal = { session: { organizationId: 'o1', userId: 'u1' }, projectId: 'p1' } as never

const text = (value: string) => Buffer.from(value).toString('base64')

const served = {
  name: 'Büro Berger',
  scope: 'organization',
  revision: 'a'.repeat(64),
  files: [
    { path: 'design.json', base64: text('{}') },
    { path: 'fonts/GeneralSans-Regular.ttf', base64: text('ttf-bytes') },
  ],
}

beforeEach(() => {
  resolveDesignSystem.mockReset()
})

describe('the design system a script-run mounts', () => {
  it('mounts the office’s design system, fonts included, under /workspace/design/, from the one resolver the agent host reads', async () => {
    resolveDesignSystem.mockResolvedValue(served)
    const mounted = await designForRun(principal, 1024)

    expect(resolveDesignSystem).toHaveBeenCalledWith({ organizationId: 'o1', projectId: 'p1' })
    expect(RUN_DESIGN_ROOT).toBe('/workspace/design/')
    expect(mounted.files.map((file) => file.path)).toEqual(['/workspace/design/design.json', '/workspace/design/fonts/GeneralSans-Regular.ttf'])
    expect(mounted).toMatchObject({ name: 'Büro Berger', revision: served.revision, leftOut: null })
  })

  it('says why it is left out when it does not fit beside the run’s other inputs', async () => {
    resolveDesignSystem.mockResolvedValue(served)
    const mounted = await designForRun(principal, 4)

    expect(mounted.files).toEqual([])
    expect(mounted.leftOut).toContain('do not fit')
  })

  it('says why it is left out when it could not be read, and still lets the run go', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    resolveDesignSystem.mockRejectedValue(new Error('db down'))
    const mounted = await designForRun(principal, 1024)

    expect(mounted.files).toEqual([])
    expect(mounted.leftOut).toBe('the design system could not be read')
  })
})
