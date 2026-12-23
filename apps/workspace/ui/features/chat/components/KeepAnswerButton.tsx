'use client'

import { useRef, useState, type JSX, type RefObject } from 'react'
import dynamic from 'next/dynamic'
import { Check, ChevronDown, NotebookText } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { KeepAnswer } from '../hooks/use-keep-answer'

const PagePicker = dynamic(() => import('@/features/documents/pages/components/page-picker').then((module) => module.PagePicker), {
  ssr: false,
  loading: () => <div className="h-32" aria-busy="true" />,
})

interface PickPageProps {
  keep: KeepAnswer
  nearProjectId: string | null
  /** The button it opens at, which takes the focus back unless something else has it by then. */
  opener: RefObject<HTMLButtonElement | null>
}

/** The list of pages an answer can be added to. Mounted from the first time it is asked for: a chat holds many answers. */
export function PickPageForAnswer({ keep, nearProjectId, opener }: PickPageProps): JSX.Element | null {
  const t = useTranslations(chatCopy)
  const [asked, setAsked] = useState(keep.picking)
  if (keep.picking && !asked) setAsked(true)
  if (!asked) return null
  return (
    <Popover open={keep.picking} onOpenChange={keep.setPicking}>
      <PopoverAnchor virtualRef={opener as RefObject<HTMLButtonElement>} />
      <PopoverContent
        align="end"
        className="rounded-surface w-80 max-w-[calc(100vw-2rem)] p-1 motion-reduce:animate-none"
        aria-label={t('answerPage.add')}
        data-testid="answer-page-picker"
        onInteractOutside={(event) => {
          if (event.target instanceof Node && opener.current?.contains(event.target)) event.preventDefault()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (document.activeElement === document.body) opener.current?.focus()
        }}
      >
        <PagePicker label={t('answerPage.add')} nearProjectId={nearProjectId} holding={keep.holding} onPick={keep.addTo} />
      </PopoverContent>
    </Popover>
  )
}

interface KeepAnswerButtonProps {
  keep: KeepAnswer
  projectId: string | null
  iconClassName: string
  wordClassName: string
}

/** Keeps an answer as a page in one press; the arrow beside it leads to the pages it can be added to. */
export function KeepAnswerButton({ keep, projectId, iconClassName, wordClassName }: KeepAnswerButtonProps): JSX.Element {
  const t = useTranslations(chatCopy)
  const opener = useRef<HTMLButtonElement>(null)
  const { saved, busy } = keep
  const busyClass = busy && 'cursor-progress opacity-50'
  const icon = <NotebookText className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />

  const picker = <PickPageForAnswer keep={keep} nearProjectId={projectId} opener={opener} />

  if (!keep.maySave && !saved) {
    return (
      <>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              ref={opener}
              data-attr="answer-page-add"
              data-testid="answer-page-add"
              type="button"
              aria-label={t('answerPage.add')}
              aria-haspopup="dialog"
              aria-expanded={keep.picking}
              aria-busy={busy || undefined}
              onClick={() => !busy && keep.setPicking(!keep.picking)}
              className={cn(iconClassName, busyClass)}
            >
              {icon}
            </button>
          </TooltipTrigger>
          <TooltipContent>{t('answerPage.add')}</TooltipContent>
        </Tooltip>
        {picker}
      </>
    )
  }

  return (
    <span className="inline-flex items-center">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            data-attr={saved ? 'answer-page-open' : 'answer-page-save'}
            data-testid={saved ? 'answer-page-open' : 'answer-page-save'}
            type="button"
            aria-label={saved ? undefined : t('answerPage.save')}
            aria-busy={busy || undefined}
            onClick={keep.saveOrOpen}
            className={cn(saved ? wordClassName : iconClassName, busyClass)}
          >
            {saved ? (
              <>
                <Check className="size-3.5" aria-hidden="true" />
                {t('answerPage.openPage')}
              </>
            ) : (
              icon
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-56">{t(saved ? 'answerPage.saved' : 'answerPage.save')}</TooltipContent>
      </Tooltip>
      <ActionMenu
        mode="dropdown"
        entries={keep.entries}
        trigger={
          <button
            ref={opener}
            data-attr="answer-page-more"
            data-testid="answer-page-more"
            type="button"
            aria-label={t('answerPage.more')}
            className={cn(iconClassName, 'w-4')}
          >
            <ChevronDown className="size-3 pointer-coarse:size-4" aria-hidden="true" />
          </button>
        }
      />
      {picker}
    </span>
  )
}
