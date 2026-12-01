import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { PlatformSkillItem } from '@/adapters/api/skills-client'
import { PlatformAccessProvider } from '@/features/platform/platform-access'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { PlatformSkillCatalog } from './platform-skill-catalog'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/' }))

const toastError = vi.fn()
vi.mock('sonner', () => ({
  toast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn() },
}))

const client = vi.hoisted(() => ({
  listPlatformSkills: vi.fn(),
  listPlatformSkillCategories: vi.fn(),
  updatePlatformSkill: vi.fn(),
  deletePlatformSkill: vi.fn(),
  createPlatformSkill: vi.fn(),
  createPlatformSkillCategory: vi.fn(),
  updatePlatformSkillCategory: vi.fn(),
  deletePlatformSkillCategory: vi.fn(),
  importPlatformSkill: vi.fn(),
}))
vi.mock('@/adapters/api/skills-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/adapters/api/skills-client')>()),
  ...client,
}))
const { SkillApiError } = await vi.importActual<typeof import('@/adapters/api/skills-client')>(
  '@/adapters/api/skills-client'
)

vi.mock('@/features/skills/components/skill-category-manager', () => ({
  SkillCategoryManager: ({ onChanged }: { onChanged: () => void }) => (
    <button type="button" onClick={onChanged}>
      simulate category change
    </button>
  ),
}))

const skill = (overrides: Partial<PlatformSkillItem>): PlatformSkillItem => ({
  id: 'ps-1',
  name: 'oib-fire-check',
  description: 'Checks fire safety.',
  body: 'body',
  metadata: {},
  published: true,
  delivery: 'offer',
  fileCount: 1,
  categoryId: null,
  createdAt: '2026-08-01T09:00:00Z',
  updatedAt: '2026-08-01T09:00:00Z',
  ...overrides,
})

describe('PlatformSkillCatalog', () => {
  beforeEach(() => {
    for (const fn of Object.values(client)) fn.mockReset()
    toastError.mockReset()
    push.mockReset()
    client.listPlatformSkills.mockResolvedValue([
      skill({}),
      skill({ id: 'ps-2', name: 'energy-check', published: false, delivery: 'always', fileCount: 3 }),
    ])
    client.listPlatformSkillCategories.mockResolvedValue([])
  })

  test('publishing a draft asks first; withdrawing does not', async () => {
    client.updatePlatformSkill.mockResolvedValue(skill({}))
    render(<PlatformSkillCatalog />)

    await userEvent.click(await screen.findByRole('switch', { name: /energy-check/ }))
    expect(client.updatePlatformSkill).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    expect(client.updatePlatformSkill).toHaveBeenCalledWith('ps-2', { published: true })

    await userEvent.click(screen.getByRole('switch', { name: /oib-fire-check/ }))
    expect(client.updatePlatformSkill).toHaveBeenCalledWith('ps-1', { published: false })
  })

  test('a failed delete says so (not "could not save") and keeps the confirm open', async () => {
    let reject: (reason: Error) => void = () => undefined
    client.deletePlatformSkill.mockReturnValue(new Promise((_, r) => (reject = r)))
    render(<PlatformSkillCatalog />)

    await userEvent.click(await screen.findByRole('button', { name: 'Delete “oib-fire-check”' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete skill' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true')

    reject(new Error('500'))
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Could not delete the curated skill.')
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('platform-skill-oib-fire-check')).toBeInTheDocument()
  })

  test('a reload after a save keeps the rows instead of flashing skeletons', async () => {
    render(<PlatformSkillCatalog />)
    await screen.findByTestId('platform-skill-oib-fire-check')

    client.listPlatformSkills.mockReturnValue(new Promise(() => undefined))
    await userEvent.click(screen.getByRole('button', { name: 'simulate category change' }))

    expect(screen.getByTestId('section-refreshing')).toBeInTheDocument()
    expect(screen.queryByTestId('section-loading')).toBeNull()
    expect(screen.getByTestId('platform-skill-oib-fire-check')).toBeInTheDocument()
  })

  test('read-only staff see the catalogue with no write control', async () => {
    render(
      <PlatformAccessProvider permissions={[PLATFORM_PERMISSIONS.settingsView]}>
        <PlatformSkillCatalog />
      </PlatformAccessProvider>
    )
    const row = await screen.findByTestId('platform-skill-oib-fire-check')
    expect(within(row).getByRole('switch')).toBeDisabled()
    expect(within(row).queryByRole('button')).toBeNull()
    expect(screen.queryByRole('button', { name: 'New curated skill' })).toBeNull()
  })

  test('each row links to its page and shows its delivery and file count', async () => {
    render(<PlatformSkillCatalog />)
    const row = await screen.findByTestId('platform-skill-energy-check')
    expect(within(row).getByRole('link', { name: 'Open “energy-check”' })).toHaveAttribute(
      'href',
      '/app/platform/skills/ps-2'
    )
    expect(within(row).getByText('Always')).toBeInTheDocument()
    expect(within(row).getByTestId('platform-skill-file-count')).toHaveTextContent('3 files')
    expect(within(screen.getByTestId('platform-skill-oib-fire-check')).queryByText('Always')).toBeNull()
  })

  test('New creates a draft with a starter SKILL.md and opens its page', async () => {
    client.createPlatformSkill.mockResolvedValue(skill({ id: 'ps-9', name: 'site-visit' }))
    render(<PlatformSkillCatalog />)
    await userEvent.click(await screen.findByRole('button', { name: 'New curated skill' }))
    const dialog = await screen.findByTestId('platform-skill-create')
    await userEvent.type(within(dialog).getByLabelText('Name'), 'site-visit')
    await userEvent.type(within(dialog).getByLabelText('Description'), 'Plans a site visit.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create draft' }))

    expect(client.createPlatformSkill).toHaveBeenCalledWith({
      name: 'site-visit',
      description: 'Plans a site visit.',
      body: expect.stringContaining('# site-visit'),
    })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/app/platform/skills/ps-9'))
  })

  test('Import zip creates a draft; a name that exists asks before replacing', async () => {
    client.importPlatformSkill
      .mockRejectedValueOnce(new SkillApiError('409', 409, 'CONFLICT', 'exists'))
      .mockResolvedValueOnce(skill({ id: 'ps-1' }))
    render(<PlatformSkillCatalog />)
    await screen.findByTestId('platform-skill-oib-fire-check')

    const zip = new File([new Uint8Array([80, 75, 5, 6])], 'oib-fire-check.zip', { type: 'application/zip' })
    await userEvent.upload(screen.getByTestId('platform-skill-zip-input'), zip)
    await waitFor(() => expect(client.importPlatformSkill).toHaveBeenCalledWith({ zipBase64: 'UEsFBg==' }))
    expect(push).not.toHaveBeenCalled()

    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace its files' }))
    expect(client.importPlatformSkill).toHaveBeenLastCalledWith({ zipBase64: 'UEsFBg==', replace: true })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/app/platform/skills/ps-1'))
  })
})
