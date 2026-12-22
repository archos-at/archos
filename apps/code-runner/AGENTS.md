# The code runner: `apps/code-runner`

- Nothing of one run may reach the next: a fresh Durable Object per run (`newUniqueId()`), its storage deleted in a `finally`, one run per workerd process.
- No network in a run, ever.
- The HTTP contract in [`README.md`](README.md) is what other services are built against; change it only with them.
