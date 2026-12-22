import { format } from '../i18n/format'
import {
  classify,
  explain,
  fromQuery,
  requirementColumn,
  toQuery,
  type Building,
  type ClassId,
  type ExplanationCopy,
  type Position,
  type Reason,
} from '../lib/building-class'
import { cornerOf, edgesOf, landscapeDrawing, LENGTH_STEP, lengthOf, resized, sizeAt, type Edge, type Stage } from '../lib/class-landscape'

interface Copy extends ExplanationCopy {
  names: Record<ClassId, string>
  summary: Record<ClassId, string>
  fits: string
  fails: string
  drawing: { label: string; level: string; length: string; edges: Record<Edge['way'], string> }
  copied: string
  copyFailed: string
}

const root = document.querySelector<HTMLElement>('[data-class-calculator]')

function start(calculator: HTMLElement): void {
  const form = calculator.querySelector('form')!
  const copy: Copy = JSON.parse(calculator.dataset.copy!)
  const numbers = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 2 })
  const metres = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 1 })
  const part = <T extends Element = HTMLElement>(name: string) => calculator.querySelector<T>(`[data-part="${name}"]`)!
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement

  const read = (): Building => {
    const query = new URLSearchParams()
    for (const [name, value] of new FormData(form)) query.set(name, String(value))
    query.set('a', field('a').checked ? '1' : '0')
    query.set('x', field('x').checked ? '1' : '0')
    return fromQuery(query.toString(), current)
  }

  const write = (building: Building): void => {
    const position = form.elements.namedItem('p') as RadioNodeList
    position.value = building.position satisfies Position
    field('a').checked = building.accessThreeSides
    field('x').checked = building.unitOver400
    field('g').value = String(building.storeys)
    field('f').value = numbers.format(building.escapeLevel)
    field('b').value = String(building.grossFloorArea)
    field('w').value = String(building.dwellings)
    field('n').value = String(building.businesses)
  }

  const reasonElement = (reason: Reason): HTMLLIElement => {
    const step = document.createElement('li')
    const title = document.createElement('p')
    title.className = 'calc-step-title'
    title.textContent = reason.heading
    const list = document.createElement('ul')
    for (const { text, met } of reason.items) {
      const item = document.createElement('li')
      item.dataset.met = String(met)
      const state = document.createElement('span')
      state.className = 'ui-visually-hidden'
      state.textContent = ` (${met ? copy.fits : copy.fails})`
      item.append(text, state)
      list.append(item)
    }
    step.append(title, list)
    return step
  }

  const edgeElement = ({ way, id, length }: Edge): HTMLDivElement => {
    const edge = document.createElement('div')
    const term = document.createElement('dt')
    term.className = 'body'
    term.textContent = format(copy.drawing.edges[way], { length: metres.format(length) })
    const name = document.createElement('dd')
    name.className = 'heading-2'
    name.textContent = copy.short[id]
    edge.append(term, name)
    return edge
  }

  const stage = part('stage')
  const drawing = part<SVGSVGElement>('drawing')
  const handle = part<HTMLButtonElement>('handle')
  const sizeOfStage = (): Stage => ({ width: stage.clientWidth, height: stage.clientHeight })

  const draw = (building: Building): void => {
    const size = sizeOfStage()
    const corner = cornerOf(building, size)
    drawing.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`)
    drawing.innerHTML = landscapeDrawing(building, size, {
      short: copy.short,
      level: format(copy.drawing.level, { level: numbers.format(building.escapeLevel) }),
      length: format(copy.drawing.length, { length: metres.format(lengthOf(building)), area: numbers.format(building.grossFloorArea) }),
    })
    handle.style.left = `${corner.x}px`
    handle.style.top = `${corner.y}px`
  }

  const show = (building: Building): void => {
    const id = classify(building)
    const level = numbers.format(building.escapeLevel)
    part('name').textContent = copy.names[id]
    part('summary').textContent = copy.summary[id]
    part('steps').replaceChildren(...explain(building, copy).map(reasonElement))
    part('edges').replaceChildren(...edgesOf(building).map(edgeElement))
    draw(building)
    drawing.setAttribute('aria-label', format(copy.drawing.label, { storeys: building.storeys, level, id: copy.names[id] }))
    document.querySelector<HTMLElement>('[data-requirements]')!.dataset.requirements = requirementColumn(building) ?? 'none'
  }

  let current = fromQuery(location.search)

  const remember = (): void => history.replaceState(null, '', `?${toQuery(current)}`)

  const update = (): void => {
    current = read()
    show(current)
    remember()
  }

  const resize = (building: Building): void => {
    if (building.storeys === current.storeys && building.grossFloorArea === current.grossFloorArea) return
    current = building
    write(current)
    show(current)
  }

  const ARROWS: Record<string, [length: number, storeys: number]> = {
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
    ArrowLeft: [-LENGTH_STEP * 2, 0],
    ArrowRight: [LENGTH_STEP * 2, 0],
  }

  handle.hidden = false
  handle.addEventListener('keydown', (event) => {
    const step = ARROWS[event.key]
    if (!step) return
    event.preventDefault()
    resize(resized(current, lengthOf(current) + step[0], current.storeys + step[1]))
    remember()
  })
  handle.addEventListener('pointerdown', (event) => {
    const corner = cornerOf(current, sizeOfStage())
    const grip = { x: event.clientX - corner.x, y: event.clientY - corner.y }
    handle.setPointerCapture(event.pointerId)
    const pull = (move: PointerEvent) => resize(sizeAt(current, sizeOfStage(), move.clientX - grip.x, move.clientY - grip.y))
    handle.addEventListener('pointermove', pull)
    handle.addEventListener('lostpointercapture', () => {
      handle.removeEventListener('pointermove', pull)
      remember()
    }, { once: true })
  })

  if (location.search) write(current)
  show(current)
  new ResizeObserver(() => draw(current)).observe(stage)
  calculator.addEventListener('input', update)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    update()
  })
  calculator.querySelector('[data-copy-link]')!.addEventListener('click', async () => {
    remember()
    const said = part('copied')
    said.textContent = await navigator.clipboard.writeText(location.href).then(
      () => copy.copied,
      () => copy.copyFailed,
    )
  })
}

if (root) start(root)
