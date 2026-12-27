/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('@/lib/documents/access', () => ({
  getAccessibleDocument: vi.fn(async (_session: unknown, id: string) => ({ id, scope: id }) as Document),
}))

import { requireWritableDocument } from './annotation-access'

const session = { organizationId: 'org-1', userId: 'user-1' } as AuthorizedSession

describe('which documents carry Anmerkungen', () => {
  it.each(['project', 'office_shelf', 'session', 'personal'])('every one its reader may write, on %s too', async (scope) => {
    await expect(requireWritableDocument(session, scope)).resolves.toMatchObject({ scope })
  })
})
