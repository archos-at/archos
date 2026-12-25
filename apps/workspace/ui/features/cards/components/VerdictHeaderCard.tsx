import { type FC } from 'react'
import { Gavel } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { SectionLabel } from '@/components/ui/section-label'
import { cn } from '@/lib/utils'
import { NormRefFooter } from '../schematics/kit'
import type { NormReferenceData } from '@/shared/cards/schemas'
import { CARD_SHELL } from './card-chrome'

interface VerdictHeaderCardProps {
  verdict: string
  subject: string
  reference?: NormReferenceData | null
  flat?: boolean
}

const LONG_VERDICT = 24

export const VerdictHeaderCard: FC<VerdictHeaderCardProps> = ({
  verdict,
  subject,
  reference,
  flat = false,
}) => {
  const text = verdict ?? ''

  const body = (
    <>
      <SectionLabel icon={Gavel}>{subject}</SectionLabel>

      {/* `hyphens-auto break-words` is not belt-and-braces, it is the phone.
          „Hauptgeschoßfußbodenoberkante" is one 29-character token and at 24px
          it is wider than the whole 314px column, so with only `text-balance`
          it ran straight out of the card. Hyphenation breaks it properly where
          the browser knows German (the document carries `lang`), and the hard
          break is the guarantee that nothing ever overflows the card. */}
      <p
        className={cn(
          'hyphens-auto break-words text-balance text-foreground',
          text.length > LONG_VERDICT ? 'card-figure-24' : 'card-figure-30',
        )}
      >
        {text}
      </p>

      <NormRefFooter reference={reference} bare={flat} />
    </>
  )

  if (flat) {
    return <div className="flex flex-col gap-2.5">{body}</div>
  }

  return <Card className={cn(CARD_SHELL, 'gap-2.5 p-5')}>{body}</Card>
}
