'use client'

import * as React from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Folder, SquarePen } from 'lucide-react'

import { AnimatePresence, motion, motionInstant, motionQuick } from '@/components/motion'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { navCopy } from '@/i18n/namespaces/nav'
import { InboundMailWaitingBadge } from './inbound-mail-waiting-badge'
import { useInboundMailWaiting } from '@/hooks/use-inbound-mail-waiting'
import { InboxGlance, InboxPendingBadge } from '@/features/collaboration/components'
import { useInsideProgram } from './inside-program'
import { SetupRailEntry } from './setup-entries'
import { cn } from '@/lib/utils'
import { SidebarBrand } from './sidebar-brand'
import { ProjectSwitcher, type ProjectSwitcherProject } from './project-switcher'
import { SidebarUserMenu } from './sidebar-user-menu'
import { shellAccount, type ShellAccount } from './shell-account'
import { onSideChat } from './shell-side'
import {
  railGroups,
  isSectionPathActive,
  PROJECT_SETTINGS_SECTION,
  sectionLinkHref,
  type ProjectSection,
} from './project-sections'
import { under } from './org-sections'
import { phoneBackTarget } from './phone-back'
import { useRecordRecentProject } from './recent-projects'
import { PhoneFloatingBar } from './phone-floating-bar'
import { useShellOverlays } from './shell-overlays'
import { RailChatList, useRailChats } from './rail-chats'
import { RailChatsStrip } from './rail-chats-strip'
import { RailModeSwitch } from './rail-mode-switch'
import { RailNavItem } from './rail-nav-item'
import { moveTo, shownSide, useRailSide } from './rail-side'
import { RAIL_TRACK_BOTTOM } from './rail-track'
import { NEW_PERSONAL_CHAT_HREF, PERSONAL_CHAT_PATH, PERSONAL_SHELF_PATH, SIDE_DIRECTION, type RailMode } from './rail-mode'
import { ConnectionBand } from './connection-band'
import { TOUR_ANCHORS, sectionAnchor } from '@/lib/onboarding/product-tour'

const SIDE_SLIDE_PX = 10

/** The side that goes is gone before the one that comes can be read, so no two lists lie over each other. */
const SIDE_HANDOVER_S = 0.06

const SIDE_VARIANTS = {
  enter: (direction: number) => ({ opacity: 0, x: direction * SIDE_SLIDE_PX }),
  shown: (direction: number) => ({
    pointerEvents: 'auto' as const,
    opacity: 1,
    x: 0,
    transition: direction === 0 ? motionInstant : { ...motionQuick, delay: SIDE_HANDOVER_S },
  }),
  leave: (direction: number) => ({
    pointerEvents: 'none' as const,
    opacity: 0,
    transition: direction === 0 ? motionInstant : { ...motionQuick, duration: SIDE_HANDOVER_S },
  }),
}

export interface AppSidebarProps extends ShellAccount {
  projectId: string | null
  onSide?: boolean
  projects: ProjectSwitcherProject[]
  canAccessOfficeShelf?: boolean
  canAccessOfficeStandards?: boolean
  showAutomation?: boolean
  canAccessInbox: boolean
  inboundMailEnabled?: boolean
  pathname?: string
  navigateSide?: (href: string) => void
  phoneMenuMark?: React.ReactNode
}

interface RailItemModel {
  key: string
  href: string
  icon: ProjectSection['icon']
  label: string
  active: boolean
  starts?: boolean
  shortcutKey?: string
}

function sectionLabel(
  item: ProjectSection,
  t: (key: string) => string,
  tCollaboration: (key: string) => string
): string {
  return item.label ? tCollaboration(item.label.key) : t(`sections.${item.i18nKey}`)
}

export function AppSidebar(props: AppSidebarProps) {
  return (
    <SidebarProvider className="h-auto min-h-0 w-full shrink-0 md:h-full md:w-auto">
      <AppSidebarFrame {...props} />
    </SidebarProvider>
  )
}

function AppSidebarFrame(props: AppSidebarProps) {
  const {
    projectId,
    onSide = true,
    projects,
    organizationName = null,
    canAccessOfficeShelf = false,
    canAccessOfficeStandards = false,
    showAutomation = false,
    canAccessInbox,
    inboundMailEnabled = false,
    pathname: pathnameOverride,
    navigateSide,
    phoneMenuMark,
  } = props
  const routerPathname = usePathname()
  const pathname = pathnameOverride ?? routerPathname ?? ''
  const t = useTranslations(navCopy)
  const tCollaboration = useTranslations(collaborationCopy)
  const { isMobile, strip: iconRail } = useSidebar()
  const railChats = useRailChats()
  const pending = useRailSide((state) => state.pending)
  const begin = useRailSide((state) => state.begin)
  const side = shownSide(pending, { mode: projectId === null ? 'personal' : 'project', projectId })
  const mode: RailMode = side.mode
  const sideProjectId = side.projectId
  const inside = useInsideProgram()
  const inboundMail = useInboundMailWaiting(sideProjectId, inboundMailEnabled && !inside)
  const reduceMotion = useReducedMotion()
  const slide = reduceMotion ? 0 : SIDE_DIRECTION[mode]

  const base = sideProjectId === null ? '' : `/app/projects/${sideProjectId}`
  const railPath = pending?.path ?? railChats?.openingPath ?? pathname

  const onChat = onSideChat(pathname, projectId, onSide)
  const chatOpen = !pending && railChats ? (railChats.chatOpen ?? railChats.items.some((chat) => chat.current)) : false
  const back = projectId === null || !onSide ? null : phoneBackTarget(pathname, projectId)
  const menuOpen = useShellOverlays((s) => s.menuOpen)
  const setMenuOpen = useShellOverlays((s) => s.setMenuOpen)
  const switchedSides = React.useEffectEvent(() => pending !== null)
  React.useEffect(() => {
    if (!switchedSides()) setMenuOpen(false)
  }, [pathname, setMenuOpen])

  const groups = railGroups({ showAutomation, canAccessOfficeShelf, canAccessOfficeStandards, canAccessInbox }).map((group) => ({
    key: group.group,
    items: group.items.map((item): RailItemModel => ({
      key: item.key,
      href: sectionLinkHref(item, base),
      icon: item.key === 'chat' ? SquarePen : item.icon,
      label: item.key === 'chat' ? t('newChat') : sectionLabel(item, t, tCollaboration),
      active: isSectionPathActive(item, base, railPath) && !(item.key === 'chat' && chatOpen),
      starts: item.key === 'chat',
      shortcutKey: item.shortcutKey,
    })),
  }))
  const officeItems = inside ? [] : groups.filter((group) => group.key === 'org').flatMap((group) => group.items)
  const allSideItems =
    mode === 'personal'
      ? personalRailItems(railPath, t, chatOpen)
      : [...groups.filter((group) => group.key !== 'org').flatMap((group) => group.items), projectSettingsItem(base, railPath, t)]
  const sideItems = inside ? allSideItems.filter((item) => item.key === 'chat') : allSideItems

  usePhonePlacesAhead(isMobile ? [...sideItems, ...officeItems].map((item) => item.href) : NO_PLACES)

  const rowProps = (item: RailItemModel) => ({
    icon: item.icon,
    href: item.href,
    active: item.active,
    label: item.label,
    starts: item.starts,
    shortcutKey: item.shortcutKey,
    tourAnchor: sectionAnchor(item.key),
    tooltip: iconRail,
    onNavigate: () => {
      const move = moveTo(side, item.href)
      if (move.path !== pathname) begin(move)
    },
  })
  const row = (item: RailItemModel): React.JSX.Element => {
    if (item.key === 'inbox') return <InboxRow key={item.key} {...rowProps(item)} glances={!isMobile} corner={iconRail} />
    const waiting = item.key === 'files' && mode === 'project'
    return (
      <RailNavItem
        key={item.key}
        {...rowProps(item)}
        badge={waiting ? <InboundMailWaitingBadge count={inboundMail.count} more={inboundMail.more} /> : undefined}
      />
    )
  }
  const column = iconRail ? 'px-4 pointer-coarse:px-2.5' : 'px-3'

  return (
    <>
      <PhoneFloatingBar
        onChat={onChat}
        newChatHref={sideProjectId === null ? NEW_PERSONAL_CHAT_HREF : `/app/projects/${sideProjectId}/chat?new=1`}
        back={back ? { href: back.href, label: t('backTo', { label: t(`sections.${back.sectionKey}`) }) } : null}
        menuMark={inside ? undefined : phoneMenuMark}
      />

      <Sidebar
        peekOnHover
        drawer={{ open: menuOpen, onOpenChange: setMenuOpen, label: t('phoneMenu.title'), page: pathname }}
        data-scope={mode}
        aria-label={t(mode === 'personal' ? 'personalNavigation' : 'projectNavigation')}
      >
        {/* `shrink-0` on the header and footer is load-bearing, not defensive.
            `SidebarContent` between them is `flex-1 basis-0`, whose scaled
            shrink factor is 0 — so under a height deficit the whole deficit
            lands here. Normally `min-height: auto` protects a flex item from
            that, but the `overflow-hidden` these two carry in the icon rail
            (to stop labels painting past 64px) sets the automatic minimum size
            to 0. Without `shrink-0` the footer is squeezed to nothing and, being
            clipped rather than scrollable, crops its last child — the user
            avatar — silently. */}
        <SidebarHeader
          className={cn(
            'shrink-0 gap-0 p-0 pt-[env(safe-area-inset-top)]',
            column,
            iconRail && 'overflow-hidden'
          )}
        >
          <SidebarBrand iconRail={iconRail} />
          {/* From the personal side the switch is the only way back to a project. */}
          {(!inside || mode === 'personal') && (
            <RailModeSwitch mode={mode} projects={projects} collapsed={iconRail} inDrawer={isMobile} navigate={navigateSide} tourAnchor={TOUR_ANCHORS.sides} />
          )}
          {projectId !== null && onSide && <ProjectRecorder projectId={projectId} />}
        </SidebarHeader>

        <SidebarContent className={cn('relative min-h-0 flex-1 gap-0 overflow-hidden', column)}>
          <AnimatePresence initial={false} mode="popLayout" custom={slide}>
            <motion.div
              key={mode}
              data-slot="rail-side"
              data-side={mode}
              custom={slide}
              variants={SIDE_VARIANTS}
              initial="enter"
              animate="shown"
              exit="leave"
              className="flex min-h-0 flex-1 flex-col"
            >
              {sideProjectId !== null && (
                <div data-tour={TOUR_ANCHORS.projectSwitcher} data-rail-strip={iconRail ? '' : undefined} className={cn('flex shrink-0', iconRail ? cn('bg-selected p-0.5', RAIL_TRACK_BOTTOM) : 'mt-1')}>
                  <ProjectSwitcher projects={projects} activeProjectId={sideProjectId} collapsed={iconRail} besideOfficePage={!onSide} navigate={navigateSide} />
                </div>
              )}
              <nav
                aria-label={t(mode === 'personal' ? 'personalNavigation' : 'projectSections')}
                className={cn('shrink-0 pb-px', mode === 'personal' ? 'pt-3' : 'pt-2')}
              >
                <SidebarMenu className="gap-px">{sideItems.map(row)}</SidebarMenu>
              </nav>
              {/* An unfinished setup waits here, one click from where it was left (KAN-82). */}
              {mode === 'project' && !iconRail && !inside && <SetupRailEntry projectId={sideProjectId} />}
              {railChats && (iconRail ? <RailChatsStrip chats={railChats} /> : <RailChatList key={sideProjectId ?? mode} chats={railChats} />)}
            </motion.div>
          </AnimatePresence>
        </SidebarContent>

        <SidebarFooter className={cn('shrink-0 gap-0 p-0 pb-[max(6px,env(safe-area-inset-bottom))] pt-4', column)}>
          {/* The connection says something only when it is not fine, and it says it above the office's rows: they
              hang from the foot, so none of them moves when it appears. */}
          <ConnectionBand appearance="rail" compact={iconRail} />
          {officeItems.length > 0 && (
            <nav aria-label={organizationName ?? t('sectionGroups.org')} className="mb-1.5">
              <SidebarMenu className="gap-px">{officeItems.map(row)}</SidebarMenu>
            </nav>
          )}
          <SidebarUserMenu
            {...shellAccount(props)}
            tourAnchor={TOUR_ANCHORS.account}
            compact={iconRail}
            avatarSizeClass="size-6"
            menuSide={iconRail ? 'right' : 'top'}
            menuAlign="end"
            menuSideOffset={iconRail ? 24 : 6}
            menuMatchTrigger={!iconRail}
          />
        </SidebarFooter>
        {/* The primitive's own strings are English; the rail is a tab stop now,
            so the one control a keyboard user lands on has to speak the app's
            language like every other. `iconRail` is already the collapse
            control's source of truth two rows up — same state, same wording. */}
        {!isMobile && (
          <SidebarRail
            aria-label={t('resizeSidebar')}
            title={iconRail ? t('expandSidebarHint') : t('resizeSidebarHint')}
          />
        )}
      </Sidebar>
    </>
  )
}


function InboxRow({
  glances,
  corner,
  ...row
}: Omit<React.ComponentProps<typeof RailNavItem>, 'badge' | 'opens'> & { glances: boolean; corner: boolean }): React.JSX.Element {
  const badge = <InboxPendingBadge corner={corner} />
  if (!glances) return <RailNavItem {...row} badge={badge} />
  return <InboxGlance here={row.active}>{(opens) => <RailNavItem {...row} badge={badge} opens={opens} />}</InboxGlance>
}

const NO_PLACES: readonly string[] = []

/** The phone's menu is closed until it is pressed, so its links ask for nothing ahead by themselves. */
function usePhonePlacesAhead(hrefs: readonly string[]): void {
  const router = useRouter()
  const places = hrefs.join(' ')
  React.useEffect(() => {
    for (const href of places.split(' ')) if (href) router.prefetch(href)
  }, [places, router])
}

function ProjectRecorder({ projectId }: { projectId: string }): null {
  useRecordRecentProject(projectId)
  return null
}

const UNDER_SETTINGS: readonly string[] = ['settings', 'setup', 'intake']

function projectSettingsItem(base: string, pathname: string, t: (key: string) => string): RailItemModel {
  return {
    key: PROJECT_SETTINGS_SECTION.key,
    href: `${base}/settings`,
    icon: PROJECT_SETTINGS_SECTION.icon,
    label: t('sections.settings'),
    active: UNDER_SETTINGS.some((segment) => under(pathname, `${base}/${segment}`)),
    shortcutKey: PROJECT_SETTINGS_SECTION.shortcutKey,
  }
}

function personalRailItems(pathname: string, t: (key: string) => string, chatOpen: boolean): RailItemModel[] {
  return [
    { key: 'chat', href: NEW_PERSONAL_CHAT_HREF, icon: SquarePen, label: t('newChat'), active: under(pathname, PERSONAL_CHAT_PATH) && !chatOpen, starts: true, shortcutKey: 'c' },
    { key: 'personalShelf', href: PERSONAL_SHELF_PATH, icon: Folder, label: t('personalShelf'), active: under(pathname, PERSONAL_SHELF_PATH), shortcutKey: 'f' },
  ]
}
