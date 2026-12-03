/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const findUserPreferences = vi.fn()
vi.mock('./repository', () => ({ findUserPreferences: (...args: unknown[]) => findUserPreferences(...args) }))

const findOrganization = vi.fn()
vi.mock('@/lib/organizations/repository', () => ({
  findOrganization: (...args: unknown[]) => findOrganization(...args),
}))

const { personLocale } = await import('./person-locale')

beforeEach(() => {
  vi.clearAllMocks()
  findUserPreferences.mockResolvedValue(null)
  findOrganization.mockResolvedValue(null)
})

describe('personLocale: the language text written for a person nobody watches is in', () => {
  const person = { userId: 'user_2', organizationId: 'org_2' }

  it('is the person’s own choice first', async () => {
    findUserPreferences.mockResolvedValue({ locale: 'en' })
    findOrganization.mockResolvedValue({ defaultLocale: 'de' })
    await expect(personLocale(person)).resolves.toBe('en')
    expect(findUserPreferences).toHaveBeenCalledWith('user_2', 'org_2')
  })

  it('is the office’s default when the person chose none', async () => {
    findOrganization.mockResolvedValue({ defaultLocale: 'en' })
    await expect(personLocale(person)).resolves.toBe('en')
  })

  it('is German when neither chose, and when the lookups fail', async () => {
    await expect(personLocale(person)).resolves.toBe('de')
    findUserPreferences.mockRejectedValue(new Error('down'))
    findOrganization.mockRejectedValue(new Error('down'))
    await expect(personLocale(person)).resolves.toBe('de')
  })
})
