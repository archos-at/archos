'use client'

import { useState, type DragEvent, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { CircleAlert } from 'lucide-react'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { NEW_PERSONAL_CHAT_HREF } from '@/components/shell/rail-mode'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { cn } from '@/lib/utils'
import { carryToChat } from '@/shared/carried-to-chat'
import { takeLookFiles } from '../lib/look-files'
import { LookFileButton } from './look-file-button'
import { LookStage } from './look-stage'

const STACKED = 'max-sm:h-11 max-sm:w-full'

export const chatFor = (projectId?: string): string =>
  projectId ? `/app/projects/${encodeURIComponent(projectId)}/chat?new=1` : NEW_PERSONAL_CHAT_HREF

/** The page while the office or project has no look of its own: what files look like now, and one way to change that. */
export function LookInvitation({
  design,
  projectId,
  officeName,
  canManage,
  designsInChat,
  creating,
  onCreate,
}: {
  design: DesignJson
  projectId?: string
  officeName: string | null
  canManage: boolean
  designsInChat: boolean
  creating: boolean
  onCreate: () => void
}): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const router = useRouter()
  const [dragging, setDragging] = useState(false)
  const [refused, setRefused] = useState<readonly string[]>([])
  const kind = projectId ? 'project' : 'office'
  const takesFiles = canManage && designsInChat

  const start = (files: File[]): void => {
    carryToChat({ files, message: t(files.length > 0 ? `ask.fromFile.${kind}` : `ask.create.${kind}`) })
    router.push(chatFor(projectId))
  }
  const over = (event: DragEvent): void => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    setDragging(true)
  }
  const leave = (event: DragEvent): void => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
  }
  const drop = async (event: DragEvent): Promise<void> => {
    event.preventDefault()
    setDragging(false)
    const dropped = await takeLookFiles(Array.from(event.dataTransfer.files))
    setRefused(dropped.refused)
    if (dropped.taken.length > 0) start(dropped.taken)
  }

  const title = projectId
    ? t('invite.project')
    : officeName
      ? t('invite.office', { office: officeName })
      : t('invite.officeUnnamed')

  return (
    <div className="flex max-w-[44rem] flex-col gap-6" data-testid="look-invitation">
      <div
        className="relative"
        {...(takesFiles ? { onDragOver: over, onDragLeave: leave, onDrop: (event: DragEvent) => void drop(event) } : {})}
      >
        <LookStage design={design} className={cn('sm:p-8', dragging && 'ring-foreground ring-2')} />
        {dragging ? (
          <p className="animate-arrive bg-desk/80 rounded-surface pointer-events-none absolute inset-0 grid place-items-center text-lg font-medium">
            {t('invite.drop')}
          </p>
        ) : null}
      </div>
      {canManage ? (
        <div className="arrives flex flex-col gap-4">
          <Arrival>
            {refused.length > 0 ? (
              <p role="alert" className="text-destructive flex items-start gap-1.5 text-sm" data-testid="look-files-refused">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                {t('invite.notReadable', { files: refused.join(', ') })}
              </p>
            ) : null}
          </Arrival>
          <h2 className="text-xl font-medium text-balance">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {designsInChat ? (
              <>
                <LookFileButton className={STACKED} onFiles={start} onRefused={setRefused} />
                <Button
                  variant="secondary"
                  className={STACKED}
                  data-attr="appearance-chat-open"
                  onClick={() => start([])}
                >
                  {t('invite.withoutFile')}
                </Button>
                <BusyButton
                  variant="link"
                  className={STACKED}
                  data-attr="appearance-system-create"
                  busy={creating}
                  busyLabel={t('invite.creating')}
                  onClick={onCreate}
                >
                  {t('invite.byHand')}
                </BusyButton>
              </>
            ) : (
              <BusyButton
                className={STACKED}
                data-attr="appearance-system-create"
                busy={creating}
                busyLabel={t('invite.creating')}
                onClick={onCreate}
              >
                {t('invite.byHandOnly')}
              </BusyButton>
            )}
          </div>
        </div>
      ) : (
        <p className="arrives text-muted-foreground text-sm" data-testid="design-system-read-only">
          {t(`readOnly.${kind}`)}
        </p>
      )}
    </div>
  )
}
