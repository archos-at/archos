import { describe, expect, test } from 'bun:test';
import { postsAfter } from './posts-after';

const posts = ['a', 'b', 'c', 'd', 'e'].map((slug) => ({ slug }));

describe('the posts under a post', () => {
  test('every post is linked from as many others, and never from itself', () => {
    const linked = posts.flatMap(({ slug }) => postsAfter(posts, slug, 3).map((post) => `${slug}>${post.slug}`));
    for (const { slug } of posts) {
      expect(linked.filter((link) => link.endsWith(`>${slug}`))).toHaveLength(3);
      expect(linked).not.toContain(`${slug}>${slug}`);
    }
  });

  test('a short list gives what there is, and an unlisted post gets the newest', () => {
    expect(postsAfter(posts.slice(0, 2), 'a', 3)).toEqual([{ slug: 'b' }]);
    expect(postsAfter(posts, 'z', 2)).toEqual([{ slug: 'a' }, { slug: 'b' }]);
  });
});
