# Deploy

## Rules for changes

| When you | You must | What fails you |
|---|---|---|

| Edit `Pulumi.<stack>.yaml` | Leave the `secure:` values untouched; set or rotate one only with `pulumi config set --secret` | They are encrypted by the stack's Pulumi-Cloud key and deliberately committed. |
