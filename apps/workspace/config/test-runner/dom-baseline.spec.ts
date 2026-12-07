import { describe, expect, it } from 'vitest'
import { domNodePrototypes, restoreAsFirstSeen } from './dom-baseline'

const nextSpecFile = restoreAsFirstSeen

describe('the DOM classes a worker shares between spec files', () => {
  it('puts back a method the previous file replaced, with only the prototype carried over', () => {
    const scrollIntoView = () => 'original'
    const prototype: Record<string, unknown> = { scrollIntoView }
    nextSpecFile(prototype)

    prototype.scrollIntoView = () => 'left behind'
    nextSpecFile(prototype)

    expect(prototype.scrollIntoView).toBe(scrollIntoView)
  })

  it('removes a member the previous file added, so an inherited one is not shadowed', () => {
    const parent = { getBoundingClientRect: () => 'inherited' }
    const prototype = Object.create(parent) as typeof parent
    nextSpecFile(parent)
    nextSpecFile(prototype)

    prototype.getBoundingClientRect = () => 'left behind'
    nextSpecFile(parent)
    nextSpecFile(prototype)

    expect(Object.hasOwn(prototype, 'getBoundingClientRect')).toBe(false)
    expect(prototype.getBoundingClientRect()).toBe('inherited')
  })

  it('puts back a measured property a file redefined', () => {
    const prototype = Object.create(null, { clientWidth: { get: () => 0, configurable: true } }) as { clientWidth: number }
    nextSpecFile(prototype)

    Object.defineProperty(prototype, 'clientWidth', { value: 640, configurable: true })
    nextSpecFile(prototype)

    expect(prototype.clientWidth).toBe(0)
  })

  it('puts back the attributes of a member a file only froze, so the next file can stub it', () => {
    const scrollTo = () => undefined
    const prototype = { scrollTo }
    const firstSeen = Object.getOwnPropertyDescriptor(prototype, 'scrollTo')
    nextSpecFile(prototype)

    Object.defineProperty(prototype, 'scrollTo', { writable: false, enumerable: false })
    nextSpecFile(prototype)

    expect(Object.getOwnPropertyDescriptor(prototype, 'scrollTo')).toEqual(firstSeen)
  })

  it('refuses to start a file over a member that was added and cannot be removed', () => {
    class Panel {}
    nextSpecFile(Panel.prototype)

    Object.defineProperty(Panel.prototype, 'getBoundingClientRect', { value: () => ({ height: 640 }) })

    expect(() => nextSpecFile(Panel.prototype)).toThrow(/Panel\.prototype\.getBoundingClientRect with configurable: false/)
  })

  it('refuses to start a file over a member that was locked to a new value', () => {
    class Panel {
      scrollIntoView() {}
    }
    nextSpecFile(Panel.prototype)

    Object.defineProperty(Panel.prototype, 'scrollIntoView', { value: () => 'left behind', configurable: false })

    expect(() => nextSpecFile(Panel.prototype)).toThrow(/Panel\.prototype\.scrollIntoView with configurable: false/)
  })

  it('covers every node class of the page, not a list of method names', () => {
    const covered = domNodePrototypes()

    expect(covered).toEqual(
      expect.arrayContaining([Node.prototype, Element.prototype, HTMLElement.prototype, HTMLCanvasElement.prototype]),
    )
    expect(covered).not.toContain(Object.prototype)
  })
})
