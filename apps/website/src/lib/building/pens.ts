import type { Colours, Flat, Pen } from './drawing'

export function canvasPen(context: CanvasRenderingContext2D, metre: number, middleX: number, middleY: number): Pen {
  const trace = (points: readonly Flat[]): void => {
    points.forEach(([x, y], i) => {
      if (i === 0) context.moveTo(middleX + x * metre, middleY + y * metre)
      else context.lineTo(middleX + x * metre, middleY + y * metre)
    })
  }
  return {
    fill(points, colour, alpha) {
      context.globalAlpha = alpha
      context.fillStyle = colour
      context.beginPath()
      trace(points)
      context.fill()
    },
    lines(paths, colour, width, dash, alpha) {
      if (paths.length === 0) return
      context.globalAlpha = alpha
      context.strokeStyle = colour
      context.lineWidth = width
      context.setLineDash([...dash])
      context.beginPath()
      paths.forEach(trace)
      context.stroke()
    },
  }
}

const round = (value: number): number => Math.round(value * 10) / 10

export function svgPen(metre: number, middleX: number, middleY: number): { pen: Pen; markup: () => string } {
  const out: string[] = []
  const path = (points: readonly Flat[]): string =>
    points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${round(middleX + x * metre)} ${round(middleY + y * metre)}`).join('')
  const faded = (name: string, alpha: number): string => (alpha < 1 ? ` ${name}="${round(alpha * 10) / 10}"` : '')
  return {
    pen: {
      fill(points, colour, alpha) {
        out.push(`<path fill="${colour}"${faded('fill-opacity', alpha)} d="${path(points)}Z"/>`)
      },
      lines(paths, colour, width, dash, alpha) {
        if (paths.length === 0) return
        const dashes = dash.length ? ` stroke-dasharray="${dash.join(' ')}"` : ''
        out.push(`<path fill="none" stroke="${colour}" stroke-width="${width}"${dashes}${faded('stroke-opacity', alpha)} d="${paths.map(path).join('')}"/>`)
      },
    },
    markup: () => out.join(''),
  }
}

/** The drawing's colours, by the token each one takes. */
export const COLOUR_TOKENS: Record<keyof Colours, string> = {
  paper: '--surface',
  shade: '--surface-sunken',
  dark: '--line',
  ink: '--ink',
  soft: '--line-strong',
  faint: '--ink-faint',
  mark: '--markup',
  markSoft: '--markup-soft',
  ground: '--surface-sunken',
}
