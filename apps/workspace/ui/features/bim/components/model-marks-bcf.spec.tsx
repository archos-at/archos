import { describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import type { ModelMarks } from '../hooks/use-model-marks'
import { ModelMarksBcf } from './model-marks-bcf'

const marks = { documentId: 'doc_1', marks: [{ status: 'open' }], review: { canAnnotate: true } } as unknown as ModelMarks

describe('ModelMarksBcf', () => {
  it('gives each download and the import a mark, so their words stand with the choices above', async () => {
    render(<ModelMarksBcf marks={marks} />)
    await userEvent.click(screen.getByTestId('marks-bcf'))

    const actions = await screen.findAllByRole('menuitem')
    expect(actions).toHaveLength(3)
    expect(actions.filter((action) => !action.querySelector('svg'))).toEqual([])
  })
})
