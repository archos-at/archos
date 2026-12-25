import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/i18n'
import { buildSessionRecordingOptions } from '@/lib/analytics/posthog'
import { StoryPicture } from './story-picture'

const column = (guid: string, x: number) => ({
  guid, type: 'Column', closed: true, role: 'changed' as const, base: 0, height: 2.8,
  points: [[x, 0], [x + 0.3, 0], [x + 0.3, 0.3], [x, 0.3]] as [number, number][],
})
const plan = { story: 0, storyName: 'EG', shapes: [column('guid-1', 0), column('guid-2', 5)] }
const picture = (words?: ReadonlyMap<string, readonly string[]>, belongsTo = 'a') => (
  <I18nProvider initialLocale="de" fixedLocale>
    <StoryPicture belongsTo={belongsTo} plan={plan} label="EG" toneOf={() => 'changes'} words={words} />
  </I18nProvider>
)

describe('the picture of a story', () => {
  it('is a blank box in a session replay, flat and in space, for it draws the model', () => {
    const blocked = buildSessionRecordingOptions(1).blockSelector ?? ''
    render(picture())
    expect(screen.getByTestId('cad-story-picture').matches(blocked)).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: '3D' }))
    expect(screen.getByTestId('cad-story-space').closest(blocked)).not.toBeNull()
  })

  it('stays the view a person looks at when the change is taken back and its values go', () => {
    const { rerender } = render(picture(new Map([['guid-1', ['30 cm']]])))
    expect(screen.getByRole('radio', { name: 'Grundriss' })).toHaveAttribute('aria-checked', 'true')
    rerender(picture())
    expect(screen.queryByTestId('cad-story-space')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: '3D' }))
    expect(screen.getByTestId('cad-story-space')).toBeInTheDocument()
  })

  it('names the button that turns the view in words, not by its icon alone', () => {
    render(picture())
    fireEvent.click(screen.getByRole('radio', { name: '3D' }))
    expect(screen.getByRole('button', { name: 'Ansicht drehen' })).toHaveTextContent('Ansicht drehen')
  })

  it('opens the way the person left it when the card is drawn anew', () => {
    const words = new Map([['guid-1', ['30 cm']]])
    const { unmount } = render(picture(words, 'accepted'))
    fireEvent.click(screen.getByRole('radio', { name: '3D' }))
    unmount()
    render(picture(words, 'accepted'))
    expect(screen.getByTestId('cad-story-space')).toBeInTheDocument()
  })
})
