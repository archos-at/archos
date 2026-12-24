'use client'

import { useEffect, useState, type JSX } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { useArrival } from '@/hooks/use-arrival'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { isSentHere, type CadSharedModelView } from '@/lib/cad/states/state-wire'
import { CLAUSE_JOIN } from '@/lib/format'
import type { CadModelView } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useCadClient } from '../hooks/client-context'
import { useCopyStanding } from '../hooks/use-copy-standing'
import { useLiveResource } from '../hooks/use-live-resource'
import { problemOf, type CadProblem } from '../lib/client'
import { modelAnchorOf, modelFileHref } from '../lib/office'
import { CopySwitch } from './copy-switch'
import { CopyingSentence } from './copying-sentence'
import { ShareOpenModel } from './model-sharing'

/** One open model: its project, how far the copy there is, and the switch that stops the copying. */
export function LinkedModelRow({
  model,
  sharesModels,
  onChanged,
  onUnlink,
}: {
  model: CadModelView
  sharesModels: boolean
  onChanged: () => unknown
  onUnlink: () => Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const projectId = model.linkedProjectId
  const { data, reload, replace } = useLiveResource(projectId, (signal) => client.models(projectId as string, signal))
  const [wrong, setWrong] = useState(false)
  const [problem, setProblem] = useState<CadProblem | null>(null)
  useEffect(() => void reload(), [model, reload])
  const shared = (model.shares && data?.find((one) => one.id === model.linkedModelId)) || null
  const name = model.projectName || t('connect.untitled')
  const anchor = modelAnchorOf(model.projectKey)
  const arrived = useArrival<HTMLLIElement>(anchor)

  const copy = async (on: boolean): Promise<void> => {
    if (!projectId || !shared) return
    setProblem(null)
    try {
      replace(await client.pause(projectId, shared.id, !on))
    } catch (error) {
      setProblem(problemOf(error))
    }
  }

  return (
    <li
      ref={arrived}
      id={anchor}
      className={cn(ROW_HAIRLINE, 'target:bg-hover flex min-h-14 scroll-mt-6 flex-wrap items-center gap-x-3 gap-y-1 py-2')}
      data-testid="cad-linked-model"
      data-copying={shared?.standing.copying.kind}
    >
      <div className="min-w-48 flex-1">
        <p className="text-name [overflow-wrap:anywhere]">{name}</p>
        <div className="text-meta text-muted-foreground flex flex-wrap items-center gap-x-2">
          <span className="min-w-0 [overflow-wrap:anywhere]">{t('office.copies.inProject', { project: model.linkedProjectName ?? '' })}</span>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="text-muted-foreground h-auto p-0 text-xs"
            onClick={() => setWrong(true)}
            data-attr="cad-model-unlink"
          >
            {t('connect.wrongProject')}
          </Button>
        </div>
        {shared && <CopyState shared={shared} projectId={projectId} />}
        {!model.shares && <p className="text-meta text-muted-foreground">{t(sharesModels ? 'sharing.notShared' : 'sharing.off')}</p>}
        {problem && (
          <p role="alert" className="text-destructive text-sm">
            {t(`problems.${problem}`)}
          </p>
        )}
      </div>
      {!model.shares && sharesModels && <ShareOpenModel model={model} onAnswered={onChanged} declines={false} />}
      {shared && isSentHere(shared.standing.copying) && <CopySwitch model={name} on={shared.standing.copying.kind === 'on'} onChange={copy} />}
      {shared && <CopyingSentence standing={shared.standing} />}
      <ConfirmDialog
        open={wrong}
        onOpenChange={setWrong}
        tone="default"
        title={t('connect.wrongTitle', { model: name, project: model.linkedProjectName ?? '' })}
        description={t('connect.wrongBody')}
        confirmLabel={t('connect.wrongAction')}
        cancelLabel={t('connect.cancel')}
        onConfirm={onUnlink}
        confirmTestId="cad-model-unlink-confirm"
      />
    </li>
  )
}

/** Which versions came and when: the newest here, every one of them a press away in the project's files. */
function CopyState({ shared, projectId }: { shared: CadSharedModelView; projectId: string | null }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { version, stopped } = useCopyStanding()(shared.standing)
  const { kind } = shared.standing.copying
  const beside = kind === 'office-off' || kind === 'not-sent' ? stopped : kind === 'on' && shared.current ? t('sharing.current') : null
  const versions = projectId && shared.documentId && shared.standing.newest ? modelFileHref(projectId, shared.documentId) : null
  return (
    <p className="text-meta text-muted-foreground" data-testid="cad-copy-state">
      {[version, beside].filter(Boolean).join(CLAUSE_JOIN)}
      {versions && (
        <>
          {CLAUSE_JOIN}
          <Link href={versions} className="underline underline-offset-4" data-attr="cad-model-versions">
            {t('sharing.versions')}
          </Link>
        </>
      )}
    </p>
  )
}
