'use client'

import { useState, type JSX, type ReactNode } from 'react'
import { Box } from 'lucide-react'
import { toast } from 'sonner'
import { saveModelSharing } from '@/adapters/api/model-states-client'
import { HTTP_OFFICE_CAD_CLIENT, type OfficeCadClient } from '@/adapters/api/office-cad-client'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { LoadError } from '@/components/ui/load-error'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useLiveResource } from '../hooks/use-live-resource'
import { CopiedModelRow } from './copied-model-row'

export interface OfficeCopiesCardProps {
  canEdit: boolean
  initial: boolean
  client?: OfficeCadClient
  save?: (on: boolean) => Promise<boolean>
}

const FACTS = ['what', 'not', 'when', 'where', 'who', 'long'] as const

/** What leaves the office's models: said in full, switched off here, and deleted model by model. */
export function OfficeCopiesCard({
  canEdit,
  initial,
  client = HTTP_OFFICE_CAD_CLIENT,
  save = saveModelSharing,
}: OfficeCopiesCardProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const [on, setOn] = useState(initial)
  const [saving, setSaving] = useState(false)
  const { data, problem, reload } = useLiveResource('office', (signal) => client.models(signal))

  const toggle = async (next: boolean): Promise<void> => {
    setOn(next)
    setSaving(true)
    try {
      setOn(await save(next))
      toast.success(t('office.copies.saved'))
      await reload()
    } catch {
      setOn(!next)
      toast.error(t('office.copies.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card data-testid="office-copies">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Box className="text-muted-foreground size-4" aria-hidden />
          {t('office.copies.title')}
        </CardTitle>
        <CardDescription>{t('office.copies.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <dl className="flex flex-col gap-3 text-sm sm:gap-2">
          {FACTS.map((fact) => (
            <Fact key={fact} label={t(`office.copies.facts.${fact}.label`)}>
              {t(`office.copies.facts.${fact}.text`)}
            </Fact>
          ))}
        </dl>
        <div className="flex flex-col gap-3" data-testid="model-sharing">
          <Field orientation="horizontal" className="sm:max-w-xl">
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="org-model-sharing">{t('office.copies.switch')}</FieldLabel>
              <FieldDescription>{t('office.copies.switchHint')}</FieldDescription>
            </div>
            <Switch
              id="org-model-sharing"
              checked={on}
              onCheckedChange={(next) => void toggle(next)}
              disabled={!canEdit || saving}
              aria-label={t('office.copies.switch')}
            />
          </Field>
          {!canEdit && <p className="text-muted-foreground text-xs">{t('office.copies.readOnly')}</p>}
        </div>
        <section className="flex flex-col gap-2">
          <SectionLabel as="h3">{t('office.copies.models')}</SectionLabel>
          {data === null ? (
            problem ? (
              <LoadError title={t('office.copies.failed')} description={t(`problems.${problem}`)} onRetry={reload} />
            ) : (
              <Skeleton className="h-20 w-full" />
            )
          ) : (
            <>
              {data.models.length === 0 && data.hidden === 0 && (
                <p className="text-muted-foreground text-sm">{t('office.copies.none')}</p>
              )}
              <ul className="flex flex-col">
                {data.models.map((model) => (
                  <CopiedModelRow key={model.id} model={model} client={client} onChanged={reload} />
                ))}
              </ul>
              {data.hidden > 0 && (
                <p className="text-muted-foreground text-sm">{t('office.copies.hidden', { count: data.hidden })}</p>
              )}
            </>
          )}
        </section>
      </CardContent>
    </Card>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex flex-col gap-x-4 sm:flex-row">
      <dt className="text-muted-foreground w-36 shrink-0">{label}</dt>
      <dd className="min-w-0 max-w-prose text-pretty">{children}</dd>
    </div>
  )
}
