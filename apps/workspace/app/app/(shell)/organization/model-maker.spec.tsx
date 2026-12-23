import { render, screen } from '@/test-utils'
import { describe, expect, test } from 'vitest'
import { ModelMaker } from './model-maker'

describe('ModelMaker', () => {
  test('says in words which company makes the model behind a code, and its country', () => {
    render(<ModelMaker modelId="anthropic/claude-opus-5.5" />)
    expect(screen.getByTestId('model-maker')).toHaveTextContent('From Anthropic, United States')
  })

  test('says nothing where no record names the company', () => {
    render(<ModelMaker modelId="typesafe/jev-1.13" />)
    expect(screen.queryByTestId('model-maker')).toBeNull()
  })
})
