import { toggle, type Player, type Scene } from './player'

const ALL = 'all'
const STOREY_OF_FINDING = '1'

export function directModel(player: Player, takePart: () => void): Scene {
  const { one, all, wait } = player
  const finding = one('[data-finding]')
  const walls = one('[data-walls]')
  const checks = all('[data-check]')

  const storey = (shown: string): void => {
    for (const button of all('[data-storey]')) button.setAttribute('aria-pressed', String(button.dataset.storey === shown))
    for (const veil of all('[data-veil]')) toggle(veil, veil.dataset.veil === shown)
    const visible = shown === ALL || shown === STOREY_OF_FINDING
    toggle(one('[data-marked]'), visible && finding.hasAttribute('data-on'))
    toggle(one('[data-dot]'), visible && finding.hasAttribute('data-on'))
  }
  const works = (on: boolean): void => toggle(one('[data-working-line]'), on)
  const finds = (on: boolean): void => {
    toggle(finding, on)
    toggle(one('[data-marked]'), on)
    toggle(one('[data-dot]'), on)
  }
  const open = (on: boolean): void => {
    toggle(walls, on)
    finding.setAttribute('aria-expanded', String(on))
  }
  for (const button of all('[data-storey]')) {
    button.addEventListener('click', () => {
      takePart()
      storey(button.dataset.storey ?? ALL)
    })
  }
  for (const button of [finding, one('[data-dot]')]) {
    button.addEventListener('click', () => {
      const was = walls.hasAttribute('data-on')
      takePart()
      open(!was)
    })
  }
  one('[data-close]').addEventListener('click', takePart)

  return {
    finish: () => {
      works(false)
      finds(true)
      for (const check of checks) toggle(check, true)
      storey(ALL)
      open(false)
    },
    reset: () => {
      works(false)
      finds(false)
      for (const check of checks) toggle(check, false)
      storey(ALL)
      open(false)
    },
    leave: async () => {
      open(false)
      await wait(200)
      finds(false)
      for (const check of [...checks].reverse()) toggle(check, false)
      storey(ALL)
      await wait(700)
    },
    story: async () => {
      await wait(300)
      works(true)
      await wait(500)
      for (const [step, shown] of ['2', '1', '0'].entries()) {
        storey(shown)
        await wait(950)
        toggle(checks[step], true)
        await wait(200)
      }
      storey(ALL)
      await wait(500)
      works(false)
      finds(true)
      await wait(1500)
      open(true)
      await wait(3600)
      open(false)
      await wait(3200)
    },
  }
}
