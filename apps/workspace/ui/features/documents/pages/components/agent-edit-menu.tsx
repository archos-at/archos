'use client'

import { useRef, useState, type JSX } from 'react'
import { ChevronDown, FileDiff, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { PRODUCT_NAME } from '@/lib/brand'
import { formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { undoToast } from '../../lib/last-undo'
import { useChangesShown } from '../hooks/use-changes-shown'
import type { PageWriting } from '../hooks/use-page-writing'
import { undoAgentEdit, wasEditedSince } from '../lib/agent-edit'

/** Says that the agent wrote last, and shows or takes back what it changed when asked. */
export function AgentEditMenu({ writing }: { writing: PageWriting }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const { view, mayEdit } = writing
  const { agentEdit, editedAt } = view
  const changes = useChangesShown(writing)
  const [isBusy, setIsBusy] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  if (!agentEdit || !editedAt) return null

  const run = async (move: () => Promise<unknown>): Promise<void> => {
    setIsBusy(true)
    try {
      await move()
    } catch (error) {
      toast.error(t(wasEditedSince(error) ? 'agentEdit.editedSince' : 'agentEdit.failed'))
    } finally {
      setIsBusy(false)
    }
  }
  const undo = async (): Promise<void> => {
    const bringBack = await undoAgentEdit(view, agentEdit)
    toast.success(t('agentEdit.undone'), undoToast(t('agentEdit.bringBack'), () => run(bringBack)))
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={trigger}
        disabled={isBusy}
        className="hover:bg-hover hover:text-foreground data-[state=open]:bg-hover rounded-control -mr-1.5 flex min-h-6 items-center gap-1 px-1.5 whitespace-nowrap pointer-coarse:min-h-11"
        data-attr="page-agent-edit"
        data-testid="page-agent-edit"
      >
        <span>
          {t('agentEdit.changed', { productName: PRODUCT_NAME })}
          <span className={cn(view.parent && 'hidden @md/page:inline')}>, {formatRelativeTime(editedAt, locale, undefined, 'short')}</span>
        </span>
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          trigger.current?.focus({ preventScroll: true })
        }}
      >
        <DropdownMenuItem data-attr="page-agent-changes" data-testid="page-agent-changes" onSelect={() => (changes.isShown ? changes.hide() : void run(changes.show))}>
          <FileDiff aria-hidden />
          {t(changes.isShown ? 'agentEdit.hide' : 'agentEdit.show')}
        </DropdownMenuItem>
        {mayEdit && (
          <DropdownMenuItem data-attr="page-agent-undo" data-testid="page-agent-undo" onSelect={() => void run(undo)}>
            <Undo2 aria-hidden />
            {t('agentEdit.undo')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
