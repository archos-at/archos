export function nearestCard(starts: number[], scrolled: number): number {
  let nearest = 0
  starts.forEach((start, index) => {
    if (Math.abs(start - scrolled) < Math.abs(starts[nearest] - scrolled)) nearest = index
  })
  return nearest
}
