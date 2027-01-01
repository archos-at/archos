'use client'

import { useLayoutEffect, useRef, type JSX } from 'react'
import { ImageOff, TriangleAlert } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatCount } from '@/lib/format'
import { useElementWords } from '../hooks/use-element-words'
import type { ChangedStory } from '../lib/changed-stories'

/** One tab for each story a change reaches, with how many elements change there. */
export function StoryTabs({
  stories,
  shown,
  onShow,
}: {
  stories: readonly ChangedStory[]
  shown: number
  onShow: (story: number) => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const words = useElementWords()
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[data-state="on"]')
    if (row.current && on) row.current.scrollLeft = on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2
  }, [shown])
  return (
    <ToggleGroup
      ref={row}
      type="single"
      segmented
      className="relative"
      aria-label={t('plan.stories')}
      value={String(shown)}
      onValueChange={(next: string) => next && onShow(Number(next))}
      data-testid="cad-story-tabs"
    >
      {stories.map((one) => {
        const name = words.story(one)
        const count = words.count(null, one.elements)
        return (
          <ToggleGroupItem
            key={one.story}
            value={String(one.story)}
            size="sm"
            onFocus={({ currentTarget }) => currentTarget.matches(':focus-visible') && currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}
            className="shrink-0 gap-1.5 px-[10px] text-xs whitespace-nowrap"
            aria-label={[name, count, !one.plan && t('plan.noPicture'), one.needsALook && t('plan.needsALook')].filter(Boolean).join(', ')}
            data-attr="cad-change-story"
          >
            {name}
            <span className="text-muted-foreground tabular-nums">{formatCount(one.elements, locale)}</span>
            {!one.plan && <ImageOff className="text-muted-foreground size-3.5" aria-hidden />}
            {one.needsALook && <TriangleAlert className="text-warning size-3.5" aria-hidden />}
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
