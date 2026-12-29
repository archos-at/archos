import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BASE_KNOWLEDGE_ENTRIES, BASE_KNOWLEDGE_FOLDERS, BASE_KNOWLEDGE_TERRITORIES } from '@/app/dev/_fixtures/base-knowledge'
import { countByFolder, countEntries } from '@/lib/base-knowledge/office/listing'
import type { BaseKnowledgeFilters } from '../hooks/use-base-knowledge'
import { EntryList } from './entry-list'

const layout = vi.hoisted(() => ({ phone: false }))
vi.mock('@/features/documents/hooks/use-phone-layout', () => ({ usePhoneLayout: () => layout.phone }))

const TOPICS = BASE_KNOWLEDGE_FOLDERS.folders.map((folder) => ({ id: folder.id, name: folder.name }))

function renderList(
  onFilters = vi.fn(),
  onTopic = vi.fn(),
  { entries = BASE_KNOWLEDGE_ENTRIES, filters = {}, selected = [] }: { entries?: typeof BASE_KNOWLEDGE_ENTRIES; filters?: Partial<BaseKnowledgeFilters>; selected?: string[] } = {},
) {
  const onClearSelection = vi.fn()
  render(
    <I18nProvider initialLocale="de">
      <TooltipProvider>
        <EntryList
          list={{
            canManage: true,
            counts: countEntries(BASE_KNOWLEDGE_ENTRIES),
            territories: BASE_KNOWLEDGE_TERRITORIES,
            folderCounts: countByFolder(BASE_KNOWLEDGE_ENTRIES),
            entries,
            nextCursor: null,
          }}
          folders={BASE_KNOWLEDGE_FOLDERS}
          filters={{ folderId: null, attention: null, kind: null, search: '', ...filters }}
          onFilters={onFilters}
          onReset={vi.fn()}
          selected={new Set(selected)}
          onSelect={vi.fn()}
          onClearSelection={onClearSelection}
          onBulk={vi.fn()}
          onOpen={vi.fn()}
          loadingMore={false}
          onLoadMore={vi.fn()}
          topics={TOPICS}
          onTopic={onTopic}
        />
      </TooltipProvider>
    </I18nProvider>,
  )
  return Object.assign(onFilters, { onClearSelection })
}

const standOfRow = (designation: string) => {
  const row = screen.getAllByTestId('base-knowledge-row').find((candidate) => within(candidate).queryByText(designation))
  return within(row!).getByTestId('base-knowledge-status').textContent
}

describe('the norms list', () => {
  it('drops what is picked on Escape', async () => {
    const { onClearSelection } = renderList(vi.fn(), vi.fn(), { selected: [BASE_KNOWLEDGE_ENTRIES[0].id] })
    await userEvent.keyboard('{Escape}')
    expect(onClearSelection).toHaveBeenCalledTimes(1)
  })

  it('says that an open topic is empty, and offers a reset only where a filter hides something', () => {
    const topic = { folderId: TOPICS[0].id }
    renderList(undefined, undefined, { entries: [], filters: topic })
    expect(screen.getByText('In diesem Ordner liegt noch nichts.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Filter zurücksetzen' })).not.toBeInTheDocument()
    cleanup()
    renderList(undefined, undefined, { entries: [], filters: { ...topic, attention: 'proposed' } })
    expect(screen.getByRole('button', { name: 'Filter zurücksetzen' })).toBeInTheDocument()
  })

  it('offers the four filters of the Stand, each with its count', async () => {
    const onFilters = renderList()
    const pills = within(screen.getByTestId('base-knowledge-attention')).getAllByRole('button')
    expect(pills.map((pill) => pill.textContent)).toEqual(['Alle12', 'Zu bestätigen2', 'Neuere Ausgabe1', 'Prüfung fällig2'])
    await userEvent.click(pills[2])
    expect(onFilters).toHaveBeenCalledWith({ attention: 'newer_edition' })
  })

  it('shows the Stand from the platform’s editions, or from the last check', () => {
    renderList()
    expect(standOfRow('ÖNORM B 8115-2:2021')).toBe('Neuere Ausgabe')
    expect(standOfRow('ÖNORM B 3806:2023')).toBe('Aktuell')
    expect(standOfRow('ÖNORM B 1600:2017')).toBe('Geprüft am 02.10.2026')
    expect(standOfRow('Weisung Dachgeschoßausbau')).toBe('Prüfung fällig')
    expect(standOfRow('ÖNORM B 1300:2018')).toBe('Zu bestätigen')
    expect(standOfRow('ÖNORM B 3806:2005')).toBe('Abgelöst')
    expect(screen.queryByText('Zuletzt geprüft')).toBeNull()
  })

  it('keeps the table where it is when a selected row puts the selection bar in the filters’ place', () => {
    renderList()
    expect(screen.getByTestId('base-knowledge-attention').parentElement).toHaveClass('min-h-11')
    cleanup()
    renderList(undefined, undefined, { selected: [BASE_KNOWLEDGE_ENTRIES[0].id] })
    expect(screen.getByTestId('data-toolbar-selection')).toHaveClass('min-h-11')
  })
})
