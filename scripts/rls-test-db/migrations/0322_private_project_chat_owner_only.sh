# shellcheck shell=bash
echo "==> verifying the 0322 private project chat policy and its down migration on ppc_0322"
migrate_until ppc_0322 0322_private_project_chat_owner_only
PPC0322="SELECT (SELECT (qual LIKE '%visibility <> %private%')::text FROM pg_policies WHERE schemaname = 'public' AND tablename = 'conversations') || ':' || (pg_get_functiondef('personal_conversation_hidden(text)'::regprocedure) LIKE '%visibility = ''private''%')::text || ':' || (SELECT prosecdef::text FROM pg_proc WHERE oid = 'legal_hold_blocks(text, text, text)'::regprocedure)"
check_in ppc_0322 "$PPC0322" "true:true:true" "0322 holds a private chat in a project to its people, on conversations and every table that asks personal_conversation_hidden, and a legal hold reads past it"
apply_in ppc_0322 0322_private_project_chat_owner_only.down.sql
check_in ppc_0322 "$PPC0322" "false:false:false" "0322 down gives a private project chat back to the organization and the legal hold to its caller"
check_in ppc_0322 "SELECT (qual LIKE '%current_system_reader%')::text FROM pg_policies WHERE schemaname = 'public' AND tablename = 'conversations'" "true" "0322 down keeps 0269's hold on a chat without a project"
apply_in ppc_0322 0322_private_project_chat_owner_only.sql
apply_in ppc_0322 0322_private_project_chat_owner_only.sql   # up twice: idempotent
check_in ppc_0322 "$PPC0322" "true:true:true" "0322 applies again after its down, twice"
echo "==> 0322 private project chat policy and its down migration verified"
