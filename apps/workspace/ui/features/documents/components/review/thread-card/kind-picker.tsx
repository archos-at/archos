'use client'

import { ChevronDown, CircleHelp, Diff, MessageSquareText, TriangleAlert } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { PERSON_KINDS, type AnnotationKind, type PersonKind } from '@/lib/annotations/types'

export const KIND_ICONS: Record<AnnotationKind, typeof TriangleAlert> = {
  hint: MessageSquareText,
  question: CircleHelp,
  defect: TriangleAlert,
  change: Diff,
}

/** The composer's kind: "Correction ▾". */
export function KindMenu({ value, onChange }: { value: PersonKind; onChange: (kind: PersonKind) => void }) {
  const t = useTranslations(filesCopy)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="text-muted-foreground hover:text-foreground hover:bg-hover inline-flex h-7 items-center gap-1 rounded-sm px-1.5 text-[13px] pointer-coarse:h-11"
        aria-label={t('annotations.kind')}
        data-attr="review-draft-kind"
        data-testid="review-draft-kind"
      >
        {t(`annotations.kinds.${value}`)}
        <ChevronDown className="size-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as PersonKind)}>
          {PERSON_KINDS.map((kind) => {
            const Icon = KIND_ICONS[kind]
            return (
              <DropdownMenuRadioItem key={kind} value={kind} data-testid={`thread-kind-${kind}`}>
                <Icon className="size-3.5" aria-hidden />
                {t(`annotations.kinds.${kind}`)}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
