export const PAGE_BLOCK_SYNTAX = `Markdown: headings, lists, \`- [ ]\` tasks, tables, quotes, code, \`---\`, $a^2$ and \`\`\`mermaid. Where the delimiter cells of a table are 100 characters long together, their lengths are its column widths. Also, each on lines of its own:
:::callout{tone="note|tip|warning|important" icon="📌"}
text
:::
:::details[Label]{level="2"}
text that folds away; \`level\` 1 to 3 makes the label a heading, without it it is a line
:::
::::columns
:::column
2 to 4 of these
:::
:::column
side by side
:::
::::
::page[Title]{href="/app/…?doc=…"}
::file[Title]{href="/app/…?doc=…"}
::file[Name of a file still missing: a person drops it there]
::contents
::open-points{project="<project id>"}
Within a line, [Title](/app/…?doc=…) links a page and :person[Name]{user="user_…"} names a colleague. Links start at /app/: the \`href\` of a page, or the link in a listing without its host. A picture stored here is \`![Caption](/api/documents/<document id>/file)\`.`
