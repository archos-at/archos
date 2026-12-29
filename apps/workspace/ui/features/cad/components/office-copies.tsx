'use client'

import { useEffect, type JSX } from 'react'
import { Box } from 'lucide-react'
import { HTTP_OFFICE_CAD_CLIENT, type OfficeCadClient } from '@/adapters/api/office-cad-client'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { LoadError } from '@/components/ui/load-error'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useArrival, useOpenedByArrival } from '@/hooks/use-arrival'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { copyRule } from '@/lib/cad/copy-rule'
import { OfficeCopyingChoice, OfficeCopyingSwitch, useOfficeCopying } from '../hooks/office-copying'
import { useLiveResource } from '../hooks/use-live-resource'
import { COPIES_ANCHOR } from '../lib/office'
import { CopiedModelRow, modelsByName } from './copied-model-row'
import { Fact } from './fact'
import { MoreInPlace } from './more-in-place'
import { usePlaceName } from './place-link'

export interface OfficeCopiesCardProps {
  storedIn: string
  client?: OfficeCadClient
}

const FACTS = ['what', 'not', 'when', 'where', 'who', 'long', 'leaving'] as const

/** What leaves the office's models: said in full, switched off here, and deleted model by model. */
export function OfficeCopiesCard({ storedIn, client = HTTP_OFFICE_CAD_CLIENT }: OfficeCopiesCardProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const { canEdit, saved } = useOfficeCopying()
  const { data, problem, reload } = useLiveResource('office', (signal) => client.models(signal))
  const [factsOpen, setFactsOpen] = useOpenedByArrival(COPIES_ANCHOR)
  useEffect(() => {
    if (saved > 0) void reload()
  }, [saved, reload])

  return (
    <Card ref={useArrival(COPIES_ANCHOR)} id={COPIES_ANCHOR} data-testid="office-copies" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Box className="text-muted-foreground size-4" aria-hidden />
          {nameOf('officeCopies')}
        </CardTitle>
        <CardDescription>{t('office.copies.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <MoreInPlace label={t('office.copies.factsMore')} open={factsOpen} onOpenChange={setFactsOpen} data-attr="office-copies-facts">
          <dl className="flex flex-col gap-3 text-sm sm:gap-2">
            {FACTS.map((fact) => (
              <Fact key={fact} label={t(`office.copies.facts.${fact}.label`)}>
                {t(`office.copies.facts.${fact}.text`, { place: storedIn, rule: copyRule(t) })}
              </Fact>
            ))}
          </dl>
        </MoreInPlace>
        <div className="flex flex-col gap-3" data-testid="model-sharing">
          <Field orientation="horizontal">
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="org-model-sharing">{t('office.copies.switch')}</FieldLabel>
              <OfficeCopyingChoice className="text-sm" />
              <FieldDescription>{t('office.copies.switchHint', { switch: t('sharing.switch') })}</FieldDescription>
            </div>
            <OfficeCopyingSwitch id="org-model-sharing" />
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
            <div className="arrives flex flex-col gap-2">
              {data.models.length === 0 && data.hidden === 0 && (
                <p className="text-muted-foreground text-sm">{t('office.copies.none')}</p>
              )}
              <ul className="flex flex-col">
                {modelsByName(data.models).map((model) => (
                  <CopiedModelRow key={model.name} model={model} client={client} onChanged={reload} />
                ))}
              </ul>
              {data.hidden > 0 && (
                <p className="text-muted-foreground text-sm">{t('office.copies.hidden', { count: data.hidden })}</p>
              )}
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  )
}
