'use client'

import type { JSX } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { ConfidenceFinding } from '@/lib/conversations/confidence-check'
import { namesAPlace } from '../lib/finding-source'

export function ContradictedStatements({ findings }: { findings: readonly ConfidenceFinding[] }): JSX.Element | null {
  const t = useTranslations(chatCopy)
  if (findings.length === 0) return null
  return (
    <div className="border-base flex flex-col gap-2 border-t px-4 pt-3 pb-3" data-testid="derivation-contradictions">
      <SectionLabel>{t('confidence.againstRead.findingsLabel')}</SectionLabel>
      <ul className="flex flex-col gap-2 text-sm">
        {findings.map((finding) => (
          <li key={finding.statement} className="flex flex-col gap-0.5">
            <span>„{finding.statement}“</span>
            <span className="text-muted-foreground">
              {t('confidence.againstRead.problems.contradicted')}
              {finding.reason ? `: ${finding.reason}` : null}
            </span>
            {namesAPlace(finding.source) && (
              <span className="text-muted-foreground">
                {t('confidence.againstRead.checkedAgainst', { source: finding.source })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
