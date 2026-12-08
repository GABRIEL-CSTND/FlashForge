# Supabase database

The schema, Row Level Security (RLS) policies, and triggers for FlashForge live
here so they can be reviewed in pull requests. There is only one Supabase
project, and the live site uses it, so a migration runs against production as
soon as it's applied.

## Files

| Path | What it is |
|---|---|
| `config.toml` | FlashForge Auth provider setting for Google-only sign-in |
| `migrations/` | SQL changes, applied in filename order |
| `seed-admins.sql` | One-time script that makes the first admins (by Google email) |
| `tests/*.sql` | RLS checks that simulate anonymous and signed-in users; everything is rolled back |

## Migration log

| Migration | Issue | Applied to live DB |
|---|---|---|
| `20261020000000_baseline.sql` | #46 | Already in place (snapshot of the existing schema) |
| `20261020000050_tighten_rls.sql` | #46 | 2026-10-20 |
| `20261020000100_profiles_roles.sql` | #51 | 2026-10-20 |
| `seed-admins.sql` | #51 | 2026-10-20 (castanedag438@gmail.com) |
| `20261020000200_classes.sql` | #53 | 2026-10-20 |
| `20261021000100_class_join_failures.sql` | #54 | 2026-10-21 |
| `20261021000200_replace_set_cards.sql` | #55 | 2026-10-21 |
| `20261021000300_assignments.sql` | #56 | 2026-10-21 |
| `20261022000100_attempts.sql` | #57 | 2026-10-22 |
| `20261023000100_admin_users.sql` | #60 | 2026-10-23 |
| `20261023000200_admin_sets.sql` | #61 | 2026-10-23 |
| `20261023000300_generation_logs.sql` | #62 | 2026-10-23 |
| `20261023000400_generation_limits.sql` | #63 | 2026-10-23 |
| `20261024000100_attempt_modes.sql` | #66 | 2026-10-24 |
| `20261024000200_matching_mode.sql` | #67 | 2026-10-24 |
| `20261024000300_true_false.sql` | #68 | 2026-10-24 |
| `20261024000400_mixed_quiz.sql` | #69 | 2026-10-24 |
| `20261025000100_source_quotes.sql` | #21 | The columns were added by hand while PR #80 was tested; the file records them |
| `20261029000100_clear_edited_quotes.sql` | #21 | 2026-10-29 |
| `20261029000200_guide_history.sql` | History | 2026-10-29 |
| `20261031000100_limit_failed_guides.sql` | #41 | 2026-10-31 |
| `20261112000100_server_only_card_writes.sql` | PR #84 | 2026-11-12 |
| `20261112000200_tighten_set_grants.sql` | PR #84 review | 2026-11-12 |
| `20261121000100_guide_source_files.sql` | #111 (PR #121) | Found applied on 2026-11-21, before the PR was merged |
| `20261121000110_guide_source_files_room.sql` | #111 (PR #121 review) | 2026-11-21 |
| `20261121000200_class_content_categories.sql` | #115 (PR #122) | Found applied on 2026-11-21, before the PR was merged |
| `20261121000300_class_source_material.sql` | #116 (PR #123) | 2026-11-21 |
| `20261121000310_private_card_quotes.sql` | #128, #116 (PR #123) | Pending the [production cutover](../docs/RELEASE_CHECKLIST.md#private-card-quotes-cutover-128) |
| `20261121000400_class_file_posts.sql` | #112 (PR #124) | 2026-11-21 |
| `20261128000100_assignment_allow_back.sql` | #102 | Found applied on 2026-11-28, before the PR was merged |
| `20261128000200_remove_ownerless_sets.sql` | #131 (PR #160) | 2026-11-30 (removed the 28 ownerless sets) |
| `20261130000100_set_title_check.sql` | #134 | Applied on 2026-11-30 in the Supabase SQL Editor |
| `20261130000200_overall_generation_limit.sql` | #133 | Applied on 2026-11-30 in the Supabase SQL Editor |
| `20261206000100_class_post_email_recipients.sql` | Student email notifications | Pending. Apply before enabling email delivery |
| `20261207000100_admin_activity_email.sql` | #182 (PR #189) | Applied on 2026-12-08 with the Supabase CLI, before the app was deployed. Admin email stays off until [enabled](../docs/RELEASE_CHECKLIST.md#admin-activity-notifications-182) |
| `20261208000100_teacher_activity_notifications.sql` | #183 (PR #189) | Applied on 2026-12-08 with the Supabase CLI, after the admin migration. Teacher email stays off until [enabled](../docs/RELEASE_CHECKLIST.md#teacher-activity-notifications-183) |
| `20261208000200_generation_run_cancellation.sql` | #188 | Pending. Apply before deploying the Generator cancellation UI and API |
| `20261208000300_provider_dispatch_budget.sql` | #188 | Pending. Drain all old generators before applying. See the rollout procedure below. |

Add a row here whenever you apply a new migration.

## Google-only sign-in (#129)

Before disabling Email, check **Authentication → Users** for accounts that rely
on email sign-in. If any exist, arrange for them to use Google before applying
the change so they retain access.

A Supabase project Owner or Administrator can disable **Email** under
**Authentication → Sign In / Providers**. To apply the checked-in setting with
the Supabase CLI, first preview the diff against the production project.

```bash
npx supabase@3.5.0 config diff --remote=<project-ref>
```

The only declared update should disable Email. Then run
`npx supabase@3.5.0 config push --remote=<project-ref>` and review the change
before confirming it. Keep Google enabled and leave **Allow new users to sign
up** enabled so new Google users can still create accounts.

After the change, verify that Email is disabled and Google is the only enabled
provider. From a signed-out session on the live site, complete **Sign in with
Google** and confirm you return to FlashForge signed in. If the change prevents
an existing user from signing in, re-enable Email in the dashboard while the
issue is investigated.

## Running SQL with the Supabase CLI

No install, database password, or Docker needed. Log in once (opens a browser):

```bash
npx supabase login
```

Then run a file against the live database. The project ref is the subdomain in
`NEXT_PUBLIC_SUPABASE_URL` (`https://<ref>.supabase.co`):

```bash
npx supabase db query --linked --project-ref <ref> -f supabase/migrations/<file>.sql
```

## Writing a new migration

1. Name it `YYYYMMDDHHMMSS_short_name.sql` so it sorts after the existing ones.
2. Make it safe to re-run where possible (`if not exists`, `drop policy if exists`).
3. New tables get RLS turned on automatically (Supabase's `ensure_rls` event
   trigger), but you still have to add policies and grants, or nobody can read them.
   Existing tables already grant everything (insert, update, delete, truncate…) to
   `anon` and `authenticated`, so revoke what browsers don't need. Grant updates by
   column (`grant update (title) …`) when the browser changes only some columns.
4. Never let users change their own `profiles.role`. Role changes go through
   server routes using the service-role key (`lib/roles.ts`).
5. After applying, run every `tests/*.sql` file and check that every row matches
   its expected value.
6. When writing a check, run `set_config('request.jwt.claims', '{}', true)` before
   acting as `anon`. Otherwise `auth.uid()` is still the last simulated user.

## Generator dispatch rollout (#188)

1. Pause generation on every deployment that uses the Gemini project and allow old workers to finish. All deployments using this project must share one accounting database. Inventory other key holders before enabling traffic. Applications outside FlashForge can consume the same project quota.
2. Back up the database. Apply `20261208000200` followed by `20261208000300`. Earlier usage logs remain intact. Recent legacy activity places a conservative hold on the migration day. If previous usage is uncertain, keep traffic paused until the next Pacific midnight.
3. Deploy the corrected worker, run endpoint and client together. Verify privileges and exercise cancellation and quota refusal with an isolated fake provider. Confirm hosted disconnect delivery on the Node generation route. Resume traffic only after verifying the deployment and accounting configuration.
4. On rollback, pause generation first. Keep the ledger, usage logs and both migrations. An older worker can bypass the dispatch gate. Keep generation paused until a compatible worker is restored.

The run row lock orders cancellation, dispatch commitment and publication. A cancelled run with zero commitments prevents every future attempt. A worker that already holds a grant can still send one HTTP request, and its reservation survives failure, timeout or cancellation. Each retry and fallback needs a new grant. FlashForge enforces at most 20 per Pacific calendar day across models, or a lower configured shared limit. It discards expiring grants in the final minute before reset. See [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) and [Vercel request cancellation](https://vercel.com/docs/functions/functions-api-reference#cancel-requests).
