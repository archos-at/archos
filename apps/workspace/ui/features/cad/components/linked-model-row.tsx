'use client'

import { useEffect, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { BusyButton } from '@/components/ui/busy-button'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import type { CadModelView } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useCadClient } from '../hooks/client-context'
import { useLiveResource } from '../hooks/use-live-resource'
import { problemOf, type CadProblem } from '../lib/client'
import { ShareOpenModel, useStateSaid } from './model-sharing'

/** One linked model: which project sees it, how far that project's copy is, and the press that halts it. */
export function LinkedModelRow({
  model,
  sharesModels,
  onChanged,
  onUnlink,
}: {
  model: CadModelView
  sharesModels: boolean
  onChanged: () => unknown
  onUnlink: () => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const projectId = model.linkedProjectId
  const { data, reload, replace } = useLiveResource(projectId, (signal) => client.models(projectId as string, signal))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<CadProblem | null>(null)
  useEffect(() => void reload(), [model, reload])
  const shared = (model.shares && data?.find((one) => one.id === model.linkedModelId)) || null

  const pause = async (): Promise<void> => {
    if (!projectId || !shared) return
    setBusy(true)
    setProblem(null)
    try {
      replace(await client.pause(projectId, shared.id, shared.sharing === 'on'))
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li
      className={cn(ROW_HAIRLINE, 'flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2')}
      data-testid="cad-linked-model"
      data-sharing={shared?.sharing}
    >
      <div className="min-w-48 flex-1">
        <p className="text-name truncate">{model.projectName || t('connect.untitled')}</p>
        <p className="text-meta text-muted-foreground truncate">{model.linkedProjectName}</p>
        {shared && <SharedState shared={shared} />}
        {!model.shares && <p className="text-meta text-muted-foreground">{t(sharesModels ? 'sharing.notShared' : 'sharing.off')}</p>}
        {problem && (
          <p role="alert" className="text-destructive text-sm">
            {t(`problems.${problem}`)}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {!model.shares && sharesModels && <ShareOpenModel model={model} onAnswered={onChanged} declines={false} />}
        {shared && shared.sharing !== 'off' && (
          <BusyButton
            type="button"
            variant="secondary"
            size="sm"
            busy={busy}
            busyLabel={t(shared.sharing === 'on' ? 'sharing.pause' : 'sharing.resume')}
            onClick={() => void pause()}
            data-attr="cad-model-pause"
          >
            {t(shared.sharing === 'on' ? 'sharing.pause' : 'sharing.resume')}
          </BusyButton>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={onUnlink} data-attr="cad-model-unlink">
          {t('connect.unlink')}
        </Button>
      </div>
    </li>
  )
}

function SharedState({ shared }: { shared: CadSharedModelView }): JSX.Element {
  const t = useTranslations(cadCopy)
  const said = useStateSaid()
  const state = shared.newest ? said(shared.newest) : t('sharing.none')
  const beside =
    shared.sharing === 'off'
      ? t('sharing.off')
      : shared.sharing === 'paused'
        ? t('sharing.paused')
        : shared.current
          ? t('sharing.current')
          : null
  return <p className="text-meta text-muted-foreground">{[state, beside].filter(Boolean).join(' · ')}</p>
}
