# Knowledge layer: `packages/knowledge-layer`

Finds the passages the agent cites, in the office's documents and the legal corpus. The file service (`apps/files`)
reads the files; this layer searches what it wrote. The import root is `knowledge_layer`, one folder per job.

There is one backend on purpose, `llamaindex` over Qdrant. The product's retrieval is written against what it can do,
and a second one that cannot do all of it fails quietly (ADR-0072).

If an import fails with `cannot import name 'core' from 'llama_index' (unknown location)`, a namespace package is half
installed: reinstall the whole extra, `uv pip install -e "packages/knowledge-layer[llamaindex]"`.
