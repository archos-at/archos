const SENTINELS = ['#010203', '#040506'] as const

function assignFill(context: CanvasRenderingContext2D, value: string): boolean {
  for (const sentinel of SENTINELS) {
    context.fillStyle = sentinel
    context.fillStyle = value
    if (context.fillStyle !== sentinel) return true
  }
  return false
}

export function cssColorHex(context: CanvasRenderingContext2D, value: string, over: string | null): string | null {
  if (!value) return null
  context.clearRect(0, 0, 1, 1)
  if (over) {
    if (!assignFill(context, over)) return null
    context.fillRect(0, 0, 1, 1)
  }
  if (!assignFill(context, value)) return null
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}
