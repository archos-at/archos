'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Building2, Cable, CircleHelp, FolderKanban, LogOut, Moon, NotebookText, Plus, SquarePen, Sun, UserRound } from 'lucide-react'

import { useAuth } from '@/adapters/auth/use-auth'
import { CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { DialogClose } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { GlyphSwap } from '@/components/motion/swap'
import { TextSwap } from '@/components/motion/text-swap'
import { useLayoutStore } from '@/features/layout/store'
import {
  PALETTE_ALL_RESULTS_VALUE,
  PALETTE_LATE_ANSWER_MS,
  PALETTE_LATE_HOLD_MS,
  PALETTE_RETRY_VALUE,
  PALETTE_SUGGESTION_VALUE,
  PaletteKinds,
  PaletteRecentOpened,
  PaletteSearchResults,
  PaletteSearchStatus,
  paletteHitHref,
  paletteHits,
  paletteHitValue,
  paletteKindQuery,
  openedOwner,
  isPaletteHitValue,
  searchPageHref,
  withSearchOrigin,
  usePaletteSearch,
  useRecentOpened,
  useRememberOpenedDocument,
  UnderstoodChips,
  type PaletteKind,
} from '@/features/search'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useNewPageOffer } from '@/hooks/use-new-page-offer'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import { useTranslations } from '@/i18n'
import { OWN_CONNECTORS_PAGE } from '@/lib/connectors/pages'
import { goToLinkedMessage } from '@/shared/utils/message-link'
import { cn } from '@/lib/utils'
import { askHref } from '@/shared/navigation/ask-href'
import { HELP_PATH } from '@/lib/features/help-paths'
import { cadCopy } from '@/i18n/namespaces/cad'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { commonCopy } from '@/i18n/namespaces/common'
import { navCopy } from '@/i18n/namespaces/nav'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { searchCopy } from '@/i18n/namespaces/search'
import { shortcutsCopy } from '@/i18n/namespaces/shortcuts'
import { CAD_PLACES, MENU_ENTRY_OF, menuCadPlaces } from './cad-places'
import { useCadWayIn } from './cad-way-in'
import { useInsideProgram } from './inside-program'
import { ShortcutKeys } from './shortcut-keys'
import { LEADER_KEY, MOD, type JumpTarget } from './shortcuts'
import { NEW_PROJECT_PATH, PROJECT_OVERVIEW_PATH } from './landing'
import { openOverviewFor } from './project-overview-entry'
import { useShellOverlays } from './shell-overlays'

const PALETTE_ITEM_CLASS = 'pointer-coarse:min-h-11 pointer-coarse:text-[15px]'

const DESKTOP_PALETTE_CLASS = 'md:top-[15%] md:max-w-2xl! md:flex md:flex-col'
const SEARCHING_PALETTE_CLASS = 'md:h-[min(calc(60dvh+8rem),40rem)]'

const PHONE_PALETTE_CLASS = [
  'max-md:inset-x-0! max-md:top-0! max-md:bottom-auto! max-md:left-0! max-md:translate-x-0! max-md:translate-y-0!',
  'max-md:h-[var(--visual-viewport-bottom,100dvh)]! max-md:max-h-none! max-md:w-full! max-md:max-w-none!',
  'max-md:flex! max-md:flex-col max-md:rounded-none! max-md:border-0! max-md:pt-[env(safe-area-inset-top)]',
  'max-md:data-[state=open]:zoom-in-100 max-md:data-[state=closed]:zoom-out-100',
].join(' ')

/** The panel covers what is under it at once and only its content fades in, and leaving it goes without its content: two texts in one place read as one garbled text. */
const PHONE_PALETTE_FADES = 'max-md:data-[state=open]:fade-in-100 max-md:[&>[data-slot=command]]:animate-arrive max-md:data-[state=closed]:[&>[data-slot=command]]:opacity-0 motion-reduce:[&>[data-slot=command]]:animate-none'

const OFFICE_AND_OWN = { scope: 'office_and_own' } as const

function JumpShortcut({ jumpKey }: { jumpKey: string }) {
  return (
    <CommandShortcut className="pointer-coarse:hidden">
      <ShortcutKeys
        segments={[
          { kind: 'chord', caps: [LEADER_KEY.toUpperCase()] },
          { kind: 'then' },
          { kind: 'chord', caps: [jumpKey.toUpperCase()] },
        ]}
      />
    </CommandShortcut>
  )
}

export interface CommandPaletteProps {
  open: boolean
  instant?: boolean
  onOpenChange: (open: boolean) => void
  authRequired: boolean
  showConnectors?: boolean
  destinations?: readonly JumpTarget[]
  projectId?: string | null
}

const GENERAL_KEYS = ['p', 'o']
const NEXT_PLACES = ['c', 'f', 'j', 'i', 'a']
const OFFERED_UNASKED = ['new-page', 'new-project', 'all-projects']
const DESTINATION_MIN_CHARS = 2
const NOT_INSIDE_PROGRAM = ['new-project', 'organization', 'profile', 'connectors']

function beginsAWord(label: string, words: string): boolean {
  return ` ${label.toLowerCase()}`.includes(` ${words.toLowerCase()}`)
}

function namesWholeWords(label: string, words: string): boolean {
  return words !== '' && ` ${label.toLowerCase()} `.includes(` ${words.toLowerCase()} `)
}

interface PaletteEntry {
  key: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  run: () => void
  jump?: string
  changesSomething?: boolean
  staysOpen?: boolean
  busyLabel?: string
  attr?: string
}

const entryValue = (entry: Pick<PaletteEntry, 'key'>): string => `entry-${entry.key}`

const ASK_KEY = 'ask'
const PALETTE_ASK_VALUE = entryValue({ key: ASK_KEY })

/** What the palette selected by itself, which a better answer may take over. */
const selectedByPalette = (value: string): boolean => value === PALETTE_ALL_RESULTS_VALUE || value === PALETTE_ASK_VALUE || isPaletteHitValue(value)

export function CommandPalette({ open, instant = true, onOpenChange, authRequired, showConnectors = false, destinations = [], projectId = null }: CommandPaletteProps) {
  const router = useRouter()
  const tNav = useTranslations(navCopy)
  const cadWayIn = useCadWayIn()
  const tCad = useTranslations(cadCopy)
  const tCollab = useTranslations(collaborationCopy)
  const theme = useLayoutStore((s) => s.theme)
  const setTheme = useLayoutStore((s) => s.setTheme)
  const t = useTranslations(shortcutsCopy, 'palette')
  const tSearch = useTranslations(searchCopy)
  const tCommon = useTranslations(commonCopy)
  const tPages = useTranslations(pagesCopy)

  const [query, setQuery] = React.useState('')
  const [kind, setKind] = React.useState<PaletteKind>('all')
  React.useEffect(() => {
    if (open) return
    setQuery('')
    setKind('all')
  }, [open])
  const words = query.trim()

  const asked = React.useMemo(() => paletteKindQuery(kind), [kind])
  const search = usePaletteSearch(query, OFFICE_AND_OWN, open, { ...asked, currentOnly: true, nearProjectId: projectId })
  const { user, organizationId, signOut } = useAuth()
  const owner = user?.id ? openedOwner(organizationId, user.id) : null
  const recent = useRecentOpened(open, owner)
  useRememberOpenedDocument(owner)
  const field = React.useRef<HTMLInputElement>(null)
  const chooseKind = React.useCallback((next: PaletteKind) => {
    setKind(next)
    field.current?.focus()
  }, [])

  useBackCloses(open, () => onOpenChange(false))
  const setDrawerOpen = useShellOverlays((state) => state.setMenuOpen)
  const closeForChoice = React.useCallback(() => {
    onOpenChange(false)
    setDrawerOpen(false)
  }, [onOpenChange, setDrawerOpen])
  const runCommand = React.useCallback(
    (action: () => void) => {
      closeForChoice()
      action()
    },
    [closeForChoice],
  )
  const toggleTheme = React.useCallback(() => {
    const prefersDark = typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
    const isDark = theme === 'dark' || (theme === 'system' && prefersDark)
    setTheme(isDark ? 'light' : 'dark')
  }, [theme, setTheme])
  const inside = useInsideProgram()
  const offeredPage = useNewPageOffer()
  const newPage = inside ? null : offeredPage
  const [leavesForPage, setLeavesForPage] = React.useState(false)
  React.useEffect(() => {
    if (open) setLeavesForPage(false)
  }, [open])
  const openNewPage = async (title?: string): Promise<void> => {
    if (!(await newPage?.create({ title }))) return
    setLeavesForPage(true)
    closeForChoice()
  }
  const everywhere: PaletteEntry[] = [
    ...(newPage
      ? [
          {
            key: 'new-page',
            label: tPages('create'),
            icon: NotebookText,
            run: () => void openNewPage(),
            changesSomething: true,
            staysOpen: true,
            busyLabel: newPage.creating ? tPages('creating') : undefined,
            attr: 'palette-new-page',
          },
        ]
      : []),
    { key: 'new-project', label: tNav('projectSwitcher.newProject'), icon: Plus, run: () => openOverviewFor(NEW_PROJECT_PATH, instant ? 'keyboard' : 'pointer') },
    { key: 'all-projects', label: tNav('projectSwitcher.allProjects'), icon: FolderKanban, run: () => openOverviewFor(PROJECT_OVERVIEW_PATH, instant ? 'keyboard' : 'pointer'), jump: 'p' },
    { key: 'organization', label: tNav('userMenu.organization'), icon: Building2, run: () => router.push('/app/organization'), jump: 'o' },
    ...(cadWayIn ? menuCadPlaces().map((place) => ({ key: `cad-${place}`, label: tCad(CAD_PLACES[place].title), icon: MENU_ENTRY_OF[place].icon, run: () => router.push(CAD_PLACES[place].path) })) : []),
    { key: 'help', label: tNav('userMenu.help'), icon: CircleHelp, run: () => router.push(HELP_PATH) },
    { key: 'profile', label: tNav('userMenu.profile'), icon: UserRound, run: () => router.push('/app/profile') },
    ...(showConnectors ? [{ key: 'connectors', label: tNav('sections.connectors'), icon: Cable, run: () => router.push(OWN_CONNECTORS_PAGE) }] : []),
    { key: 'toggle-theme', label: t('toggleTheme'), icon: theme === 'dark' ? Sun : Moon, run: toggleTheme, changesSomething: true },
    ...(authRequired ? [{ key: 'sign-out', label: tCommon('actions.signOut'), icon: LogOut, run: () => void signOut(), changesSomething: true }] : []),
  ]

  const general = inside ? everywhere.filter((entry) => !NOT_INSIDE_PROGRAM.includes(entry.key)) : everywhere

  const named: PaletteEntry[] =
    newPage && words !== ''
      ? [
          {
            key: 'new-page-named',
            label: tPages('menu.createNamed', { title: words }),
            icon: NotebookText,
            run: () => void openNewPage(words),
            changesSomething: true,
            staysOpen: true,
            busyLabel: newPage.creating ? tPages('creating') : undefined,
            attr: 'palette-new-page-named',
          },
        ]
      : []

  const ask: PaletteEntry[] =
    words === '' ? [] : [{ key: ASK_KEY, label: t('ask', { text: words }), icon: SquarePen, run: () => router.push(askHref(projectId, words)), attr: 'palette-ask' }]

  const pathname = usePathname()
  const reachable = destinations.flatMap((target): (PaletteEntry & { href: string })[] => {
    const href = target.href(projectId)
    if (href === null || GENERAL_KEYS.includes(target.key)) return []
    const label = target.label.namespace === 'collaboration' ? tCollab(target.label.key) : tNav(target.label.key)
    return [{ key: `goto-${target.key}`, href, label, icon: target.icon, run: () => router.push(href), jump: target.key }]
  })
  const asksForNothing = words === ''
  const answerIsLate = useDelayedFlag(words !== '' && !search.failed && search.answered !== words, PALETTE_LATE_ANSWER_MS)
  const answeredWords = search.failed || answerIsLate ? words : search.answered
  const byName = [...reachable, ...general].filter((entry) =>
    entry.changesSomething ? entry.label.toLowerCase() === words.toLowerCase() : namesWholeWords(entry.label, words)
  )
  /** Listed with the answer above it, or once that is late: a line that is there first moves away as hits land over it. */
  const matches = (entry: PaletteEntry): boolean => answeredWords !== '' && beginsAWord(entry.label, answeredWords) && !byName.includes(entry)
  const places = asksForNothing
    ? NEXT_PLACES.flatMap((key) => reachable.filter((place) => place.jump === key && place.href !== pathname))
    : reachable.filter((place) => answeredWords.length >= DESTINATION_MIN_CHARS && matches(place))
  const offered = general.filter(asksForNothing ? (item) => OFFERED_UNASKED.includes(item.key) : matches)
  const fallback = [...places, ...offered].find((entry) => !entry.changesSomething)

  const takeSuggestion = React.useCallback((text: string) => {
    setQuery(text)
    field.current?.focus()
  }, [])

  const [selected, setSelected] = React.useState('')
  const movedByReader = React.useRef(false)
  React.useEffect(() => {
    movedByReader.current = false
  }, [words, kind])
  const answerHits = React.useMemo(
    () => (search.answered === words && search.response ? paletteHits(search.response, asked.limit).map(paletteHitValue) : []),
    [search.answered, search.response, words, asked.limit],
  )
  const firstHit = answerHits[0] ?? null
  React.useEffect(() => {
    if (!firstHit) return
    setSelected((current) =>
      current === '' ||
      (selectedByPalette(current) && !(movedByReader.current && (current === PALETTE_ASK_VALUE || answerHits.includes(current))))
        ? firstHit
        : current,
    )
  }, [firstHit, answerHits])
  React.useEffect(() => {
    if (search.failed) setSelected(PALETTE_RETRY_VALUE)
  }, [search.failed])
  const answeredEmpty = words !== '' && (search.failed || (search.answered === words && search.response !== null && firstHit === null))

  const suggestion = answeredEmpty && !search.failed ? (search.response?.suggestion ?? null) : null
  const contentFailed = answeredEmpty && search.response?.contentFailed === true
  const onlyOlder = firstHit === null && Object.values(search.response?.sections ?? {}).some((section) => section.olderHidden)
  const nothingNamed = byName.length + places.length + offered.length === 0
  const nothingLeftToSearch = answeredEmpty && nothingNamed && !search.failed && !contentFailed && !onlyOlder && kind === 'all'
  const fallbackValue = fallback
    ? entryValue(fallback)
    : suggestion
      ? PALETTE_SUGGESTION_VALUE
      : contentFailed
        ? PALETTE_RETRY_VALUE
        : nothingLeftToSearch
          ? PALETTE_ASK_VALUE
          : null
  React.useEffect(() => {
    if (!answeredEmpty || search.failed) return
    setSelected((current) => (selectedByPalette(current) ? (fallbackValue ?? PALETTE_ALL_RESULTS_VALUE) : current))
  }, [answeredEmpty, search.failed, fallbackValue])

  const { opening, response } = search
  const { remember } = recent
  const openSearchHref = React.useCallback(
    (href: string) => {
      remember(response, href)
      opening(href)
      closeForChoice()
      router.push(withSearchOrigin(href, window.location))
      goToLinkedMessage(href)
    },
    [remember, response, opening, closeForChoice, router],
  )
  const allHref = searchPageHref(words, null, asked.kinds ?? null, onlyOlder, projectId)
  const awaitingAnswer = words !== '' && !search.failed && (search.loading || search.answered !== words)
  const [heldEnter, setHeldEnter] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (heldEnter === null) return
    if (heldEnter !== words || search.failed) {
      setHeldEnter(null)
      return
    }
    if (awaitingAnswer) return
    setHeldEnter(null)
    if (!firstHit && fallback) runCommand(fallback.run)
    else if (!firstHit && suggestion) setQuery(suggestion)
    else if (!firstHit && nothingLeftToSearch) runCommand(() => router.push(askHref(projectId, words)))
    else openSearchHref(firstHit ? paletteHitHref(firstHit) : allHref)
  }, [heldEnter, words, search.failed, awaitingAnswer, firstHit, fallback, suggestion, nothingLeftToSearch, runCommand, openSearchHref, allHref, router, projectId])
  const onFieldKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        movedByReader.current = true
        setHeldEnter(null)
      }
      if (event.key !== 'Enter') return
      const chord = event.metaKey || event.ctrlKey
      if (chord) {
        event.preventDefault()
        openSearchHref(allHref)
        return
      }
      if (!chord && awaitingAnswer && !movedByReader.current && selectedByPalette(selected)) {
        event.preventDefault()
        setHeldEnter(words)
      }
    },
    [allHref, openSearchHref, awaitingAnswer, selected, words],
  )
  const finePointer = useMediaQuery('(pointer: fine)')

  const searching = useDelayedFlag(
    words !== '' && !search.failed && search.response !== null && (search.loading || search.answered !== words),
    PALETTE_LATE_ANSWER_MS,
    PALETTE_LATE_HOLD_MS
  )

  const [listElement, setListElement] = React.useState<HTMLDivElement | null>(null)
  const [overflows, setOverflows] = React.useState(false)
  React.useLayoutEffect(() => {
    if (!listElement || typeof ResizeObserver === 'undefined') return
    const measure = () => setOverflows(listElement.scrollHeight > listElement.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(listElement)
    if (listElement.firstElementChild) observer.observe(listElement.firstElementChild)
    measure()
    return () => observer.disconnect()
  }, [listElement])

  const group = (heading: string, entries: readonly PaletteEntry[], testId?: string): React.ReactNode =>
    entries.length > 0 ? (
      <CommandGroup heading={heading} data-testid={testId}>
        {entries.map((entry) => (
          <CommandItem
            key={entry.key}
            value={entryValue(entry)}
            onSelect={() => (entry.staysOpen ? entry.run() : runCommand(entry.run))}
            aria-busy={entry.busyLabel ? true : undefined}
            data-attr={entry.attr}
            data-testid={entry.attr}
            className={PALETTE_ITEM_CLASS}
          >
            {entry.staysOpen ? (
              <GlyphSwap name={entry.busyLabel ? 'busy' : 'idle'}>
                {entry.busyLabel ? <Spinner size="sm" aria-hidden /> : <entry.icon className="text-muted-foreground" aria-hidden />}
              </GlyphSwap>
            ) : (
              <entry.icon className="text-muted-foreground" aria-hidden />
            )}
            <span className="min-w-0 flex-1 truncate">
              {entry.key === 'new-page' ? <TextSwap>{entry.busyLabel ?? entry.label}</TextSwap> : (entry.busyLabel ?? entry.label)}
            </span>
            {entry.jump ? <JumpShortcut jumpKey={entry.jump} /> : null}
          </CommandItem>
        ))}
      </CommandGroup>
    ) : null

  return (
    <CommandDialog
      open={open}
      instant={instant || leavesForPage}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={t('description')}
      showHints={finePointer}
      className={cn('motion-reduce:animate-none', DESKTOP_PALETTE_CLASS, words && SEARCHING_PALETTE_CLASS, PHONE_PALETTE_CLASS, !instant && PHONE_PALETTE_FADES)}
      commandProps={{ shouldFilter: false, value: selected, onValueChange: setSelected }}
      hintLabels={{
        move: t('hints.move'),
        open: t('hints.open'),
        close: t('hints.close'),
      }}
      hintsTrailing={
        words && !answeredEmpty ? (
          <>
            <ShortcutKeys segments={[{ kind: 'chord', caps: [MOD, '↵'] }]} />
            {t('hints.all')}
          </>
        ) : null
      }
    >
      <div className="shrink-0 border-b">
        <div className="flex items-center [&_[data-slot=command-input-wrapper]]:flex-1 [&_[data-slot=command-input-wrapper]]:border-b-0 [&_[data-slot=command-input-wrapper]]:bg-transparent! md:[&_[data-slot=command-input-wrapper]]:h-12 max-md:[&_[data-slot=command-input-wrapper]]:h-14">
          <CommandInput
            ref={field}
            value={query}
            onValueChange={setQuery}
            onKeyDown={onFieldKeyDown}
            busy={searching || heldEnter !== null}
            placeholder={t('placeholder')}
            aria-label={t('placeholder')}
            className="pointer-coarse:text-base outline-none!"
            enterKeyHint="search"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <DialogClose className="text-foreground hover:bg-hover focus-visible:ring-ring/60 mr-1 flex h-11 shrink-0 items-center rounded-control px-3 text-[15px] font-medium transition-colors duration-quick ease-out focus-visible:ring-2 motion-reduce:transition-none md:hidden">
            {tCommon('actions.cancel')}
          </DialogClose>
        </div>
        <div className="flex items-center justify-between gap-3 px-2 pt-1 pb-2.5">
          <PaletteKinds value={kind} onChange={chooseKind} />
          <span className="text-muted-foreground shrink-0 pr-1 text-xs" data-testid="palette-scope">
            {projectId ? (
              <>
                <span className="max-sm:hidden">{tSearch('palette.scope.project')}</span>
                <span className="sm:hidden">{tSearch('palette.scope.projectShort')}</span>
              </>
            ) : (
              tSearch('palette.scope.office')
            )}
          </span>
        </div>
        {words ? (
          <UnderstoodChips
            understood={search.response?.understood}
            text={query}
            onText={(next) => {
              setQuery(next)
              field.current?.focus()
            }}
            className="px-3 pb-2.5"
          />
        ) : null}
      </div>
      {words ? (
        <PaletteSearchStatus
          text={query}
          answered={search.answered}
          response={search.response}
          loading={search.loading}
          failed={search.failed}
          perKind={asked.limit}
          retryable
        />
      ) : null}
      <CommandList
        ref={setListElement}
        aria-busy={searching || undefined}
        className={cn(
          'min-h-0 max-md:max-h-none max-md:flex-1 max-md:overscroll-contain',
          words ? 'md:max-h-none md:flex-1' : 'md:max-h-[min(60dvh,32rem)]',
          overflows && 'md:scroll-fade-bottom md:[--scroll-fade-size:44px]',
        )}
      >
        {group(t('goTo'), byName, 'palette-named')}
        {nothingLeftToSearch ? group(t('askHeading'), ask) : null}
        {words ? (
          <PaletteSearchResults
            text={query}
            answered={search.answered}
            response={search.response}
            loading={search.loading}
            failed={search.failed}
            onOpen={openSearchHref}
            onRetry={search.retry}
            onSuggestion={takeSuggestion}
            allHref={allHref}
            perKind={asked.limit}
            itemClassName={PALETTE_ITEM_CLASS}
          />
        ) : (
          <PaletteRecentOpened entries={recent.entries} onOpen={openSearchHref} itemClassName={PALETTE_ITEM_CLASS} />
        )}
        {group(t('goTo'), places, 'palette-places')}
        {words === '' && (recent.entries.length > 0 || places.length > 0) && <div className="bg-border -mx-1 h-px" aria-hidden />}
        {group(t('general'), [...offered, ...(nothingLeftToSearch ? [] : ask), ...named])}
      </CommandList>
    </CommandDialog>
  )
}
