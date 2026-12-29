'use client'

import type { JSX } from 'react'
import {
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowLeft, FolderOpen, Mail, Milestone } from 'lucide-react'

import { PageHeader } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'
import { filesCopy } from '@/i18n/namespaces/files'
import { useInboundMailWaitingShown } from '@/hooks/use-inbound-mail-waiting'
import { PHONE_QUERY } from '@/hooks/use-is-mobile'
import { useUpdateThatKeepsServerPage } from '@/hooks/use-hydrated'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useInsideProgram } from './inside-program'
import { PhoneBarActions } from './phone-bar-actions'
import { SectionNav, type SectionNavItem } from './section-nav'
import { SECTION_CONTENT_WIDTH, SECTION_HEADER_CLASS } from './section-layout'
import { SectionToolRowScope } from './section-tool-row'
import { PlaceContext, type SectionPlace } from './section-place'
import { ShelfHead } from './shelf-head'
import { cn } from '@/lib/utils'

const PROJECT_SECTION_KEYS = [
  'files',
  'open-points',
  'automation',
  'referenzen',
  'settings',
  'knowledge',
  'intake',
  'setup',
  'members',
  'model',
  'research',
  'topics',
] as const

type ProjectChromeSection = (typeof PROJECT_SECTION_KEYS)[number]

const PROJECT_SECTION_KEY_SET: ReadonlySet<string> = new Set(PROJECT_SECTION_KEYS)

const FILL_SECTIONS: ReadonlySet<ProjectChromeSection> = new Set(['files', 'open-points', 'automation'])

/** Sections whose head is a shelf's: one tool row under the title, for the search and the page's actions. */
const SHELF_SECTIONS: ReadonlySet<string> = new Set(['files', 'open-points'])

/** Sections with places of their own (`ProjectSectionTabs`): the slot holds their height before they arrive. */
const TABBED_SECTIONS: ReadonlyMap<string, string> = new Map([
  ['automation', 'min-h-10 pointer-coarse:min-h-11'],
  ['settings', 'min-h-10 pointer-coarse:min-h-14'],
])

const SUBTITLE_SECTIONS: ReadonlySet<ProjectChromeSection> = new Set(['knowledge', 'intake', 'setup'])

const BARE_SECTIONS: ReadonlySet<string> = new Set(['setup', 'checks'])

const SECTIONS_WHOSE_RECORDS_HEAD_THEMSELVES: ReadonlySet<string> = new Set(['topics'])

/** Sections whose title is not a project section's own: the team and the model are named as the menu names them. */
const TITLED_APART: ReadonlyMap<ProjectChromeSection, string> = new Map([
  ['members', 'projectTeam'],
  ['model', 'sections.model'],
])

const SUBPAGES = ['files/mail', 'files/decisions', 'files/server'] as const
type Subpage = (typeof SUBPAGES)[number]
const SUBPAGE_SET: ReadonlySet<string> = new Set(SUBPAGES)

function subpageOf(pathname: string): Subpage | null {
  const parts = pathname.split('/').filter(Boolean)
  const key = `${parts[3] ?? ''}/${parts[4] ?? ''}`
  return SUBPAGE_SET.has(key) ? (key as Subpage) : null
}

const ActionsContext = createContext<(node: ReactNode, onTitleLine?: boolean) => void>(() => {})

const TabsSlotContext = createContext<HTMLElement | null | undefined>(undefined)

export function ProjectSectionTabs({ children }: { children: ReactNode }): ReactNode {
  const slot = useContext(TabsSlotContext)
  if (slot === undefined) return children
  return slot ? createPortal(children, slot) : null
}

export { ProjectSectionPlace, useSectionPlaceSlot, type SectionPlace } from './section-place'
export {
  ProjectSectionTabActions,
  SectionLevelTools,
  useInSectionToolRow,
  useSectionNewFolder,
  useSectionTabActionsSlot,
  useSectionToolTier,
  type SectionToolTier,
} from './section-tool-row'



function isProjectChromeSection(segment: string): segment is ProjectChromeSection {
  return PROJECT_SECTION_KEY_SET.has(segment)
}

function isProjectChatPath(pathname: string, projectId: string): boolean {
  const parts = pathname.split('/').filter(Boolean)
  return parts[0] === 'app' && parts[1] === 'projects' && parts[2] === projectId && parts[3] === 'chat'
}

function headsItself(pathname: string): boolean {
  const parts = pathname.split('/').filter(Boolean)
  return BARE_SECTIONS.has(parts[3] ?? '') || (SECTIONS_WHOSE_RECORDS_HEAD_THEMSELVES.has(parts[3] ?? '') && parts.length > 4)
}

function projectSectionSegment(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean)
  return parts[3] ?? ''
}

export function ProjectSectionActions({
  children,
  onTitleLine = false,
}: {
  children: ReactNode
  onTitleLine?: boolean
}): null {
  const setActions = useContext(ActionsContext)
  useLayoutEffect(() => {
    setActions(children, onTitleLine)
    return () => setActions(null)
  }, [children, onTitleLine, setActions])
  return null
}

interface SectionBack {
  href: string
  to: string
}
const BackContext = createContext<((back: SectionBack | null) => void) | null>(null)

export function useSectionBackSlot(): boolean {
  return useContext(BackContext) !== null
}

export function ProjectSectionBack({ href, to }: SectionBack): null {
  const setBack = useContext(BackContext)
  useLayoutEffect(() => {
    if (!setBack) return
    setBack({ href, to })
    return () => setBack(null)
  }, [href, to, setBack])
  return null
}



function FilesTabs({ projectId, inboundMail, decisions, pathname }: { projectId: string; inboundMail: boolean; decisions: boolean; pathname: string }): JSX.Element {
  const t = useTranslations(navCopy)
  const tFiles = useTranslations(filesCopy)
  const waiting = useInboundMailWaitingShown(inboundMail ? projectId : null)
  const base = `/app/projects/${projectId}/files`
  const items: SectionNavItem[] = [
    { key: 'files', href: base, icon: FolderOpen, label: t('subpages.files/all.tab') },
    ...(inboundMail
      ? [
          {
            key: 'mail',
            href: `${base}/mail`,
            icon: Mail,
            label: t('subpages.files/mail.title'),
            count: waiting.count,
            countMore: waiting.more,
            countLabel: waiting.count ? (waiting.more ? tFiles('inboundMail.waitingLineMore', { count: waiting.count }) : t('inboundMailWaiting', { count: waiting.count })) : undefined,
          },
        ]
      : []),
    ...(decisions ? [{ key: 'decisions', href: `${base}/decisions`, icon: Milestone, label: t('subpages.files/decisions.title') }] : []),
  ]
  return (
    <SectionNav
      label={t('filesPlaces')}
      items={items}
      rootHref={base}
      pillId="files-places-pill"
      orientation="tabs"
      pathname={pathname}
      words
      wordsOnPhone
      data-testid="files-tabs"
    />
  )
}

export function ProjectSectionFrame({
  projectId,
  projectName,
  children,
  pathname: pathnameOverride,
  inboundMail = false,
  decisions = false,
}: {
  projectId: string
  projectName: string
  children: ReactNode
  pathname?: string
  inboundMail?: boolean
  decisions?: boolean
}): JSX.Element {
  const currentPathname = usePathname()
  const pathname = pathnameOverride ?? currentPathname ?? ''
  const t = useTranslations(navCopy)
  const [{ node: actions, onTitleLine: actionsOnTitle }, setActionsState] = useState<{ node: ReactNode; onTitleLine: boolean }>({ node: null, onTitleLine: false })
  const setActions = useCallback((node: ReactNode, onTitleLine = false) => setActionsState({ node, onTitleLine }), [])
  const [pageBack, setPageBack] = useState<SectionBack | null>(null)
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null)
  const update = useUpdateThatKeepsServerPage()
  const takeTabsSlot = useCallback((element: HTMLElement | null) => update(() => setTabsSlot(element)), [update])
  const [placeState, setPlace] = useState<SectionPlace | null>(null)
  const phone = useDeferredValue(useMediaQuery(PHONE_QUERY))
  const inside = useInsideProgram()

  if (isProjectChatPath(pathname, projectId)) {
    return <>{children}</>
  }

  const segment = projectSectionSegment(pathname)
  if (headsItself(pathname)) {
    return <div className="page-slot h-full min-h-0">{children}</div>
  }
  const known = isProjectChromeSection(segment)
  const sectionLabel = !known
    ? projectName
    : t(TITLED_APART.get(segment) ?? `sections.${segment}`)
  const files = segment === 'files'
  const shelf = SHELF_SECTIONS.has(segment)
  const sectionSubtitle = known && SUBTITLE_SECTIONS.has(segment) ? t(`sectionSubtitles.${segment}`) : undefined
  const fill = known && FILL_SECTIONS.has(segment)
  const subpage = subpageOf(pathname)
  const allFiles = files && (subpage ?? 'files/all') === 'files/all'
  const onOfficeServer = subpage === 'files/server'
  const hasFolders = allFiles || onOfficeServer || subpage === 'files/decisions'
  const opened = files && pathname.split('/').filter(Boolean).length > 5
  const projectStep = <span className="max-w-[16rem] shrink-0 truncate" title={projectName}>{projectName}</span>
  const backLink = pageBack && (
    <Link
      href={pageBack.href}
      aria-label={t('backTo', { label: pageBack.to })}
      data-testid="page-header-back"
      className={cn('text-foreground active:bg-desk -ml-3 -mr-2 flex size-11 items-center justify-center rounded-control phone:flex hidden')}
    >
      <ArrowLeft className="size-4" aria-hidden />
    </Link>
  )

  return (
    <BackContext.Provider value={setPageBack}>
    <PlaceContext.Provider value={hasFolders ? setPlace : null}>
    <ActionsContext.Provider value={setActions}>
    <TabsSlotContext.Provider value={tabsSlot}>
    <SectionToolRowScope enabled={shelf && !phone}>
      <div className="@container/section flex h-full min-h-0 flex-col">
        {/* One content container for every section's head and page, so the title stands on the content's left edge. */}
        {shelf ? (
          <ShelfHead
            crumb={[projectName, t('projectTeam')]}
            title={phone && opened && subpage ? t(`subpages.${subpage}.title`) : sectionLabel}
            place={hasFolders ? placeState : null}
            phone={phone}
            tools={actions}
            toolsPending={hasFolders && !opened}
            toolsAtEnd={actionsOnTitle}
            places={files && !inside && (inboundMail || decisions) ? <FilesTabs projectId={projectId} inboundMail={inboundMail} decisions={decisions} pathname={onOfficeServer ? `/app/projects/${projectId}/files` : pathname} /> : undefined}
            placesOnPhone={!opened}
            titleStart={backLink}
          />
        ) : (
        <div data-titled-above="" className={cn(SECTION_HEADER_CLASS, SECTION_CONTENT_WIDTH)}>
          <PageHeader
            title={sectionLabel}
            crumb={known && !phone ? projectStep : undefined}
            crumbClassName={phone ? 'text-[13px] leading-5' : 'max-md:hidden'}
            subtitle={sectionSubtitle}
            titleStart={backLink}
            titleOnPhone={pageBack !== null}
            action={phone ? undefined : actions}
          />
          {phone && actions && <PhoneBarActions>{actions}</PhoneBarActions>}
          {/* Another section's own places (`ProjectSectionTabs`), where Dateien's stand; nothing where it has none. */}
          <div ref={takeTabsSlot} className={cn('-mb-2 mt-6 min-w-0 max-md:mt-0', TABBED_SECTIONS.get(segment) ?? 'empty:hidden')} data-testid="section-tabs-slot" />
        </div>
        )}
        <div className={cn('page-slot min-h-0 flex-1', fill ? 'overflow-hidden pt-px' : 'overflow-y-auto')}>{children}</div>
      </div>
    </SectionToolRowScope>
    </TabsSlotContext.Provider>
    </ActionsContext.Provider>
    </PlaceContext.Provider>
    </BackContext.Provider>
  )
}
