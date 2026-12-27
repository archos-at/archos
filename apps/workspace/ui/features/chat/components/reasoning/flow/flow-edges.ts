export interface FlowEdge {
  id: string
  source: string
  target: string
  animated?: boolean
}

export interface FlowPoint {
  x: number
  y: number
}

export function spinePath(from: FlowPoint, to: FlowPoint): string {
  return `M ${from.x},${from.y} L ${to.x},${to.y}`
}

export function edge(source: string, target: string): FlowEdge {
  return { id: `${source}->${target}`, source, target }
}
