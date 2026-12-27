import { contrast, GRAPHIC_CONTRAST, mix, TEXT_CONTRAST } from './color.mjs'

const HEX = /^#[0-9a-f]{6}$/i

export function accentGround({ paper, text, accent }) {
  const needed = contrast(accent, paper) >= GRAPHIC_CONTRAST ? GRAPHIC_CONTRAST : 0
  for (let share = 10; share > 0; share -= 1) {
    const ground = mix(paper, accent, share / 100)
    if (contrast(text, ground) >= TEXT_CONTRAST && contrast(accent, ground) >= needed) return ground
  }
  return paper
}

export function followAccent(before, design) {
  const [was, now] = [before?.color, design?.color]
  const paper = now?.paper?.value
  const text = now?.text?.value
  const accent = now?.accent?.value
  if (![paper, text, accent].every((value) => typeof value === 'string' && HEX.test(value))) return design
  if (accent === was?.accent?.value || now.accentSoft?.value !== was?.accentSoft?.value) return design
  return { ...design, color: { ...now, accentSoft: { ...now.accentSoft, value: accentGround({ paper, text, accent }) } } }
}
