export const documentNotices = {
  checkTitle: 'Checked against the project: {name}',
  checkIntro:
    'I compared the new document “{name}” with the project’s other documents. {count, plural, one {One place is} other {# places are}} marked on the document as a proposal, not yet taken over:',
  checkClosing:
    'This compares what documents state with each other; it is no check against regulations. Take over or discard the proposals in the review view.',
  revisionIntro:
    'I compared the new revision “{newer}” with “{older}” ({pages}). {count, plural, one {One place is} other {# places are}} marked on the document as a proposal, not yet taken over:',
  revisionSkipped: 'I did not look at the other changed {pages}; “Compare” in the document shows them.',
  revisionClosing:
    'This rests on a picture comparison of the two revisions, not on a check against regulations or other documents. Take over or discard the proposals in the review view.',
  pages: '{count, plural, one {page} other {pages}} {list}',
  item: '{index}. p. {page}: {body}',
  excerpt: 'p. {page}: {body}',
  markBody: 'Changed from “{older}”: {label}.',
  markBodySaid: 'Changed from “{older}”: {label}. {sentence}',
  markBasis: 'Picture comparison with “{older}”, p. {page}; proposed by {productName} unasked, not checked',
}
