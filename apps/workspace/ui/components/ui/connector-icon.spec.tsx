import { describe, expect, test } from 'vitest'
import { fireEvent, render } from '@/test-utils'
import { ConnectorIcon, type ConnectorIconProps } from './connector-icon'

const PICTURE = '/api/connectors/1/icon?v=a'

function show(props: Partial<ConnectorIconProps>) {
  const view = render(<ConnectorIcon name="schedule" src={PICTURE} {...props} />)
  const tile = (): HTMLElement | null => view.container.querySelector('[data-slot="connector-icon"]')
  const picture = (): HTMLImageElement | null => view.container.querySelector('img')
  return { ...view, tile, picture }
}

describe('the icon of a connector', () => {
  test('is the first letter until the picture has loaded, then the picture alone', () => {
    const { tile, picture } = show({})
    expect(tile()).toHaveTextContent('S')
    expect(picture()).toHaveClass('opacity-0')
    fireEvent.load(picture() as HTMLImageElement)

    expect(tile()?.textContent).toBe('')
    expect(picture()).not.toHaveClass('opacity-0')
  })

  test('says nothing to a screen reader', () => {
    const { tile, picture } = show({})

    expect(picture()).toHaveAttribute('src', PICTURE)
    expect(picture()).toHaveAttribute('alt', '')
    expect(tile()).toHaveAttribute('aria-hidden', 'true')
  })

  test.each([[null], [undefined], ['']])('is the first letter of the name where src is %j', (src) => {
    const { tile, picture } = show({ src })

    expect(picture()).toBeNull()
    expect(tile()).toHaveTextContent('S')
  })

  test('is the first letter when the picture does not load, until there is another one', () => {
    const { tile, picture, rerender } = show({})
    fireEvent.error(picture() as HTMLImageElement)
    expect(picture()).toBeNull()
    expect(tile()).toHaveTextContent('S')

    rerender(<ConnectorIcon name="schedule" src="/api/connectors/1/icon?v=b" />)
    expect(picture()).toHaveAttribute('src', '/api/connectors/1/icon?v=b')
  })

  test.each([[16], [20], [24], [32], [40]] as const)('keeps its place at %i px with a picture and with a letter', (size) => {
    const box = (src: string | null): string[] => {
      const { tile, unmount } = show({ src, size })
      const classes = [...(tile()?.classList ?? [])].filter((name) => /^(size|p|border|m)-/.test(name))
      unmount()
      return classes
    }

    expect(box(PICTURE)).toEqual([`size-${size / 4}`])
    expect(box(null)).toEqual(box(PICTURE))
  })
})
