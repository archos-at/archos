import type { ReactNode } from 'react'
import { AnswerCards } from '@/features/cards/components/AnswerCards'
import type { AnswerCard } from '@/shared/cards/schemas'
import { DEMO_PAGE } from '../_fixtures/fake-pages'
import { Section } from './gallery-section'

const page = (documentId: string, change: 'made' | 'changed', title: string | null = null, icon: string | null = null): AnswerCard => ({
  type: 'page',
  document_id: documentId,
  change,
  title,
  icon,
})

const MADE = page(DEMO_PAGE.minutes, 'made', 'Bauherrengespräch', '🏗️')
const CHANGED = page(DEMO_PAGE.roof, 'changed')
const SEVERAL = [
  MADE,
  CHANGED,
  page(DEMO_PAGE.own, 'made'),
  page(DEMO_PAGE.gone, 'made', 'Alte Fassung der Begehung', '📌'),
  page(DEMO_PAGE.office, 'changed'),
  page(DEMO_PAGE.costs, 'made'),
  page(DEMO_PAGE.schedule, 'made'),
]

const Phone = ({ children }: { children: ReactNode }) => <div className="w-[358px] max-w-full">{children}</div>

export function PageCardSections({ ready }: { ready: boolean }) {
  if (!ready) return null
  return (
    <>
      <Section id="page">
        <AnswerCards cards={[MADE]} />
      </Section>
      <Section id="page-changed">
        <AnswerCards cards={[CHANGED]} />
      </Section>
      <Section id="page-personal">
        <AnswerCards cards={[page(DEMO_PAGE.own, 'made')]} />
      </Section>
      <Section id="page-office-empty">
        <AnswerCards cards={[page(DEMO_PAGE.office, 'changed'), page(DEMO_PAGE.empty, 'made')]} />
      </Section>
      <Section id="page-gone">
        <AnswerCards cards={[page(DEMO_PAGE.gone, 'made', 'Alte Fassung der Begehung', '📌')]} />
      </Section>
      <Section id="page-unread">
        <AnswerCards cards={[page(DEMO_PAGE.unread, 'changed', 'Kostenstand', '📊')]} />
      </Section>
      <Section id="page-several">
        <AnswerCards cards={SEVERAL} />
      </Section>
      <Section id="page-phone-width">
        <Phone>
          <AnswerCards cards={[page(DEMO_PAGE.own, 'made')]} />
        </Phone>
        <Phone>
          <AnswerCards cards={SEVERAL.slice(0, 3)} />
        </Phone>
      </Section>
      <Section id="page-dark">
        <div className="dark bg-background text-foreground flex flex-col gap-3 p-4">
          <AnswerCards cards={[MADE, page(DEMO_PAGE.gone, 'made', 'Alte Fassung der Begehung')]} />
          <AnswerCards cards={SEVERAL.slice(0, 3)} />
        </div>
      </Section>
    </>
  )
}
