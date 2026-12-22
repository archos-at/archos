# Qdrant runbook

## Secrets and settings to set before the first deploy

```bash
ENV=matthiasbigl/grid-oib/dev   # or matthiasbigl/grid-oib/prod
esc env set $ENV pulumiConfig.grid-oib:qdrantApiKey         "$(openssl rand -base64 32)" --secret
esc env set $ENV pulumiConfig.grid-oib:qdrantReadOnlyApiKey "$(openssl rand -base64 32)" --secret
esc env set $ENV pulumiConfig.grid-oib:qdrantS3SecretKey    "$(openssl rand -base64 32)" --secret
```

The one new step is in the WorkOS dashboard, not a secret: add
`https://qdrant.<baseDomain>/oauth2/callback` as a redirect URI on that
application (`https://qdrant.dev.piloti.at/oauth2/callback` for staging,
`https://qdrant.piloti.at/oauth2/callback` for prod). The dashboard is on by
default, so do it before the deploy ([Dashboard](#on-a-public-host)).

## Before you start

```bash
kubectl -n grid apply -f - <<'EOF'
apiVersion: v1
kind: Pod
metadata:
  name: qdrant-ops
  labels: { app.kubernetes.io/name: qdrant-ops }
spec:
  restartPolicy: Never
  securityContext: { runAsNonRoot: true, runAsUser: 100, runAsGroup: 100 }
  containers:
    - name: ops
      image: curlimages/curl:8.16.0
      command: ["sleep", "14400"]
      env:
        - { name: QDRANT_API_KEY, valueFrom: { secretKeyRef: { name: qdrant-credentials, key: api-key } } }
        - { name: S3_SECRET_KEY, valueFrom: { secretKeyRef: { name: qdrant-credentials, key: s3-secret-key } } }
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
EOF
kubectl -n grid wait --for=condition=Ready pod/qdrant-ops
kubectl -n grid exec -it qdrant-ops -- sh
```

Inside it, define these once; every command below assumes them:

```sh
P0=http://qdrant-0.qdrant-headless.grid.svc.cluster.local:6333
P1=http://qdrant-1.qdrant-headless.grid.svc.cluster.local:6333
P2=http://qdrant-2.qdrant-headless.grid.svc.cluster.local:6333
q()  { curl -fsS -H "api-key: $QDRANT_API_KEY" -H 'content-type: application/json' "$@"; echo; }

# The S3 endpoint the CronJob uses (`http://seaweedfs:8333` on the single topology):
S3=http://seaweedfs:8333
s3() { curl -fsS --aws-sigv4 'aws:amz:us-east-1:s3' --user "grid-qdrant:$S3_SECRET_KEY" "$@"; }
```

## Health at a glance

## Dashboard

### When it is off, or on Compose

### On a public host

### Which key to paste

## Restore from snapshots

### What a snapshot holds

Take one now (before an upgrade, a rebuild, anything risky):

```bash
kubectl -n grid create job --from=cronjob/qdrant-snapshot qdrant-snapshot-manual-$(date +%s)
kubectl -n grid logs -f job/qdrant-snapshot-manual-<suffix>
```

**Qdrant fetches the snapshot itself.** With `snapshots_storage: s3`, a
recover takes an `http(s)` URL (`s3://` is refused: "scheme s3 is not
supported", and `file://` reads the peer's local disk). Hand it a presigned
GET URL for the object. Presigning is offline (nothing is contacted), so do it
anywhere with boto3, the backend image included, with the snapshot identity:

```bash
export S3_SECRET=$(kubectl -n grid get secret qdrant-credentials -o jsonpath='{.data.s3-secret-key}' | base64 -d)
presign() {  # presign <object key>  -> a URL valid for one hour, for the in-cluster endpoint
  uv run --no-project --with boto3 python -c '
import os, sys, boto3
from botocore.config import Config
s3 = boto3.client("s3", endpoint_url="http://seaweedfs:8333", aws_access_key_id="grid-qdrant",
                  aws_secret_access_key=os.environ["S3_SECRET"], region_name="us-east-1",
                  config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))
print(s3.generate_presigned_url("get_object", Params={"Bucket": "qdrant-snapshots", "Key": sys.argv[1]}, ExpiresIn=3600))' "$1"
}
```

The endpoint in the URL must be the one the peers resolve (the CronJob's
`S3_ENDPOINT`), not one you port-forwarded to.

### Restore one collection, peer by peer

1. Note the snapshot of each peer, newest first. Each name carries the id of
   the peer it was taken on; `q $P0/cluster` maps the ids to pods.
2. Recover each one on its own peer, `priority=snapshot` (the snapshot's data
   wins over whatever replicas exist). The first recover recreates the
   collection, with its config from the snapshot, cluster-wide:

   ```sh
   # For N in 0 1 2: KEY is that peer's snapshot, URL its presigned GET.
   q -X PUT -d "{\"location\":\"$URL\",\"priority\":\"snapshot\"}" "$P0/collections/piloti_office_v1/snapshots/recover?wait=true"
   q -X PUT -d "{\"location\":\"$URL1\",\"priority\":\"snapshot\"}" "$P1/collections/piloti_office_v1/snapshots/recover?wait=true"
   q -X PUT -d "{\"location\":\"$URL2\",\"priority\":\"snapshot\"}" "$P2/collections/piloti_office_v1/snapshots/recover?wait=true"
   ```

3. Restore the alias ([Restore the aliases](#restore-the-aliases)). Dropping a
   collection drops its aliases.
4. Trim the extra replicas. Each peer's recover adds its shards on that peer
   whether or not the new placement put them there, so some shards end with
   three replicas (in the drill: shards 1, 4 and 5). Find shards with more
   than two `Active` replicas across the three peers' `.../cluster` and drop
   one per shard, from the peer holding the most:

   ```sh
   q -X POST -d '{"drop_replica":{"shard_id":4,"peer_id":<peer id>}}' "$P0/collections/piloti_office_v1/cluster?wait=true"
   ```

5. Repair what the snapshot predates: writes after the snapshot are not in
   it, and with Chroma gone no other store holds them. Documents ingested,
   deleted or re-tagged since the snapshot must be ingested, deleted or
   re-tagged again; their files are still in the object store. Taking a manual
   snapshot before a risky step keeps that window short.

### Restore after losing every peer

### Restore one shard (every replica Dead)

### Restore the aliases

Take the newest record from the bucket and replay it. `create_alias` on a
name that exists moves it.

```sh
KEY=$(s3 "$S3/qdrant-snapshots?list-type=2&prefix=aliases/" | grep -o '<Key>[^<]*</Key>' | sed 's/<[^>]*>//g' | sort | tail -1)
s3 "$S3/qdrant-snapshots/$KEY"

# {"result":{"aliases":[{"alias_name":"piloti_corpus","collection_name":"piloti_corpus_v1"},

#                       {"alias_name":"piloti_office","collection_name":"piloti_office_v1"}]},...}
q -X POST -d '{"actions":[
  {"create_alias":{"alias_name":"piloti_office","collection_name":"piloti_office_v1"}},
  {"create_alias":{"alias_name":"piloti_corpus","collection_name":"piloti_corpus_v1"}}]}' \
  "$P0/collections/aliases?wait=true"
```

## Replace a failed peer

### Peer down, volume intact

### Resync replicas after a peer outage

### Peer and volume lost

1. Find the dead peer's id: the one whose URI is `qdrant-2...` in
   `q $P0/cluster`.
2. Remove it from consensus. `force=true` because it still holds shards; their
   other replicas are what you replicate from:

   ```sh
   q -X DELETE "$P0/cluster/peer/<dead peer id>?force=true"
   ```

3. Let the pod start (the next CrashLoopBackOff retry, or
   `kubectl -n grid delete pod qdrant-2`). It joins under a new id:
   `q $P2/cluster | grep -o '"peer_id":[0-9]*' | head -1`.
4. Re-replicate every shard now below two active replicas onto it, from the
   replica that survived, collection by collection:

   ```sh
   q -X POST -d '{"replicate_shard":{"shard_id":0,"from_peer_id":<survivor>,"to_peer_id":<new id>}}' "$P0/collections/piloti_office_v1/cluster"
   q -X POST -d '{"replicate_shard":{"shard_id":0,"from_peer_id":<survivor>,"to_peer_id":<new id>}}' "$P0/collections/piloti_corpus_v1/cluster"
   ```

   Wait for `shard_transfers` to be empty, then check every shard shows two
   `Active` replicas.
5. If the node is gone for good and the PVC is bound to it (local storage),
   delete the PVC before step 3 so the pod can be scheduled elsewhere:
   `kubectl -n grid delete pvc data-qdrant-2` (`Retain` keeps the volume
   itself; delete that separately when you are sure).

## Add a node and move shards

## Rebuild a collection behind its alias

### Tune BM25 to the chunks (and fill in the stemmed text) in the same rebuild

## Rename payload keys

## OOM crash loop

## Quotas

## Upgrade one minor at a time

## Rotate the API key

```bash
NEW=$(openssl rand -base64 32)

# 1. Peers accept NEW as well. Backends keep sending OLD.
pulumi config set --secret grid-oib:qdrantAltApiKey "$NEW" && npm run up

# 2. Swap: NEW is the key, OLD the alternate. Peers and every backend tier roll;

#    a peer on either side of the roll accepts both.
OLD=$(pulumi config get grid-oib:qdrantApiKey)
pulumi config set --secret grid-oib:qdrantApiKey "$NEW"
pulumi config set --secret grid-oib:qdrantAltApiKey "$OLD" && npm run up

# 3. Retire OLD.
pulumi config rm grid-oib:qdrantAltApiKey && npm run up
```

## Chroma, retired

There is no way back to Chroma. A revert of ADR-0115 would bring back a store
that misses every write Qdrant has taken since the move. A backend image from
before the move, deployed by tag under today's program, has no Qdrant code: it
falls back to an empty per-pod store and loses every upload. Nothing checks for
that any more, so never roll back, on staging or prod, to a tag built before
2026-10-18.

## Drill log
