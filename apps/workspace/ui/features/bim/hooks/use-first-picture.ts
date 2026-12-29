import { useEffect, useState } from 'react'

/** Keeps the picture back until a frame of the view it opens on has been drawn: a renderer that is still compiling for that view draws nothing, and lifting the veil early would fade in an empty stage. */
export function useFirstPicture(veiled: boolean, ready: boolean, drawFrame: () => boolean): boolean {
  const [held, setHeld] = useState(veiled)
  if (veiled && !held) setHeld(true)
  useEffect(() => {
    if (veiled || !held || !ready) return
    let frame = requestAnimationFrame(function draw() {
      if (drawFrame()) setHeld(false)
      else frame = requestAnimationFrame(draw)
    })
    return () => cancelAnimationFrame(frame)
  }, [veiled, held, ready, drawFrame])
  return veiled || held
}
