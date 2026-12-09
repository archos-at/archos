#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${UNDERSTAND_PROOF_PDFS:?set UNDERSTAND_PROOF_PDFS to the folder that holds the test PDFs as <name>/doc.pdf}"
: "${UNDERSTAND_PROOF_KEY_FILE:?set UNDERSTAND_PROOF_KEY_FILE to the env file that holds OPENROUTER_KEY}"
: "${UNDERSTAND_PROOF_LABELS:?set UNDERSTAND_PROOF_LABELS to the page labels (pages_liquid_d1.3-ultra.json)}"
: "${UNDERSTAND_PROOF_OUT:?set UNDERSTAND_PROOF_OUT to the folder the results are written to}"

run() { timeout 3000 cargo test -p service --release --test understand_proof -- --ignored --nocapture --test-threads 1 "$@"; }
run understand_proof_set
run understand_proof_transcription
run understand_proof_relation
