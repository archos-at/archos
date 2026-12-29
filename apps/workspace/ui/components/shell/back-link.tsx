'use client'

import type { JSX } from 'react'
import { useLayoutEffect, useState, type MouseEvent } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft, ChevronLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { commonCopy } from '@/i18n/namespaces/common'
import { navCopy } from '@/i18n/namespaces/nav'
import { describeAppPath } from '@/lib/navigation/describe-path'
import { backMisses } from '@/lib/navigation/history-step'
import { backReaches, previousVisit, readTrail, recordVisit, type TrailEntry } from '@/lib/navigation/return-trail'
import { isPlainClick } from '@/shared/utils/plain-click'

export interface BackLinkProps {
  fallbackHref: string
  fallbackLabel: string
  className?: string
  /** `float` is the phone bar's button; the page's own link gives way to it there. */
  appearance?: 'link' | 'float'
}

export function BackLink({ fallbackHref, fallbackLabel, className, appearance = 'link' }: BackLinkProps): JSX.Element {
  const pathname = usePathname()
  const router = useRouter()

  const [read, setRead] = useState<TrailEntry | null | undefined>(undefined)
  useLayoutEffect(() => {
    setRead(pathname ? previousVisit(recordVisit(readTrail(), pathname), pathname) : null)
  }, [pathname])

  const previous = read ?? null
  const label = useReturnLabel(previous, fallbackLabel)

  const handleClick = (event: MouseEvent<HTMLAnchorElement | HTMLButtonElement>): void => {
    if (!previous) return
    if (event.defaultPrevented || !isPlainClick(event)) return
    if (typeof window !== 'undefined' && window.history.length <= 1) return
    if (!pathname || !backReaches(readTrail(), pathname, previous.path) || backMisses(previous.path)) return
    event.preventDefault()
    router.back()
  }

  if (appearance === 'float') {
    return (
      <Link href={previous?.path ?? fallbackHref} onClick={handleClick} aria-label={label} data-testid="phone-back" className={className}>
        <ChevronLeft className="size-[1.375rem]" aria-hidden />
      </Link>
    )
  }

  return (
    <BackControl
      href={previous?.path ?? fallbackHref}
      label={label}
      onClick={handleClick}
      className={cn(className, 'max-md:hidden')}
      testId="back-link"
      quiet
      pending={read === undefined}
    />
  )
}

export function useReturnLabel(target: TrailEntry | null, fallbackLabel: string): string {
  const tNav = useTranslations(navCopy)
  const tCollaboration = useTranslations(collaborationCopy)
  const tCommon = useTranslations(commonCopy)
  if (!target) return fallbackLabel
  // The page named itself while the reader was on it — a project name, not its section.
  if (target.label) return tNav('backTo', { label: target.label })
  const described = describeAppPath(target.path)
  if (!described) return tCommon('actions.back')
  if (described.back) return tNav(described.back)
  return tNav('backTo', {
    label: described.namespace === 'collaboration' ? tCollaboration(described.key) : tNav(described.key),
  })
}

export function BackControl({
  href,
  label,
  onClick,
  className,
  testId,
  quiet = false,
  pending = false,
  'data-attr': dataAttr,
}: {
  href?: string
  label: string
  onClick?: (event: MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => void
  className?: string
  testId?: string
  /** On the line over a page's title, where a project's pages name the project. */
  quiet?: boolean
  pending?: boolean
  'data-attr'?: string
}): JSX.Element {
  const shell = cn(
    'text-muted-foreground hover:bg-hover hover:text-foreground w-fit items-center',
    quiet
      ? 'flex touch-target min-w-0 max-w-full -mx-1.5 mb-1 h-4 gap-1 rounded-control px-1.5 text-meta hover:bg-transparent'
      : 'inline-flex gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-sm pointer-coarse:py-2.5 pointer-coarse:pl-2.5 pointer-coarse:pr-4',
    'transition-[color,background-color,scale] [transition-duration:var(--motion-quick),var(--motion-quick),var(--motion-snap)] ease-out active:scale-[0.98] motion-reduce:transition-none',
    'focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    className
  )

  const body = (
    <>
      {quiet ? (
        <ArrowLeft className="size-3.5 shrink-0" aria-hidden />
      ) : (
        <span aria-hidden className="bg-card border-border/80 flex size-6 shrink-0 items-center justify-center rounded-full border">
          <ArrowLeft className="size-3.5" />
        </span>
      )}
      <span className={cn('transition-opacity duration-quick ease-out motion-reduce:transition-none', quiet && 'min-w-0 truncate', pending && 'opacity-0')}>{label}</span>
    </>
  )

  if (href === undefined) {
    return (
      <button type="button" onClick={onClick} data-testid={testId} data-attr={dataAttr} className={shell}>
        {body}
      </button>
    )
  }

  return (
    <Link href={href} onClick={onClick} data-testid={testId} data-attr={dataAttr} className={shell}>
      {body}
    </Link>
  )
}
