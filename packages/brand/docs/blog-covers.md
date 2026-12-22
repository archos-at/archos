# Blog covers

Every blog post has a cover: one line drawing that says what the post claims, in the
language of a construction drawing. The covers are the Linie image family
([brand-basis.md](brand-basis.md)) in one fixed format, so the blog
reads as one series and a new post gets a cover that belongs to it.

## Composition

5. **Black on light only.** No colour, no gradient, no shadow, no perspective (axonometry
   is fine), no photograph. A generated image is not a cover; if one is ever used anywhere
   on the blog it carries the `AITag`.

## Drawing a new cover

1. Read the post and write its claim in one sentence. Choose the drawing type and the solid
   element before drawing anything.
2. Draw on squared paper or in any vector tool on a 1200 × 800 canvas with a 40-unit grid.
3. Write `apps/website/src/assets/covers/<id>.svg`: one `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">`
   with `g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline` and `polygon` only,
   styled by the classes above and nothing else (no `fill`, `stroke`, `style` or `id`
   attributes). A comment at the top says what it shows. The id is English kebab-case,
   named for the drawing or the post.
4. Set `cover: <id>` in the post's frontmatter and in its translation's.
5. Look at it: `bun run dev` in `apps/website`, then the blog listing and the post at 390 px
   and 1440 px wide. The card must read at 360 px wide; the banner must not look empty.
6. `bun test src/lib/covers.test.ts`, then `bun run build`, which renders the share image to
   `/media/covers/<id>.png`. Open that PNG once.
