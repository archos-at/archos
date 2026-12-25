import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ItTextPlace, ItTextSentence } from './link-in-sentence'

const say = (itText: string) => `Ihre IT stellt es ein, wie es im ${itText} steht.`
const draw = (at?: 'here' | 'withAdmins' | 'nowhere') => {
  const sentence = <ItTextSentence say={say} data-attr="it-text" />
  render(<I18nProvider initialLocale="de">{at ? <ItTextPlace at={at}>{sentence}</ItTextPlace> : sentence}</I18nProvider>)
  return document.body.textContent
}

afterEach(cleanup)

describe('a sentence that names the text for the IT', () => {
  it('leads to the text where the page shows it', () => {
    draw()
    expect(screen.getByRole('link', { name: 'Text für die IT' })).toHaveAttribute('href', '#office-it-text')
  })

  it('tells someone who is not an administrator who sees the text, without a link to nowhere', () => {
    expect(draw('withAdmins')).toBe('Ihre IT stellt es ein, wie es im Text für die IT steht. Den Text für die IT sehen die Administratoren Ihres Büros auf dieser Seite.')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('names the text plainly where no installation file exists yet', () => {
    expect(draw('nowhere')).toBe('Ihre IT stellt es ein, wie es im Text für die IT steht.')
    expect(screen.queryByRole('link')).toBeNull()
  })
})
