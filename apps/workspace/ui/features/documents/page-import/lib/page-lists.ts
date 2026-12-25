import type { List, ListItem, Paragraph, RootContent } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'
import { TOGGLE_DIRECTIVE } from '@/lib/text/page-directives'

type Blocks = RootContent[]

export function toggle(label: Paragraph['children'], body: Blocks): ContainerDirective {
  const summary: Paragraph = { type: 'paragraph', children: label, data: { directiveLabel: true } as Paragraph['data'] }
  return { type: 'containerDirective', name: TOGGLE_DIRECTIVE, attributes: {}, children: [summary, ...(body as ContainerDirective['children'])] }
}

const isPicture = (block: RootContent): boolean => block.type === 'paragraph' && block.children.length === 1 && block.children[0]?.type === 'image'

function opensLikeAToggle({ checked, children }: ListItem): boolean {
  const [first, ...rest] = children
  if (typeof checked === 'boolean' || rest.length === 0) return false
  if (first?.type === 'heading') return true
  return first?.type === 'paragraph' && rest.some((block) => block.type !== 'list' && !isPicture(block))
}

/** A toggle is exported as a bullet whose words lead its own paragraphs; a list counts as toggles only when every item is one. */
export function listBlocks(list: List, blocksOf: (children: ListItem['children']) => Blocks): Blocks {
  if (!list.ordered && list.children.every(opensLikeAToggle)) {
    return list.children.map(({ children: [first, ...body] }) => {
      const [label] = first ? blocksOf([first]) : []
      return toggle(label?.type === 'heading' || label?.type === 'paragraph' ? label.children : [], blocksOf(body))
    })
  }
  const runs: List[] = []
  for (const child of list.children) {
    const checked = list.ordered ? null : (child.checked ?? null)
    const item: ListItem = { ...child, checked, children: blocksOf(child.children) as ListItem['children'] }
    const last = runs[runs.length - 1]
    if (last && (last.children[0]?.checked === null) === (checked === null)) last.children.push(item)
    else runs.push({ ...list, children: [item] })
  }
  return runs
}
