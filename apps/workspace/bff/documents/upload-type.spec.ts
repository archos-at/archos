// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { assertUploadTypeAllowed } from './upload-type'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/documents/vlm-capability', () => ({ isVlmConfigured: vi.fn(async () => false) }))
vi.mock('./accepted-types', () => ({ acceptedTypesForFlags: vi.fn(() => ['.pdf', '.docx']) }))

const SESSION = {} as AuthorizedSession

describe('assertUploadTypeAllowed', () => {
  it.each(['Schnitt.dwg', 'Anfrage.EML', 'Baubeschreibung.doc'])('takes %s into a project, and nowhere else', async (name) => {
    await expect(assertUploadTypeAllowed(SESSION, name, 'project-1')).resolves.toBeUndefined()
    await expect(assertUploadTypeAllowed(SESSION, name)).rejects.toThrow('is not permitted')
  })

  it('refuses a program in a project too', async () => {
    await expect(assertUploadTypeAllowed(SESSION, 'setup.exe', 'project-1')).rejects.toThrow('".exe" is not permitted')
  })
})
