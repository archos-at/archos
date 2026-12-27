'use client'

import type { JSX } from 'react'
import { SpendTrendChart } from '@/components/charts/spend-trend-chart'
import { SettingsPanel } from '@/components/settings/settings-panel'
import { useTranslations, type Translator } from '@/i18n'
import { settingsCopy } from '@/i18n/namespaces/settings'

export interface ProjectActivityView {
  questionsThisMonth: number
  peopleThisMonth: number
  daily: Array<{ day: string; questions: number }>
}

export function askedLine({ questionsThisMonth, peopleThisMonth }: ProjectActivityView, t: Translator): string {
  if (questionsThisMonth === 0) return t('project.overview.activity.none')
  return t('project.overview.activity.asked', { questions: questionsThisMonth, people: peopleThisMonth })
}

export function ActivityPanel({ activity }: { activity: ProjectActivityView }): JSX.Element {
  const t = useTranslations(settingsCopy)
  return (
    <SettingsPanel
      title={t('project.overview.activity.label')}
      description={`${t('project.overview.activity.thisMonth')}: ${askedLine(activity, t)}`}
      data-testid="usage-activity"
    >
      <SpendTrendChart
        points={activity.daily.map((point) => ({ day: point.day, value: point.questions, events: point.questions }))}
        formatValue={(count) => t('project.overview.activity.questions', { count })}
        emptyLabel={t('project.overview.activity.empty')}
      />
    </SettingsPanel>
  )
}
