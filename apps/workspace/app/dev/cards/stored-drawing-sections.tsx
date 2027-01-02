import { AnswerCardItem } from '@/features/cards/components/AnswerCards'
import { STORED_DRAWING_CARDS } from '@/features/cards/stored-drawings.fixtures'
import { Section } from './gallery-section'

export function StoredDrawingSections() {
  return (
    <>
      {STORED_DRAWING_CARDS.map((card, index) => (
        <Section key={index} id={card.type === 'stored_drawing' ? card.drawing.type : card.type}>
          <AnswerCardItem card={card} index={index} />
        </Section>
      ))}
    </>
  )
}
