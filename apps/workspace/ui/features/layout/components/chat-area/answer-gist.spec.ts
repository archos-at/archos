// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { ChatMessage } from '@/features/chat/types'
import { answerGist } from './chat-area-helpers'

const gist = (content: string) => answerGist({ content } as ChatMessage)

describe('answerGist', () => {
  test.each([
    'Nach § 3 Abs. 2 der Bauordnung sind 90 cm nötig.',
    'Laut Art. IV Z. 3 lit. a genügt eine Stiege.',
    'Gem. Bauordnung reicht z. B. ein Handlauf.',
    'Z. B. Handläufe sind beidseitig nötig.',
    'Am 5. Mai wurde der Plan freigegeben.',
    'A second exit is needed, e.g. Stair B on the north side.',
  ])('reads past the abbreviation in "%s"', (sentence) => {
    expect(gist(`${sentence} Danach folgt mehr.`)).toBe(sentence)
  })

  test.each(['Ja.', 'Die Antwort ist ja.', 'Das Podest ist mindestens 1,20 m.', 'Geht das?'])(
    'stops after "%s"',
    (sentence) => {
      expect(gist(`${sentence} Danach folgt mehr.`)).toBe(sentence)
    }
  )
})
