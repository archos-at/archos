'use client'

import { useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import type { Editor, JSONContent, Range } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { Building2, CalendarDays, FilePlus2, FileText, NotebookText } from 'lucide-react'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuGroup,
  TriggerMenuGroupLabel,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerDefinition,
  type TriggerMenuController,
} from '@/components/ui/trigger-menu'
import { documentHitHref } from '@/features/search'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { PageRef, PageView } from '@/lib/pages/page-wire'
import type { DocumentHit } from '@/lib/search/search-wire'
import { useMentionablePeople } from '../../hooks/use-mentionable-people'
import { useLinkSearch } from '../hooks/use-link-search'
import { blocksOffered, matchesBlock, placeBlocks, runBlock, type BlockHost } from '../lib/page-blocks'
import { pageTextAdapter } from '../lib/text-adapter'
import { BLOCK_ICONS } from './block-icons'

export type InsertAs = 'link' | 'card'

interface Choice {
  readonly id: string
  readonly icon: ReactNode
  readonly name: string
  readonly hint?: string
  readonly choose: (range: Range) => void
}

interface ChoiceGroup {
  readonly id: string
  readonly title: string
  readonly choices: readonly Choice[]
}

const MANY = 6
const PAGE_FILE = /\.(?:md|markdown)$/i
const ANY_CHARACTER = /[^\n\uFFFC]/u
const LONGEST = { spaces: 6, maxLength: 60, pattern: ANY_CHARACTER, filter: false } as const
const BLOCKS: TriggerDefinition = { char: '/', ...LONGEST }
const LINKS: TriggerDefinition[] = [
  { char: '@', ...LONGEST },
  { char: '[[', boundary: 'anywhere', ...LONGEST },
]
const NO_BLOCKS_IN = ['toggleSummary', 'tableCell', 'tableHeader']

function triggersAt({ state, isEditable }: Editor): 'none' | 'links' | 'all' {
  if (!isEditable) return 'none'
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth -= 1) if (NO_BLOCKS_IN.includes($from.node(depth).type.name)) return 'links'
  return 'all'
}

const TRIGGERS = { none: [], links: LINKS, all: [BLOCKS, ...LINKS] } satisfies Record<string, TriggerDefinition[]>

function Choices({ groups }: { groups: readonly ChoiceGroup[] }): JSX.Element {
  return (
    <>
      {groups
        .filter(({ choices }) => choices.length > 0)
        .map(({ id: group, title, choices }) => (
          <TriggerMenuGroup key={group}>
            <TriggerMenuGroupLabel>{title}</TriggerMenuGroupLabel>
            {choices.map(({ id, icon, name, hint, choose }) => (
              <TriggerMenuItem
                key={id}
                value={id}
                label={name}
                onSelect={(_value, details) => {
                  details.preventDefault()
                  choose({ from: details.match.start, to: details.match.end })
                }}
                data-attr="page-menu-choose"
                data-testid={`page-menu-${id}`}
              >
                <TriggerMenuItemIcon>{icon}</TriggerMenuItemIcon>
                <span className="min-w-0 truncate">{name}</span>
                {hint && <span className="text-muted-foreground ml-auto max-w-[50%] shrink-0 truncate pl-3 text-xs">{hint}</span>}
              </TriggerMenuItem>
            ))}
          </TriggerMenuGroup>
        ))}
    </>
  )
}

function BlockChoices({ editor, host, query }: { editor: Editor; host: BlockHost; query: string }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const groups = blocksOffered(host.projectId !== null, editor.isActive('columns')).map(
    ({ group, ids }): ChoiceGroup => ({
      id: group,
      title: t(`menu.groups.${group}`),
      choices: ids
        .filter((id) => matchesBlock(query, [t(`blocks.${id}.name`), t(`blocks.${id}.words`)]))
        .map((id) => {
          const Icon = BLOCK_ICONS[id]
          return { id, icon: <Icon aria-hidden />, name: t(`blocks.${id}.name`), hint: t(`blocks.${id}.hint`), choose: (range) => runBlock(id, editor, range, host) }
        }),
    })
  )
  return <Choices groups={groups} />
}

const titleOf = (hit: DocumentHit): string => (PAGE_FILE.test(hit.filename) ? hit.name.replace(PAGE_FILE, '') : (hit.title ?? hit.name))

const DAYS = [
  { id: 'today', ahead: 0 },
  { id: 'tomorrow', ahead: 1 },
] as const

const dayFromNow = (ahead: number): Date => {
  const day = new Date()
  day.setDate(day.getDate() + ahead)
  return day
}

function LinkChoices({
  editor,
  page,
  query: typed,
  people,
  insertAs,
  onCreate,
  onBusy,
}: {
  editor: Editor
  page: Pick<PageView, 'id' | 'projectId' | 'links' | 'linkedFrom' | 'parent'>
  query: string
  people: ReturnType<typeof useMentionablePeople>
  insertAs: InsertAs
  onCreate: (title: string, range: Range, as: InsertAs) => void
  onBusy: (busy: boolean) => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const query = typed.trim()
  const asCard = insertAs === 'card'
  const { documents, projects, isLoading } = useLinkSearch(query, page.projectId, MANY)
  const busy = isLoading || people.loading
  useEffect(() => {
    onBusy(busy)
    return () => onBusy(false)
  }, [busy, onBusy])

  const groups = useMemo((): ChoiceGroup[] => {
    const inline = (node: JSONContent) => (range: Range) => {
      editor
        .chain()
        .focus()
        .insertContentAt(range, [node, { type: 'text', text: ' ' }])
        .run()
    }
    const documentChoice = (id: string, title: string, href: string, isPage: boolean, hint?: string): Choice => ({
      id: `document-${id}`,
      icon: isPage ? <NotebookText aria-hidden /> : <FileText aria-hidden />,
      name: title,
      ...(hint ? { hint } : {}),
      choose: asCard
        ? (range) => placeBlocks(editor, range, [{ type: isPage ? 'pageCard' : 'fileCard', attrs: { href, label: title } }], 'after')
        : inline({ type: 'documentLink', attrs: { href, label: title } }),
    })
    const near: PageRef[] = query === '' ? [...(page.parent ? [page.parent] : []), ...page.linkedFrom, ...page.links] : []
    const seen = new Set([page.id])
    const nearby = near.filter(({ id }) => !seen.has(id) && seen.add(id)).slice(0, MANY)
    const documentGroup: ChoiceGroup = {
      id: 'pages',
      title: t('menu.pages'),
      choices: [
        ...nearby.map(({ id, title, href }) => documentChoice(id, title, href, true)),
        ...documents
          .filter(({ id }) => id !== page.id)
          .map((hit) => documentChoice(hit.id, titleOf(hit), documentHitHref({ id: hit.id, shelf: hit.shelf, projectId: hit.projectId }), PAGE_FILE.test(hit.filename), hit.projectName ?? undefined)),
        ...(query === '' || isLoading
          ? []
          : [{ id: 'create', icon: <FilePlus2 aria-hidden />, name: t('menu.createNamed', { title: query }), choose: (range: Range) => onCreate(query, range, insertAs) }]),
      ],
    }
    if (asCard) return [documentGroup]
    const spelled = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' })
    return [
      {
        id: 'people',
        title: t('menu.people'),
        choices: people.people
          .filter(({ name }) => matchesBlock(query, [name]))
          .slice(0, query === '' ? 4 : MANY)
          .map(({ userId, name, profilePictureUrl }) => ({
            id: `person-${userId}`,
            icon: <PersonAvatar person={{ userId, name, profilePictureUrl }} size="xs" />,
            name,
            choose: inline({ type: 'person', attrs: { user: userId, label: name } }),
          })),
      },
      {
        id: 'dates',
        title: t('menu.dates'),
        choices: DAYS.map(({ id, ahead }) => ({ id, name: t(`dates.${id}`), date: spelled.format(dayFromNow(ahead)) }))
          .filter(({ name, date }) => matchesBlock(query, [name, date]))
          .map(({ id, name, date }) => ({ id, icon: <CalendarDays aria-hidden />, name, hint: date, choose: inline({ type: 'text', text: date }) })),
      },
      documentGroup,
      {
        id: 'projects',
        title: t('menu.projects'),
        choices: projects.map(({ id, name }) => ({
          id: `project-${id}`,
          icon: <Building2 aria-hidden />,
          name,
          choose: inline({ type: 'text', text: name, marks: [{ type: 'link', attrs: { href: `/app/projects/${encodeURIComponent(id)}` } }] }),
        })),
      },
    ]
  }, [asCard, editor, insertAs, locale, onCreate, page, people.people, documents, isLoading, projects, query, t])

  return <Choices groups={groups} />
}

export function CaretMenu({
  editor,
  controller,
  host,
  page,
  insertAs,
  onCreate,
  onClosed,
}: {
  editor: Editor
  controller: TriggerMenuController
  host: BlockHost
  page: PageView
  insertAs: InsertAs
  onCreate: (title: string, range: Range, as: InsertAs) => void
  onClosed: () => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [adapter] = useState(() => pageTextAdapter(editor))
  const [busy, setBusy] = useState(false)
  const [mentions, setMentions] = useState(0)
  const people = useMentionablePeople(page.id, mentions)
  const place = useEditorState({ editor, selector: ({ editor: current }) => triggersAt(current) })
  return (
    <TriggerMenu
      editor={adapter}
      controller={controller}
      triggers={TRIGGERS[place]}
      status={busy ? 'loading' : 'idle'}
      onOpenChange={(open, { trigger }) => {
        if (!open) onClosed()
        else if (trigger !== BLOCKS.char) setMentions((count) => count + 1)
      }}
    >
      <TriggerMenuContent data-testid="page-caret-menu">
        {({ trigger, query }) => (
          <>
            <TriggerMenuList className="peer" aria-label={t(trigger === BLOCKS.char ? 'menu.blocks' : 'menu.links')}>
              {trigger === BLOCKS.char ? (
                <BlockChoices editor={editor} host={host} query={query} />
              ) : (
                <LinkChoices editor={editor} page={page} query={query} people={people} insertAs={insertAs} onCreate={onCreate} onBusy={setBusy} />
              )}
            </TriggerMenuList>
            {busy && <p className="text-muted-foreground hidden px-2.5 py-2 text-sm peer-empty:block">{t('menu.searching')}</p>}
            {trigger !== BLOCKS.char && <TriggerMenuEmpty>{query.trim() === '' ? t('filePicker.empty') : t('menu.empty')}</TriggerMenuEmpty>}
          </>
        )}
      </TriggerMenuContent>
      <TriggerMenuStatus>{({ open, count, loading }) => (open && !loading ? t('menu.count', { count }) : '')}</TriggerMenuStatus>
    </TriggerMenu>
  )
}
