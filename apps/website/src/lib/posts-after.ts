/** The posts that follow in the list, starting over at its end, so every post is linked from as many others. */
export function postsAfter<T extends { slug: string }>(posts: readonly T[], slug: string, count: number): T[] {
  const at = posts.findIndex((post) => post.slug === slug);
  const others = [...posts.slice(at + 1), ...posts.slice(0, Math.max(at, 0))];
  return others.slice(0, count);
}
