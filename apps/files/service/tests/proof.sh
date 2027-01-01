#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

echo "the corpus: ${FILES_PROOF_PDFS:-made by testing::pdf, the names and page counts of PAGES in service/tests/proof/world.rs}"
export FILES_PROOF_OUT="${FILES_PROOF_OUT:-$HOME/.local/share/files-proof/out}"
export FILES_PROOF_DATABASE_URL=postgres://files:files_proof@127.0.0.1:55442/files
export FILES_PROOF_S3_ENDPOINT=http://127.0.0.1:58343
export FILES_PROOF_QDRANT_URL=http://127.0.0.1:58334
export FILES_PROOF_REDIS_URL=redis://127.0.0.1:58379
export FILES_PROOF_S3_STORE=files-proof-s3
export FILES_PROOF_QDRANT_STORE=files-proof-qdrant
database=files-proof-pg
cache=files-proof-cache
store_memory=/dev/shm/files-proof-s3
index_memory=/dev/shm/files-proof-qdrant

remove_containers() {
  docker rm -f "$database" "$cache" "$FILES_PROOF_S3_STORE" "$FILES_PROOF_QDRANT_STORE" >/dev/null 2>&1 || true
  docker run --rm -v /dev/shm:/shm postgres:17-alpine rm -rf /shm/files-proof-s3 /shm/files-proof-qdrant
}

start_containers() {
  mkdir -p "$store_memory" "$index_memory"
  docker run -d --name "$database" --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=files -e POSTGRES_PASSWORD=files_proof -e POSTGRES_DB=files \
    -p 127.0.0.1:55442:5432 postgres:17-alpine >/dev/null
  docker run -d --name "$FILES_PROOF_S3_STORE" -v "$store_memory:/data" -p 127.0.0.1:58343:8333 \
    --entrypoint /usr/bin/weed chrislusf/seaweedfs:4.54 \
    -logtostderr=true server -ip=127.0.0.1 -ip.bind=0.0.0.0 -dir=/data -volume.max=64 -master.volumeSizeLimitMB=1024 -s3 -s3.port=8333 >/dev/null
  docker run -d --name "$FILES_PROOF_QDRANT_STORE" -v "$index_memory:/qdrant/storage" \
    -e QDRANT__TELEMETRY_DISABLED=true -e QDRANT__LOG_LEVEL=WARN \
    -p 127.0.0.1:58333:6333 -p 127.0.0.1:58334:6334 qdrant/qdrant:v1.19.2 >/dev/null
  docker run -d --name "$cache" --ulimit memlock=-1 -p 127.0.0.1:58379:6379 \
    docker.dragonflydb.io/dragonflydb/dragonfly:v2.1.0 \
    dragonfly --logtostderr --force_epoll --proactor_threads=1 --maxmemory=256mb --cache_mode=true --dbfilename= >/dev/null
  until docker exec "$database" pg_isready -q -h 127.0.0.1 -U files; do sleep 1; done
  until curl -fs -o /dev/null http://127.0.0.1:58333/readyz; do sleep 1; done
  until docker exec "$cache" redis-cli -p 6379 ping 2>/dev/null | grep -q PONG; do sleep 1; done
}

if [ "${NO_DOCKER:-}" = true ]; then
  export FILES_PROOF_STORE_CONTROL="$PWD/../../scripts/local-stack/files-proof-stores.sh"
  export FILES_PROOF_DATABASE_URL=postgres://files:files_proof@127.0.0.1:15442/files
  export FILES_PROOF_S3_ENDPOINT=http://127.0.0.1:18343
  export FILES_PROOF_QDRANT_URL=http://127.0.0.1:18334
  export FILES_PROOF_REDIS_URL=redis://127.0.0.1:18379
  remove_stores() { "$FILES_PROOF_STORE_CONTROL" down; }
  start_stores() { "$FILES_PROOF_STORE_CONTROL" up; }
else
  export FILES_PROOF_STORE_CONTROL=docker
  remove_stores() { remove_containers; }
  start_stores() { start_containers; }
fi

remove_stores
trap remove_stores EXIT
mkdir -p "$FILES_PROOF_OUT"
start_stores
until curl -fs -o /dev/null -X PUT "$FILES_PROOF_S3_ENDPOINT/proof-ready"; do sleep 1; done
until curl -fs -o /dev/null -X PUT --data-binary ready "$FILES_PROOF_S3_ENDPOINT/proof-ready/object"; do sleep 1; done
curl -fs -o /dev/null -X DELETE "$FILES_PROOF_S3_ENDPOINT/proof-ready/object"
curl -fs -o /dev/null -X DELETE "$FILES_PROOF_S3_ENDPOINT/proof-ready"

timeout 3600 cargo test -p service ${FILES_PROOF_FULL:+--release} --test proof -- --nocapture "$@"
cat "$FILES_PROOF_OUT"/*/numbers.tsv
