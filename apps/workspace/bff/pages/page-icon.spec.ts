import { describe, expect, it } from 'vitest'
import { isPageIcon } from './page-icon'

describe('isPageIcon', () => {
  it.each(['🚀', '🏗️', '👷🏽', '👩‍💻', '🇦🇹', '❤️'])('takes %s', (icon) => expect(isPageIcon(icon)).toBe(true))
  it.each(['', 'A', '🚀🚀', '🚀 Start', 'https://example.com/i.png', '<b>'])('refuses %s', (icon) => expect(isPageIcon(icon)).toBe(false))
})
