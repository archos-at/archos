'use client'

import { useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import type { Editor, JSONContent, Range } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { Building2, CalendarDays, FilePlus2, FileText } from 'lucide-react'
import { useAuth } from '@/adapters/auth'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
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
import { Arrival } from '@/components/motion/height-arrival'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { readsAsFileName } from '@/lib/documents/display-name'
import { localCalendarDay } from '@/lib/format'
import type { PageRef, PageView } from '@/lib/pages/page-wire'
import { isPageHit } from '@/lib/search/search-wire'
import type { DirectoryPerson } from '@/lib/sharing/types'
import { cn } from '@/lib/utils'
import { useMentionablePeople } from '../../hooks/use-mentionable-people'
import { useAwaitedEnter } from '../hooks/use-awaited-enter'
import { useLinkSearch } from '../hooks/use-link-search'
import { titleOfHit } from '../lib/link-address'
import { blocksOffered, matchesBlock, placeBlocks, runBlock, type BlockHost, type InsertAs } from '../lib/page-blocks'
import { withdrawMenu } from '../lib/offered-menu'
import { datesFor } from '../lib/page-dates'
import { pageTextAdapter } from '../lib/text-adapter'
import { BLOCK_ICONS } from './block-icons'
import { PageIcon } from './page-icon'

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
const FEW = 4
const ANY_CHARACTER = /[^\n\uFFFC]/u
const LONGEST = { spaces: 6, maxLength: 60, pattern: ANY_CHARACTER, filter: false } as const
const BLOCKS: TriggerDefinition = { char: '/', ...LONGEST }
const LINKS: TriggerDefinition[] = [
  { char: '@', ...LONGEST },
  { char: '[[', boundary: 'anywhere', ...LONGEST },
]
const CREATE = 'create'
const NO_BLOCKS_IN = ['toggleSummary', 'tableCell', 'tableHeader']

function holdsTextOnly({ state }: Editor): boolean {
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth -= 1) if (NO_BLOCKS_IN.includes($from.node(depth).type.name)) return true
  return false
}

const NO_TRIGGERS: TriggerDefinition[] = []
const TRIGGERS: TriggerDefinition[] = [BLOCKS, ...LINKS]

function Choices({ groups, areNamesShort = false }: { groups: readonly ChoiceGroup[]; areNamesShort?: boolean }): JSX.Element {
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
                {areNamesShort ? <span className="shrink-0 whitespace-nowrap">{name}</span> : <MiddleTruncate text={name} />}
                {hint && <span className={cn('text-muted-foreground ml-auto truncate pl-3 text-xs', areNamesShort ? 'min-w-0' : 'max-w-[40%] shrink-0')}>{hint}</span>}
              </TriggerMenuItem>
            ))}
          </TriggerMenuGroup>
        ))}
    </>
  )
}

function BlockChoices({ editor, host, query }: { editor: Editor; host: BlockHost; query: string }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const groups = blocksOffered({ inProject: host.projectId !== null, insideColumns: editor.isActive('columns'), inLineOnly: holdsTextOnly(editor) }).map(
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
  return <Choices groups={groups} areNamesShort />
}

function useNameable(others: readonly DirectoryPerson[]): { readonly others: readonly DirectoryPerson[]; readonly self: DirectoryPerson | null } {
  const { user } = useAuth()
  const { id, name, email = null, image = null } = user ?? {}
  const label = name ?? email
  return useMemo(() => ({ others: others.filter(({ userId }) => userId !== id), self: id && label ? { userId: id, name: label, email, profilePictureUrl: image } : null }), [others, id, label, email, image])
}

function LinkChoices({
  editor,
  page,
  trigger,
  query: typed,
  people,
  insertAs,
  onCreate,
  onBusy,
  onFailed,
}: {
  editor: Editor
  page: Pick<PageView, 'id' | 'scope' | 'projectId' | 'links' | 'linkedFrom' | 'parent'>
  trigger: string
  query: string
  people: ReturnType<typeof useMentionablePeople>
  insertAs: InsertAs
  onCreate: (title: string, range: Range, as: InsertAs) => void
  onBusy: (busy: boolean) => void
  onFailed: (failed: boolean) => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const query = typed.trim()
  const asCard = insertAs === 'card'
  const { documents, projects, isLoading, failed } = useLinkSearch(query, page.projectId, MANY, page.scope === 'personal')
  const { others, self } = useNameable(people.people)
  const busy = insertAs !== 'date' && (isLoading || people.loading)
  useEffect(() => {
    onBusy(busy)
    return () => onBusy(false)
  }, [busy, onBusy])
  useEffect(() => {
    onFailed(failed && !isLoading)
    return () => onFailed(false)
  }, [failed, isLoading, onFailed])

  const groups = useMemo((): ChoiceGroup[] => {
    const inline = (node: JSONContent) => (range: Range) => {
      editor
        .chain()
        .focus()
        .insertContentAt(range, [node, { type: 'text', text: ' ' }])
        .run()
    }
    const documentChoice = ({ id, title, href, icon }: PageRef, isPage: boolean, hint?: string): Choice => ({
      id: `document-${id}`,
      icon: isPage ? <PageIcon icon={icon} /> : <FileText aria-hidden />,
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
        ...nearby.map((one) => documentChoice(one, !readsAsFileName(one.title))),
        ...documents
          .filter((hit) => hit.id !== page.id && (!isLoading || matchesBlock(query, [titleOfHit(hit)])))
          .map((hit) => {
            const href = documentHitHref({ id: hit.id, shelf: hit.shelf, projectId: hit.projectId })
            return documentChoice({ id: hit.id, title: titleOfHit(hit), href, icon: hit.pageIcon ?? null }, isPageHit(hit), hit.projectName ?? undefined)
          }),
        ...(query === '' || busy
          ? []
          : [{ id: CREATE, icon: <FilePlus2 aria-hidden />, name: t('menu.createNamed', { title: query }), choose: (range: Range) => onCreate(query, range, insertAs) }]),
      ],
    }
    if (asCard) return [documentGroup]
    const dateGroup: ChoiceGroup = {
      id: 'dates',
      title: t('menu.dates'),
      choices: datesFor(query, locale, localCalendarDay()).map(({ day, name, hint, text }) => ({
        id: `date-${day}`,
        icon: <CalendarDays aria-hidden />,
        name,
        ...(hint ? { hint } : {}),
        choose: inline({ type: 'text', text }),
      })),
    }
    if (insertAs === 'date') return [dateGroup]
    const isNamed = ({ name }: DirectoryPerson): boolean => matchesBlock(query, [name])
    const itself = self && isNamed(self) ? [self] : []
    return [
      {
        id: 'people',
        title: t('menu.people'),
        choices: [...others.filter(isNamed).slice(0, (query === '' ? FEW : MANY) - itself.length), ...itself].map(({ userId, name, profilePictureUrl }) => ({
          id: `person-${userId}`,
          icon: <PersonAvatar person={{ userId, name, profilePictureUrl }} size="xs" />,
          name,
          ...(userId === self?.userId ? { hint: t('menu.you') } : {}),
          choose: inline({ type: 'person', attrs: { user: userId, label: name } }),
        })),
      },
      dateGroup,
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
  }, [asCard, busy, editor, insertAs, locale, onCreate, others, page, self, documents, isLoading, projects, query, t])

  const choices = groups.flatMap((group) => group.choices)
  const first = choices.find(({ id }) => id !== CREATE)
  useAwaitedEnter(editor, {
    isSearching: busy,
    hasChoices: choices.length > 0,
    takeFirst: () => {
      const to = editor.state.selection.from
      const from = to - trigger.length - typed.length
      const isStillAsked = from >= 0 && editor.state.doc.textBetween(from, to) === trigger + typed
      if (first && isStillAsked) first.choose({ from, to })
      return first !== undefined && isStillAsked
    },
  })

  return <Choices groups={groups} />
}

interface Asked {
  readonly trigger: string | null
  readonly query: string
  readonly insertAs: InsertAs
}

/** The menu forgets what it was asked before it has faded out; until then it keeps showing the answer. */
function LastAsked({ trigger, query, insertAs, children }: Asked & { children: (asked: Asked) => ReactNode }): ReactNode {
  const now = { trigger, query, insertAs }
  const [last, setLast] = useState<Asked>(now)
  if (trigger !== null && (trigger !== last.trigger || query !== last.query || insertAs !== last.insertAs)) setLast(now)
  return children(trigger === null ? last : now)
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
  const [failed, setFailed] = useState(false)
  const [mentions, setMentions] = useState(0)
  const people = useMentionablePeople(page.id, mentions)
  const isEditable = useEditorState({ editor, selector: ({ editor: current }) => current.isEditable })
  return (
    <TriggerMenu
      editor={adapter}
      controller={controller}
      triggers={isEditable ? TRIGGERS : NO_TRIGGERS}
      status={busy ? 'loading' : 'idle'}
      onOpenChange={(open, { trigger }) => {
        if (!open) {
          withdrawMenu(editor)
          onClosed()
        } else if (trigger !== BLOCKS.char) setMentions((count) => count + 1)
      }}
    >
      <TriggerMenuContent className="w-96 max-w-(--available-width)" data-testid="page-caret-menu">
        {({ trigger: now, query: typed }) => (
          <LastAsked trigger={now} query={typed} insertAs={insertAs}>
            {({ trigger, query, insertAs: as }) => (
              <>
                <TriggerMenuList className="peer" aria-label={t(trigger === BLOCKS.char ? 'menu.blocks' : 'menu.links')}>
                  {trigger === BLOCKS.char ? (
                    <BlockChoices editor={editor} host={host} query={query} />
                  ) : (
                    <LinkChoices editor={editor} page={page} trigger={trigger ?? ''} query={query} people={people} insertAs={as} onCreate={onCreate} onBusy={setBusy} onFailed={setFailed} />
                  )}
                </TriggerMenuList>
                {busy && <p className="text-muted-foreground hidden px-2.5 py-2 text-sm peer-empty:block">{t('menu.searching')}</p>}
                <Arrival>{failed && <p role="alert" className="text-muted-foreground px-2.5 py-2 text-sm">{t('picker.failed')}</p>}</Arrival>
                {trigger !== BLOCKS.char && !failed && <TriggerMenuEmpty>{t(as === 'date' ? 'menu.dateExamples' : query.trim() === '' ? 'filePicker.empty' : 'menu.empty')}</TriggerMenuEmpty>}
              </>
            )}
          </LastAsked>
        )}
      </TriggerMenuContent>
      <TriggerMenuStatus>{({ open, count, loading }) => (open && !loading ? t('menu.count', { count }) : '')}</TriggerMenuStatus>
    </TriggerMenu>
  )
}
