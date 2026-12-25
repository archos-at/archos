'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { saveOfficeReports } from '@/adapters/api/office-reports-client'
import { BusyButton } from '@/components/ui/busy-button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useLocale, useTranslations } from '@/i18n'
import { cadUpdatesCopy } from '@/i18n/namespaces/cad-updates'
import { CAD_TELEMETRY, type CadOfficeReports, type CadOfficeReportsStanding, type CadTelemetry } from '@/lib/cad/machine-telemetry'
import { formatMomentNamingToday } from '@/lib/format'
import { OFFICE_REPORTS_ANCHOR } from '../lib/office'
import { ItTextSentence } from './link-in-sentence'

export interface OfficeReportsCardProps {
  initial: CadOfficeReportsStanding
  canEdit: boolean
  save?: (choice: CadOfficeReports) => Promise<CadOfficeReportsStanding>
}

export function OfficeReportsCard({ initial, canEdit, save = saveOfficeReports }: OfficeReportsCardProps): JSX.Element {
  const t = useTranslations(cadUpdatesCopy)
  const { locale } = useLocale()
  const [standing, setStanding] = useState(initial)
  const [level, setLevel] = useState<CadTelemetry>(initial.level)
  const [saving, setSaving] = useState(false)
  const { set } = standing

  const store = async (): Promise<void> => {
    setSaving(true)
    try {
      setStanding(await save({ level }))
      toast.success(t('card.saved'))
    } catch {
      toast.error(t('card.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card id={OFFICE_REPORTS_ANCHOR} className="scroll-mt-6" data-testid="office-reports">
      <CardHeader>
        <CardTitle>{t('reports.title')}</CardTitle>
        <CardDescription className="text-pretty">{t('reports.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <RadioGroup value={level} onValueChange={(value) => setLevel(value as CadTelemetry)} disabled={!canEdit || saving} aria-label={t('reports.title')}>
          {CAD_TELEMETRY.map((value) => (
            <div key={value} className="flex items-center gap-3">
              <RadioGroupItem value={value} id={`office-reports-${value}`} data-attr={`office-reports-${value}`} />
              <Label htmlFor={`office-reports-${value}`}>{t(`reports.${value}`)}</Label>
            </div>
          ))}
        </RadioGroup>
        <p className="text-muted-foreground text-sm text-pretty">
          <ItTextSentence say={(itText) => t('reports.perComputer', { itText })} data-attr="office-reports-it-text" />
        </p>
        {canEdit ? (
          <div>
            <BusyButton type="button" size="sm" busy={saving} busyLabel={t('card.saving')} disabled={level === standing.level} onClick={() => void store()} data-attr="office-reports-save">
              {t('card.save')}
            </BusyButton>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">{t('card.readOnly')}</p>
        )}
        {set && (
          <p className="text-meta text-muted-foreground">
            {set.by
              ? t('card.chosenBy', { name: set.by, time: formatMomentNamingToday(set.chosenAt, locale) })
              : t('card.chosen', { time: formatMomentNamingToday(set.chosenAt, locale) })}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
