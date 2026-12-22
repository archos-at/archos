import 'server-only'
import { HOUSE_LANGUAGE } from '@/shared/document-design/compiler/language.mjs'
import { README_FILE, type DesignSource } from './compile'
import { platformDesignSystem } from './resolve'

const sectionsOf = (markdown: string): string[] => markdown.split(/^(?=#{1,2} )/m).map((section) => section.trim()).filter(Boolean)

/** What an office wrote itself, without the sections it only inherited from the house's rulebook. */
export async function ownWords(readme: string): Promise<string> {
  const house = await platformDesignSystem()
  const inherited = new Set(sectionsOf(Buffer.from(house.files.get(README_FILE) ?? new Uint8Array()).toString('utf8')))
  return inherited.has(sectionsOf(readme)[0]) ? sectionsOf(readme).filter((section) => !inherited.has(section)).join('\n\n') : readme
}

/** A look an office makes its own states its design language; it starts from the house's choices, never from the house's words. */
export async function ownLook(source: DesignSource): Promise<DesignSource> {
  return {
    ...source,
    design: { ...source.design, language: source.design.language ?? { ...HOUSE_LANGUAGE } },
    readme: await ownWords(source.readme),
  }
}
