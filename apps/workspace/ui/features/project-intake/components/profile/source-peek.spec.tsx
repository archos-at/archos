import { render, screen } from '@/test-utils'
import { describe, expect, it } from 'vitest'
import { SourcePeek } from './source-peek'

const evidence = (fileName: string) => [{ kind: 'document' as const, fileName, page: 3, quote: '**Sechs** [Geschoße](/app/files/1)' }]

describe('SourcePeek', () => {
  it('names the page of a PDF, and of a Markdown document only the document', () => {
    render(
      <>
        <SourcePeek label="Geschoße" evidence={evidence('Baubeschreibung.pdf')} />
        <SourcePeek label="Geschoße" evidence={evidence('Notiz.md')} />
      </>
    )
    expect(screen.getAllByTestId('source-peek').map((chip) => chip.textContent)).toEqual(['Baubeschreibung · p. 3', 'Notiz'])
  })
})
