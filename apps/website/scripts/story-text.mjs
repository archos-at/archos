export async function linesThroughStoryText() {
  const STOPS = 28
  const PATIENCE_MS = 5000
  const story = document.querySelector('[data-knowledge-story].is-told')
  if (!story) return ['the knowledge story did not start']
  const stage = story.querySelector('[data-stage]')
  const canvas = story.querySelector('canvas')
  const drawn = () => new Promise((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(resolve)), 60))
  const start = story.getBoundingClientRect().top + scrollY - Number.parseFloat(getComputedStyle(stage).top)
  const crossed = new Set()
  for (let stop = 0; stop < STOPS; stop += 1) {
    scrollTo({ top: start + ((stop + 0.5) / STOPS) * (story.clientHeight - stage.clientHeight), behavior: 'instant' })
    const givenUp = performance.now() + PATIENCE_MS
    do await drawn()
    while (!story.querySelector('[data-caption].is-shown') && performance.now() < givenUp)
    const sentence = story.querySelector('[data-caption].is-shown')
    if (!sentence) return ['the knowledge story shows no sentence']
    const words = document.createRange()
    words.selectNodeContents(sentence)
    const [text, sheet] = [words.getBoundingClientRect(), canvas.getBoundingClientRect()]
    const dots = canvas.width / sheet.width
    const { data } = canvas.getContext('2d').getImageData((text.x - sheet.x) * dots, (text.y - sheet.y) * dots, text.width * dots, text.height * dots)
    if (data.some((value, i) => i % 4 === 3 && value > 0)) crossed.add(sentence.textContent)
  }
  return [...crossed].map((text) => `the drawing runs through "${text}"`)
}
