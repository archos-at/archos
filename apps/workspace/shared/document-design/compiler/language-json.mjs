import { ROUND_CORNER_MM } from './language.mjs'

/** What a script needs of the choices, decided once: colours, Office faces and where the logo stands (millimetres). */
export function languageJson({ language, tone, face, logo }) {
  const { at, strong } = face.heading.named
  return {
    ...language,
    tone,
    face: { title: language.titles === 'strong' ? strong : at, heading: at, headingStrong: strong, bodyStrong: face.body.named.heavier },
    titleWeight: language.titles === 'strong' ? face.heading.pdf.strong : face.heading.pdf.weight,
    strongWeight: face.heading.pdf.strong,
    corner: language.corners === 'round' ? ROUND_CORNER_MM : 0,
    logo: logo && { svg: logo.path, png: logo.png ? 'build/logo.png' : null, edge: logo.edge, side: logo.side, number: logo.number, page: logo.page, slide: logo.slide },
  }
}
