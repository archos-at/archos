# Post blocks: the contract with the CMS

The content components an editor can put into a blog post, beside the paragraphs: a chart,
key figures, a before/after comparison, an annotated image, a legal source, a question and
answer, key takeaways. Each is an Astro component in this folder, styled by the design
system's `packages/brand/css/blocks.css`, with a rules sheet in
`packages/brand/docs/components/<Name>.md`. All of them render on the server; only
`Compare` and `AnnotatedImage` carry a small script, and both work without it.

## How a block gets from the CMS to the page

1. The CMS registers one block per row of the table below, with `slug` as the block's
   `blockType` and fields that produce exactly the JSON shown (Payload field names are the
   JSON keys).

The CMS should enforce the same limits in its field validation, so an editor sees the problem
while writing rather than a block that silently does not appear.
