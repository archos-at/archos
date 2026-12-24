'use client'

import type { JSX } from 'react'
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { motion, springGlide } from '@/components/motion'
import { HorizontalScroll } from '@/components/ui/horizontal-scroll'
import { CountPill } from '@/components/ui/count-pill'
import { SectionPicker } from './section-picker'

/** More places than this and a phone's strip hides most of them past its edge. */
const STRIP_FITS_A_PHONE = 4

/** A phone draws every row of places the same way: words, and a rule under the open one. */
const UNDERLINE_ON_PHONE = 'phone:top-auto phone:h-0.5 phone:rounded-none phone:bg-foreground phone:shadow-none'

export interface SectionNavItem {
  key: string
  href: string
  icon: LucideIcon
  label: string
  count?: number | null
  countLabel?: string
  /** The count stopped at a page: it reads „50+“, as the rail and the list say it. */
  countMore?: boolean
}

export interface SectionNavProps {
  label: string
  items: readonly SectionNavItem[]
  rootHref: string
  pillId: string
  orientation?: 'rail' | 'tabs'
  pathname?: string
  track?: boolean
  words?: boolean
  wordsOnPhone?: boolean
  'data-testid'?: string
}

export function isSectionActive(pathname: string | null, href: string, rootHref: string): boolean {
  if (!pathname) return false
  if (href === rootHref) return pathname === href
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function SectionNav({
  label,
  items,
  rootHref,
  pillId,
  orientation = 'rail',
  pathname: pathnameOverride,
  track = false,
  words = false,
  wordsOnPhone = false,
  'data-testid': testId,
}: SectionNavProps): JSX.Element {
  const currentPathname = usePathname()
  const pathname = pathnameOverride ?? currentPathname
  const picked = items.length > STRIP_FITS_A_PHONE

  return (
    <nav aria-label={label} data-testid={testId} className={cn('arrives', orientation === 'rail' && 'lg:sticky lg:top-9')}>
      {picked && (
        <SectionPicker label={label} items={items} isActive={(href) => isSectionActive(pathname, href, rootHref)} />
      )}
      {/* Mobile / tablet: a scrolling strip. */}
      <SectionStrip
        label={label}
        items={items}
        pillId={pillId}
        isActive={(href) => isSectionActive(pathname, href, rootHref)}
        className={cn(orientation === 'rail' && 'lg:hidden', picked && 'phone:hidden')}
        track={track}
        words={words}
        wordsOnPhone={wordsOnPhone}
      />

      {/* Desktop: a sticky rail beside the content. */}
      {orientation === 'rail' && (
        <ul className="hidden lg:-ml-3 lg:flex lg:flex-col lg:gap-0.5">
          {items.map((item) => (
            <li key={item.key}>
              <SectionNavLink
                item={item}
                active={isSectionActive(pathname, item.href, rootHref)}
                pillId={pillId}
                variant="rail"
              />
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}

export function SectionStrip({
  label,
  items,
  pillId,
  isActive,
  className,
  track = false,
  words = false,
  wordsOnPhone = false,
}: {
  label: string
  items: readonly SectionNavItem[]
  pillId: string
  isActive: (href: string) => boolean
  className?: string
  track?: boolean
  words?: boolean
  wordsOnPhone?: boolean
}): JSX.Element {
  const pathname = usePathname()
  const stripRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const strip = stripRef.current
    const scroller = strip?.querySelector('ul')?.parentElement?.parentElement
    const current = strip?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!(scroller instanceof HTMLElement) || !current) return
    scroller.scrollLeft = current.offsetLeft + current.offsetWidth / 2 - scroller.clientWidth / 2
  }, [pathname])

  return (
    <div ref={stripRef} className={cn('phone:[&_svg.rounded-full]:hidden', className)}>
      {/* No chevron on a phone: it sat on the third tab's glyph; the cut tab says the row scrolls (iOS). */}
      <HorizontalScroll aria-label={label} cue={track} className="[scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ul className={cn('flex', words ? 'gap-6' : cn('phone:gap-6 phone:p-0', track ? 'mb-2 w-fit rounded-[6px] bg-desk p-0.5 phone:mb-0 phone:rounded-none phone:bg-transparent' : 'gap-1 pb-2'))}>
          {items.map((item) => (
            <li key={item.key} className="shrink-0">
              <SectionNavLink
                item={item}
                active={isActive(item.href)}
                pillId={pillId}
                variant={words ? 'words' : track ? 'track' : 'strip'}
                wordsOnPhone={wordsOnPhone}
              />
            </li>
          ))}
        </ul>
      </HorizontalScroll>
    </div>
  )
}

function SectionNavLink({
  item,
  active,
  pillId,
  variant,
  wordsOnPhone = false,
}: {
  item: SectionNavItem
  active: boolean
  pillId: string
  wordsOnPhone?: boolean
  variant: 'strip' | 'track' | 'rail' | 'words'
}): JSX.Element {
  const Icon = item.icon
  if (variant === 'words') return <SectionNavWord item={item} active={active} pillId={pillId} wordsOnPhone={wordsOnPhone} />
  const onTrack = variant === 'track'
  return (
    <Link
      href={item.href}
      replace
      aria-current={active ? 'page' : undefined}
      data-focus-inset={onTrack ? '' : undefined}
      className={cn(
        'duration-quick focus-visible:ring-ring/60 relative isolate items-center rounded-control text-sm transition-colors ease-out focus-visible:ring-2',
        onTrack ? 'focus-visible:ring-inset' : 'focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        variant === 'rail'
          ? 'flex gap-2 px-3 py-2 pointer-coarse:min-h-11'
          : cn('inline-flex gap-1.5 px-3 pointer-coarse:min-h-11 pointer-coarse:px-3.5', 'phone:px-0', onTrack ? 'py-1 md:@max-[52rem]/section:px-2.5' : 'py-1.5'),
        active
          ? 'text-secondary-foreground font-medium'
          : cn(
              'text-muted-foreground',
              'hover:bg-hover hover:text-foreground'
            )
      )}
    >
      {active && (
        <motion.span
          layoutId={pillId}
          aria-hidden
          data-slot="section-nav-pill"
          className={cn('absolute inset-0 -z-10 rounded-[inherit]', onTrack ? 'bg-sheet shadow-thumb' : 'bg-selected', variant !== 'rail' && UNDERLINE_ON_PHONE)}
          transition={springGlide}
        />
      )}
      {/* Beside the rail in a narrow section (a tablet) the places keep their names and give up their glyphs: glyphs
          alone were four boxes to guess, and a strip that scrolled cut „Papierkorb“ off (review of 2026-11-10, finding 2). */}
      <Icon className={cn('size-4 shrink-0', variant !== 'rail' && 'phone:hidden', onTrack && 'md:@max-[52rem]/section:hidden')} aria-hidden />
      <span>{item.label}</span>
      {/* `null` is a count still on its way: its width is held (an invisible pill), so the tabs after it do not move
          when it lands. `undefined` is a tab without a count. */}
      {item.count === null && (
        <CountPill tone="muted" aria-hidden className={cn(onTrack ? !active && 'bg-background' : 'bg-background')}>
          <span className="invisible before:content-['8']" />
        </CountPill>
      )}
      {item.count != null && item.count > 0 && (
        <CountPill
          tone="muted"
          aria-label={item.countLabel}
          title={item.countLabel}
          className={cn(active !== onTrack && 'bg-background')}
          {...(item.countMore ? { children: <span aria-hidden>{`${item.count}+`}</span> } : { count: item.count })}
        />
      )}
    </Link>
  )
}

function SectionNavWord({
  item,
  active,
  pillId,
  wordsOnPhone,
}: {
  item: SectionNavItem
  active: boolean
  pillId: string
  wordsOnPhone: boolean
}): JSX.Element {
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      replace
      aria-current={active ? 'page' : undefined}
      className={cn(
        'duration-quick focus-visible:ring-ring/60 relative inline-flex h-10 items-center justify-center gap-2 border-b-2 border-transparent text-sm transition-colors ease-out focus-visible:ring-2 focus-visible:ring-inset pointer-coarse:min-h-11 before:absolute before:-inset-x-2 before:inset-y-0',
        active ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      {active && (
        <motion.span
          layoutId={pillId}
          aria-hidden
          data-slot="section-nav-word-rule"
          className="bg-foreground absolute inset-x-0 -bottom-0.5 h-0.5"
          transition={springGlide}
        />
      )}
      <Icon className={cn('size-4 shrink-0', wordsOnPhone && 'phone:hidden')} aria-hidden />
      <span>{item.label}</span>
      {item.count === null && (
        <CountPill tone="muted" aria-hidden>
          <span className="invisible before:content-['8']" />
        </CountPill>
      )}
      {item.count != null && item.count > 0 && (
        <CountPill
          tone="muted"
          aria-label={item.countLabel}
          title={item.countLabel}
          {...(item.countMore ? { children: <span aria-hidden>{`${item.count}+`}</span> } : { count: item.count })}
        />
      )}
    </Link>
  )
}
