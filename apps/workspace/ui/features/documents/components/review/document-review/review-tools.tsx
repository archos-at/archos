'use client'

import type { JSX } from 'react'
import { ChevronsLeft, MessageSquarePlus, Ruler, type LucideIcon } from 'lucide-react'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import { ToolbarIconButton } from '@/components/ui/floating-toolbar'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { DocumentReview as ReviewState, ReviewTool } from '../../../hooks/use-document-review'
import { toolOffered } from '../../../lib/offered-tools'
import { useGuestAccess } from '../guests/guest-access'

type PaletteEntry = 'annotate' | 'measure' | 'chat'

/** Annotate takes a drag as an area and a click as a place; C and R still aim at one of them from the keyboard. */
const TOOLS: Array<{ entry: PaletteEntry; key: string; icon: LucideIcon | null; group: number }> = [
  { entry: 'annotate', key: 'C', icon: MessageSquarePlus, group: 0 },
  { entry: 'measure', key: 'M', icon: Ruler, group: 0 },
  { entry: 'chat', key: '/', icon: null, group: 1 },
]

const pressedFor = (entry: PaletteEntry, tool: ReviewTool, chatOpen: boolean): boolean =>
  entry === 'chat' ? chatOpen : entry === 'annotate' ? tool === 'point' || tool === 'region' : tool === entry

const offeredFor = (entry: PaletteEntry, review: ReviewState): boolean =>
  entry === 'chat' || toolOffered(entry === 'annotate' ? 'region' : entry, review) || (entry === 'annotate' && review.writable)

export function ReviewTools({
  review,
  chatOpen,
  onChat,
  variant,
  onFold,
  onAim,
}: {
  review: ReviewState
  chatOpen: boolean
  onChat: () => void
  variant: 'icons' | 'intro' | 'touch'
  onFold?: () => void
  onAim?: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const guest = useGuestAccess()
  // A guest's room posts nowhere, so what they would type there reaches nobody.
  const offered = TOOLS.filter(({ entry }) => offeredFor(entry, review) && !(entry === 'chat' && guest))
  return (
    <div role="group" aria-label={t('review.toolsLabel')} data-testid="review-tools" data-variant={variant} className="flex items-center gap-0.5">
      {offered.map(({ entry, key, icon: Icon, group }, index) => {
        const pressed = pressedFor(entry, review.tool, chatOpen)
        const name = t(`review.palette.${entry}`)
        const off = entry === 'annotate' && !review.canAnnotate ? t('review.revisions.older.annotateOnlyCurrent') : null
        const button = (
          <ToolbarIconButton
            data-testid={`review-tool-${entry}`}
            data-attr={`review-tool-${entry}`}
            aria-pressed={pressed}
            aria-keyshortcuts={key}
            aria-label={name}
            aria-disabled={off ? true : undefined}
            onClick={(event) => {
              if (off) return
              if (entry === 'chat') return onChat()
              const tool = entry === 'annotate' ? 'region' : entry
              review.setTool(pressed ? 'select' : tool)
              if (!pressed && tool !== 'measure' && event.detail === 0) onAim?.()
            }}
            className={cn(
              off && 'opacity-50 hover:bg-transparent',
              'aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:text-background',
              variant !== 'touch' && 'w-auto gap-1.5 px-2.5 text-[13px] font-medium @max-5xl:w-7 @max-5xl:px-0',
              variant === 'touch' && 'h-12 w-auto min-w-14 flex-col gap-0.5 px-1 pointer-coarse:size-auto pointer-coarse:h-12 pointer-coarse:min-w-14'
            )}
          >
            {Icon ? <Icon aria-hidden /> : <AgentGlyph size="xs" />}
            {variant !== 'touch' && (
              <>
                {/* The short name: the pill also carries the viewer's own controls. */}
                <span className="@max-5xl:sr-only">{name}</span>
                {variant === 'intro' && <Kbd className="h-4 min-w-4 px-1 text-meta @max-5xl:hidden">{key}</Kbd>}
              </>
            )}
            {variant === 'touch' && <span className="text-meta font-medium">{name}</span>}
          </ToolbarIconButton>
        )
        const divider = index > 0 && offered[index - 1].group !== group && (
          <span aria-hidden className="bg-border mx-1.5 h-5 w-px shrink-0" />
        )
        if (variant === 'touch') return <span key={entry} className="contents">{divider}{button}</span>
        return (
          <span key={entry} className="contents">
          {divider}
          <Tooltip>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent side="top">
              {off ?? (
                <>
                  {name} <Kbd className="ml-1">{key}</Kbd>
                </>
              )}
            </TooltipContent>
          </Tooltip>
          </span>
        )
      })}
      {variant === 'intro' && onFold && (
        <ToolbarIconButton
          aria-label={t('review.toolsIntroFold')}
          title={t('review.toolsIntroFold')}
          data-testid="review-tools-fold"
          className="@max-5xl:hidden"
          onClick={onFold}
        >
          <ChevronsLeft aria-hidden />
        </ToolbarIconButton>
      )}
    </div>
  )
}
