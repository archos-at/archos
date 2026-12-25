'use client'

import type { JSX, ReactNode } from 'react'
import { createContext, useContext } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronDown, ChevronLeft, Menu, Search, SquarePen } from 'lucide-react'

import { ActionMenu } from '@/components/ui/action-menu'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { PRESSABLE } from '@/components/ui/press'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { commonCopy } from '@/i18n/namespaces/common'
import { navCopy } from '@/i18n/namespaces/nav'
import { TOUR_ANCHORS } from '@/lib/onboarding/product-tour'
import { cn } from '@/lib/utils'
import { BackLink } from './back-link'
import { ConnectionBand } from './connection-band'
import { PhoneBarActionsSlot, usePhoneBarPlace, usePhoneBarSearch } from './phone-bar-actions'
import { phonePageTitle, returnsToLastPage } from './phone-page'
import { useShellOverlays } from './shell-overlays'
import type { SectionPlace } from './section-place'
import { ShellSearchButton } from './shell-search-button'

const PHONE_BAR_BUTTON = cn(
  'text-foreground active:bg-pressed relative flex size-11 shrink-0 items-center justify-center rounded-control bg-transparent shadow-none',
  PRESSABLE,
  FOCUS_RING
)

const TITLE_BUTTON = cn(
  'arrives pointer-events-auto flex h-11 max-w-full min-w-0 flex-col justify-center rounded-control px-1.5 text-left',
  PRESSABLE,
  FOCUS_RING
)

export interface PhoneFloatingBarProps {
  onChat: boolean
  newChatHref: string
  back: { href: string; label: string } | null
  /** What waits behind the menu (the Postfach, news from the product team), drawn on the button. */
  menuMark?: ReactNode
}

export function PhoneFloatingBar({
  onChat,
  newChatHref,
  back,
  menuMark,
}: PhoneFloatingBarProps): JSX.Element {
  const t = useTranslations(navCopy)
  const tCommon = useTranslations(commonCopy)
  const pathname = usePathname() ?? ''
  const place = usePhoneBarPlace()
  const search = usePhoneBarSearch()
  const returns = !back && !place && returnsToLastPage(pathname)
  const inside = back !== null || place !== null || returns
  const menuOpen = useShellOverlays((s) => s.menuOpen)
  const setMenuOpen = useShellOverlays((s) => s.setMenuOpen)

  return (
    <div
      data-slot="phone-floating-bar"
      data-on-chat={onChat || undefined}
      className="pointer-events-none fixed inset-x-0 top-0 z-30 md:hidden"
    >
      {/* The chat's header is its own paper; elsewhere the page scrolls under the buttons. */}
      {!onChat && (
        <div
          aria-hidden
          data-slot="phone-floating-scrim"
          className="from-background absolute inset-x-0 top-0 h-[calc(var(--phone-top-room)+0.75rem)] bg-gradient-to-b from-85% to-transparent"
        />
      )}
      <div className="relative flex items-center gap-0.5 pt-[calc(max(0.5rem,env(safe-area-inset-top))+0.125rem)] pr-[max(0.3125rem,env(safe-area-inset-right))] pl-[max(0.3125rem,env(safe-area-inset-left))]">
        {!inside && (
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={t('phoneMenu.open')}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            data-testid="phone-menu-button"
            data-tour={TOUR_ANCHORS.menu}
            className={cn(PHONE_BAR_BUTTON, 'pointer-events-auto')}
          >
            <Menu className="size-[1.375rem]" aria-hidden />
            {menuMark}
          </button>
        )}
        {back && (
          <Link
            href={back.href}
            aria-label={back.label}
            data-testid="phone-back"
            className={cn(PHONE_BAR_BUTTON, 'pointer-events-auto')}
          >
            <ChevronLeft className="size-[1.375rem]" aria-hidden />
          </Link>
        )}
        {place && (
          <button
            type="button"
            onClick={place.up.onSelect}
            aria-label={place.up.label}
            data-testid="page-header-up"
            className={cn(PHONE_BAR_BUTTON, 'pointer-events-auto')}
          >
            <ChevronLeft className="size-[1.375rem]" aria-hidden />
          </button>
        )}
        {returns && (
          <BackLink
            appearance="float"
            fallbackHref="/app"
            fallbackLabel={tCommon('actions.back')}
            className={cn(PHONE_BAR_BUTTON, 'pointer-events-auto')}
          />
        )}
        <div className="flex min-w-0 flex-1">{!onChat && (place ? <PhonePlaceTitle place={place} /> : <PhonePageTitle pathname={pathname} />)}</div>
        {!onChat && <PhoneBarActionsSlot />}
        <div key={onChat ? 'chat' : 'page'} className="arrives flex items-center empty:hidden">
          {onChat ? (
            <Link
              href={newChatHref}
              aria-label={t('newChat')}
              data-testid="phone-new-chat"
              className={cn(PHONE_BAR_BUTTON, 'pointer-events-auto')}
            >
              <SquarePen className="size-5" aria-hidden />
            </Link>
          ) : place ? null : search ? (
            <button type="button" onClick={search.onOpen} aria-label={search.label} data-testid="phone-page-search" className={cn(PHONE_BAR_BUTTON, 'pointer-events-auto')}>
              <Search className="size-5" aria-hidden />
            </button>
          ) : (
            <ShellSearchButton
              className={cn(
                PHONE_BAR_BUTTON,
                'text-foreground pointer-events-auto pointer-coarse:size-11 [&>svg]:size-5'
              )}
            />
          )}
        </div>
      </div>
      {!onChat && <PhoneConnection />}
    </div>
  )
}

const PhonePlaceContext = createContext<string | null>(null)

export const PhonePlaceProvider = PhonePlaceContext.Provider

/** The project a page belongs to; the personal side has none to name. */
const PhoneProjectContext = createContext<string | null>(null)

export const PhoneProjectProvider = PhoneProjectContext.Provider

export function PhonePlaceOfShell({ className }: { className?: string }): JSX.Element | null {
  const name = useContext(PhonePlaceContext)
  return name ? <PhoneTitle title={name} className={className} /> : null
}

function PhonePageTitle({ pathname }: { pathname: string }): JSX.Element | null {
  const place = useContext(PhonePlaceContext)
  const project = useContext(PhoneProjectContext)
  const tNav = useTranslations(navCopy)
  const tCollaboration = useTranslations(collaborationCopy)
  const label = phonePageTitle(pathname)
  const title = label ? (label.namespace === 'nav' ? tNav(label.key) : tCollaboration(label.key)) : place
  return title ? <PhoneTitle key={title} title={title} project={project} /> : null
}

function PhonePlaceTitle({ place }: { place: SectionPlace }): JSX.Element {
  const t = useTranslations(navCopy)
  const levels = place.levels ?? []
  return (
    <ActionMenu
      key={place.title}
      mode="dropdown"
      align="start"
      entries={levels.map((level) => ({ type: 'item' as const, ...level }))}
      trigger={
        <button type="button" aria-label={t('phoneMenu.levels', { place: place.title })} data-testid="phone-folder" className={TITLE_BUTTON}>
          <span className="flex w-full items-center gap-1">
            <MiddleTruncate text={place.title} tail={8} className="text-section min-w-0 leading-5 font-medium" />
            <ChevronDown className="text-muted-foreground size-4 shrink-0" aria-hidden />
          </span>
          {place.count && <span className="text-muted-foreground w-full truncate text-xs leading-4 tabular-nums" data-testid="page-header-count">{place.count}</span>}
        </button>
      }
    />
  )
}

function PhoneTitle({
  title,
  project = null,
  className,
}: {
  title: string
  project?: string | null
  className?: string
}): JSX.Element {
  const t = useTranslations(navCopy)
  const setMenuOpen = useShellOverlays((s) => s.setMenuOpen)
  return (
    <button
      type="button"
      onClick={() => setMenuOpen(true)}
      aria-label={t('phoneMenu.place', { place: project ? `${title} ${project}` : title })}
      data-testid="phone-place"
      className={cn(
        TITLE_BUTTON,
        className
      )}
    >
      <span className="text-section w-full truncate leading-5 font-medium">{title}</span>
      {project && <MiddleTruncate text={project} tail={8} className="text-muted-foreground w-full min-w-0 text-xs leading-4" />}
    </button>
  )
}

function PhoneConnection(): ReactNode {
  return (
    <div className="pointer-events-auto mx-auto mt-1 w-fit px-3">
      <ConnectionBand />
    </div>
  )
}
