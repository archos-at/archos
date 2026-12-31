#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${FILES_FLOW_DATABASE_URL:?the contract run needs the test stores: task files:stores:up starts them, task files:test:contract sets the names}"
: "${FILES_FLOW_S3_ENDPOINT:?}" "${FILES_INDEX_QDRANT_URL:?}" "${FILES_INDEX_REDIS_URL:?}"
schemathesis="schemathesis==4.34.2"
run="contract_$(date +%s)_$$"
bucket="${run//_/-}"
server="${FILES_FLOW_DATABASE_URL%/*}"
# The database commands run inside the compose stores, or here against the stores of scripts/local-stack/files-test-stores.sh.
if [ "${FILES_TEST_STORES:-}" = binaries ]; then
  database() { "$@" --maintenance-db="$server/postgres"; }
else
  database() { docker compose -f test-stores.yaml exec -T database "$1" -U files "${@:2}"; }
fi
nowhere=http://127.0.0.1:9
read -r caller_key token < <(uv run --no-project --quiet --with "pyjwt[crypto]==2.10.1" --with "cryptography==44.0.0" python - <<'SIGN'
import base64, time, jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
key = Ed25519PrivateKey.generate()
public = base64.urlsafe_b64encode(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).rstrip(b"=").decode()
claims = {"aud": "files", "org": "org_contract", "actor": "web", "exp": int(time.time()) + 86400}
print(public, jwt.encode(claims, key, algorithm="EdDSA"))
SIGN
)

# The binary the flow tests start, so nothing is compiled anew after them.
cargo test --locked --workspace --test 'flow*' --no-run
database createdb "$run"
curl -fsS -o /dev/null -X PUT "$FILES_FLOW_S3_ENDPOINT/$bucket"
port="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
log="target/$run.log"

env -i PATH="$PATH" \
  FILES_DATABASE_URL="$server/$run" FILES_CALLBACK_TOKEN=contract FILES_CALLER_KEY="$caller_key" \
  FILES_S3_ENDPOINT="$FILES_FLOW_S3_ENDPOINT" FILES_S3_BUCKET="$bucket" FILES_TENANT_BUCKET_PREFIX="$bucket-" \
  FILES_S3_ACCESS_KEY=contract FILES_S3_SECRET_KEY=contract FILES_LISTEN="127.0.0.1:$port" \
  QDRANT_GRPC_URL="$FILES_INDEX_QDRANT_URL" REDIS_URL="$FILES_INDEX_REDIS_URL" OPENROUTER_API_KEY=contract-key \
  EMBED_BASE_URL="$nowhere/api/v1" VLM_BASE_URL="$nowhere/api/v1" DECISIONS_URL="$nowhere/api/alpha/decisions" FILES_CHANGES_URL="$nowhere/changed" \
  target/debug/files >"$log" 2>&1 &
service=$!

forget() {
  kill "$service" 2>/dev/null || true
  wait "$service" 2>/dev/null || true
  database dropdb --if-exists --force "$run" || true
  python3 - "$FILES_FLOW_S3_ENDPOINT" "$bucket" <<'EMPTY'
import html, re, sys, urllib.parse, urllib.request
endpoint, run = sys.argv[1:]
def asked(method, url):
    with urllib.request.urlopen(urllib.request.Request(url, method=method)) as answer:
        return answer.read().decode()
for bucket in re.findall(r"<Name>([^<]+)</Name>", asked("GET", endpoint)):
    if bucket == run or bucket.startswith(f"{run}-"):
        while keys := re.findall(r"<Key>([^<]+)</Key>", asked("GET", f"{endpoint}/{bucket}?list-type=2")):
            for key in keys:
                asked("DELETE", f"{endpoint}/{bucket}/{urllib.parse.quote(html.unescape(key))}")
        asked("DELETE", f"{endpoint}/{bucket}")
EMPTY
}
trap forget EXIT

until curl -fs -o /dev/null "http://127.0.0.1:$port/readyz"; do
  kill -0 "$service" 2>/dev/null || { cat "$log"; exit 1; }
  sleep 1
done

status=0
uvx --from "$schemathesis" st --config-file schemathesis.toml run openapi.json --url "http://127.0.0.1:$port" \
  -H "Authorization: Bearer $token" --checks all "$@" || status=$?
if [ "$status" -ne 0 ]; then
  echo "the last lines the service logged (all of them: apps/files/$log)"
  tail -n 80 "$log"
fi
exit "$status"
