type MouseInit = ConstructorParameters<typeof MouseEvent>[1]

function runtimeDomException(): typeof DOMException {
  try {
    structuredClone(() => undefined)
  } catch (error) {
    return (error as DOMException).constructor as typeof DOMException
  }
  throw new Error('structuredClone accepted a function, so the runtime DOMException could not be read')
}

export function withholdElementAnimations(): void {
  const elements = Element.prototype as Partial<Pick<Element, 'animate' | 'getAnimations'>>
  delete elements.animate
  delete elements.getAnimations
}

export function matchBrowserEvents(): void {
  globalThis.DOMException = runtimeDomException()
  const Native = globalThis.WheelEvent
  if (Object.prototype.isPrototypeOf.call(MouseEvent, Native)) return
  class WheelEvent extends MouseEvent {
    static readonly DOM_DELTA_PIXEL = 0
    static readonly DOM_DELTA_LINE = 1
    static readonly DOM_DELTA_PAGE = 2
    readonly deltaX: number
    readonly deltaY: number
    readonly deltaZ: number
    readonly deltaMode: number

    constructor(type: string, init: MouseInit & Partial<Record<'deltaX' | 'deltaY' | 'deltaZ' | 'deltaMode', number>> = {}) {
      super(type, init)
      this.deltaX = init.deltaX ?? 0
      this.deltaY = init.deltaY ?? 0
      this.deltaZ = init.deltaZ ?? 0
      this.deltaMode = init.deltaMode ?? 0
    }
  }
  globalThis.WheelEvent = WheelEvent as unknown as typeof globalThis.WheelEvent
}
