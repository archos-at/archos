'use client'

import { useState, type JSX } from 'react'
import { FolderOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { useCadClient } from '../hooks/client-context'
import type { ChangeOnCard } from '../lib/change-decision'

type Opening = 'idle' | 'working' | 'failed'

/** The file lies on the computer of the CAD program, so a web link cannot reach it: that program opens its folder. */
export function OpenFolder({ change: { id, projectId }, path }: { change: Pick<ChangeOnCard, 'id' | 'projectId'>; path: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const [state, setState] = useState<Opening>('idle')
  const isWorking = state === 'working'
  const open = async (): Promise<void> => {
    if (isWorking) return
    setState('working')
    setState(await client.reveal(projectId, id, path).then(() => 'idle' as const, () => 'failed' as const))
  }
  return (
    <span className="flex flex-col items-start gap-0.5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-disabled={isWorking || undefined}
        aria-busy={isWorking || undefined}
        className={cn(WRAPPING_LABEL.sm, '-ml-2 px-2')}
        onClick={() => void open()}
        data-attr="cad-open-folder"
      >
        <FolderOpen aria-hidden />
        <StackedLabel busy={isWorking} idle={t('change.reveal')} working={t('change.revealing')} />
      </Button>
      <span role="status" className="text-sm empty:hidden">{state === 'failed' && t('change.notRevealed')}</span>
    </span>
  )
}
