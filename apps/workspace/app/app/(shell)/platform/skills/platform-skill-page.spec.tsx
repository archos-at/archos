import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { strToU8, zipSync } from 'fflate'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { PlatformSkillDetail } from '@/adapters/api/skills-client'
import { PlatformAccessProvider } from '@/features/platform/platform-access'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { PlatformSkillPage } from './platform-skill-page'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/' }))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }))

const client = vi.hoisted(() => ({
  getPlatformSkill: vi.fn(),
  putPlatformSkillFiles: vi.fn(),
  updatePlatformSkill: vi.fn(),
  listPlatformSkillCategories: vi.fn(),
}))
vi.mock('@/adapters/api/skills-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/adapters/api/skills-client')>()),
  ...client,
}))
const { SkillApiError } = await vi.importActual<typeof import('@/adapters/api/skills-client')>(
  '@/adapters/api/skills-client'
)

const SKILL_MD = '---\nname: fire-check\ndescription: Checks fire safety.\n---\n\nRead [the table](references/table.md).'

const detail = (overrides: Partial<PlatformSkillDetail> = {}): PlatformSkillDetail => ({
  id: 'ps-1',
  name: 'fire-check',
  description: 'Checks fire safety.',
  body: 'Read the table.',
  metadata: {},
  published: false,
  delivery: 'offer',
  revision: 'rev-1',
  categoryId: null,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
  files: [
    { path: 'SKILL.md', size: 80, sha256: 'a', isText: true, text: SKILL_MD },
    { path: 'references/table.md', size: 7, sha256: 'b', isText: true, text: '| a |' },
    { path: 'assets/logo.png', size: 2048, sha256: 'c', isText: false, base64: 'AAEC' },
  ],
  ...overrides,
})

const editor = () => screen.findByRole('textbox', { name: 'Contents of SKILL.md' })

async function editSkillMd(text: string) {
  fireEvent.change(await editor(), { target: { value: text } })
}

describe('PlatformSkillPage', () => {
  beforeEach(() => {
    for (const fn of Object.values(client)) fn.mockReset()
    push.mockReset()
    client.getPlatformSkill.mockResolvedValue(detail())
    client.listPlatformSkillCategories.mockResolvedValue([])
  })

  test('opens SKILL.md, shows the folder as a tree and a binary file as a panel', async () => {
    render(<PlatformSkillPage skillId="ps-1" />)
    expect(await editor()).toHaveValue(SKILL_MD)
    const tree = screen.getByTestId('skill-folder-tree')
    expect(within(tree).getByText('references/')).toBeInTheDocument()
    expect(within(tree).getByText('assets/')).toBeInTheDocument()

    await userEvent.click(screen.getByTestId('skill-file-open-assets/logo.png'))
    const panel = screen.getByTestId('skill-binary-file')
    expect(panel).toHaveTextContent('2.0 KiB')
    expect(within(panel).getByRole('button', { name: 'Download' })).toBeInTheDocument()
  })

  test('Save sends the whole folder with the revision it was read at', async () => {
    client.putPlatformSkillFiles.mockResolvedValue({ ...detail(), revision: 'rev-2' })
    render(<PlatformSkillPage skillId="ps-1" />)
    const save = await screen.findByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()

    await editSkillMd(`${SKILL_MD}\nMore.`)
    expect(screen.getByTestId('skill-unsaved')).toBeInTheDocument()
    await userEvent.click(save)

    expect(client.putPlatformSkillFiles).toHaveBeenCalledWith('ps-1', {
      revision: 'rev-1',
      files: [
        { path: 'SKILL.md', text: `${SKILL_MD}\nMore.` },
        { path: 'assets/logo.png', base64: 'AAEC' },
        { path: 'references/table.md', text: '| a |' },
      ],
    })
    await waitFor(() => expect(screen.queryByTestId('skill-unsaved')).toBeNull())

    await editSkillMd(SKILL_MD)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(client.putPlatformSkillFiles).toHaveBeenLastCalledWith('ps-1', expect.objectContaining({ revision: 'rev-2' }))
  })

  test('a stale revision says someone else saved and reloads on request', async () => {
    client.putPlatformSkillFiles.mockRejectedValue(
      new SkillApiError('409', 409, 'CONFLICT', 'The skill changed since you read it.', { revision: 'rev-9' })
    )
    render(<PlatformSkillPage skillId="ps-1" />)
    await editSkillMd('changed')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    const stale = await screen.findByTestId('skill-stale')
    expect(stale).toHaveTextContent('Someone else saved this skill')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

    client.getPlatformSkill.mockResolvedValue(detail({ revision: 'rev-9' }))
    await userEvent.click(within(stale).getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(client.getPlatformSkill).toHaveBeenCalledTimes(2))
    expect(await editor()).toHaveValue(SKILL_MD)
    expect(screen.queryByTestId('skill-stale')).toBeNull()
  })

  test('validator problems show next to the file they concern, and folder-wide ones above', async () => {
    client.putPlatformSkillFiles.mockRejectedValue(
      new SkillApiError('422', 422, 'UNPROCESSABLE', 'invalid', {
        problems: [
          { path: 'references/table.md', message: 'Link it from SKILL.md.' },
          { path: '', message: 'A skill is at most 2 MiB.' },
        ],
      })
    )
    render(<PlatformSkillPage skillId="ps-1" />)
    await editSkillMd('changed')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByTestId('skill-invalid')).toHaveTextContent('2 problems')
    expect(screen.getByTestId('skill-folder-problems')).toHaveTextContent('A skill is at most 2 MiB.')
    const row = screen.getByTestId('skill-file-references/table.md')
    expect(within(row).getByLabelText('This file has problems')).toBeInTheDocument()

    await userEvent.click(screen.getByTestId('skill-file-open-references/table.md'))
    expect(screen.getByTestId('skill-file-problems')).toHaveTextContent('Link it from SKILL.md.')
  })

  test('adds, renames and deletes files in the draft until Save', async () => {
    client.putPlatformSkillFiles.mockResolvedValue(detail())
    render(<PlatformSkillPage skillId="ps-1" />)
    await editor()

    await userEvent.click(screen.getByTestId('skill-folder-add-references'))
    const add = screen.getByTestId('skill-path-dialog')
    await userEvent.type(within(add).getByLabelText('Path'), 'notes.md')
    await userEvent.click(within(add).getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('textbox', { name: 'Contents of references/notes.md' })).toHaveValue('')

    await userEvent.click(screen.getByTestId('skill-file-actions-references/table.md'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }))
    const rename = await screen.findByTestId('skill-path-dialog')
    const path = within(rename).getByLabelText('Path')
    await userEvent.clear(path)
    await userEvent.type(path, 'references/limits.md')
    await userEvent.click(within(rename).getByRole('button', { name: 'Rename' }))

    await userEvent.click(screen.getByTestId('skill-file-actions-assets/logo.png'))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete file' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete file' }))

    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(client.putPlatformSkillFiles.mock.calls[0]?.[1].files.map(({ path }: { path: string }) => path)).toEqual([
      'SKILL.md',
      'references/limits.md',
      'references/notes.md',
    ])
  })

  test('Import zip loads the zip into the editor as unsaved changes that Save sends', async () => {
    client.putPlatformSkillFiles.mockResolvedValue(detail())
    render(<PlatformSkillPage skillId="ps-1" />)
    await editor()

    const zip = zipSync({ 'fire-check/SKILL.md': strToU8('from the zip'), 'fire-check/scripts/run.mjs': strToU8('1') })
    await userEvent.upload(screen.getByTestId('skill-zip-input'), new File([zip], 'fire-check.zip', { type: 'application/zip' }))

    expect(await editor()).toHaveValue('from the zip')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(client.putPlatformSkillFiles).toHaveBeenCalledWith('ps-1', {
      revision: 'rev-1',
      files: [
        { path: 'SKILL.md', text: 'from the zip' },
        { path: 'scripts/run.mjs', text: '1' },
      ],
    })
  })

  test('Export downloads the saved folder as a zip', async () => {
    render(<PlatformSkillPage skillId="ps-1" />)
    const link = await screen.findByRole('link', { name: /Export zip/ })
    expect(link).toHaveAttribute('href', '/api/platform/skills/ps-1/export')
    expect(link).toHaveAttribute('download')
  })

  test('always delivery is asked first and explained in one line', async () => {
    client.updatePlatformSkill.mockResolvedValue({ ...detail(), delivery: 'always' })
    render(<PlatformSkillPage skillId="ps-1" />)
    await editor()
    expect(screen.getByTestId('skill-delivery-hint')).toHaveTextContent('each one decides')

    await userEvent.click(screen.getByRole('radio', { name: 'Always' }))
    expect(client.updatePlatformSkill).not.toHaveBeenCalled()
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Always deliver' }))
    expect(client.updatePlatformSkill).toHaveBeenCalledWith('ps-1', { delivery: 'always' })
    await waitFor(() => expect(screen.getByTestId('skill-delivery-hint')).toHaveTextContent('no office can switch it off'))
  })

  test('leaving with unsaved changes asks first', async () => {
    render(<PlatformSkillPage skillId="ps-1" />)
    await editSkillMd('changed')
    await userEvent.click(screen.getByRole('link', { name: 'Skills' }))
    expect(push).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByTestId('unsaved-edit-confirm'))
    expect(push).toHaveBeenCalledWith('/app/platform/skills')
  })

  test('read-only staff read the folder with no write control', async () => {
    render(
      <PlatformAccessProvider permissions={[PLATFORM_PERMISSIONS.settingsView]}>
        <PlatformSkillPage skillId="ps-1" />
      </PlatformAccessProvider>
    )
    expect(await editor()).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Import zip' })).toBeNull()
    expect(screen.getByRole('link', { name: /Export zip/ })).toBeInTheDocument()
  })
})
