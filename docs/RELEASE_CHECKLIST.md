# Release checklist

Complete these database checks before merging the release PR from `dev` to `main`.

- [ ] Open the FlashForge project in Supabase and confirm it is active. The
  authenticated Supabase CLI also reports status with `npx supabase projects list`.
  If the project is paused, select **Resume project** in the dashboard and wait
  for it to be healthy. [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
- [ ] Open the [live site](https://flash-forge-one.vercel.app), sign in with an
  existing account, and open **My Sets** to check that the app can read the database.
- [ ] Export the production database roles, schema, and data. Check that all
  three commands succeeded and keep the export in the team's private backup location.

## Export the production database

1. Start Docker Desktop and sign in to the Supabase CLI with
   `npx supabase login` if needed. Run `npx supabase projects list` and confirm
   the project reference matches the production Supabase URL.
2. Open a new, access-restricted folder outside the repository. The export holds
   user records and study data. Keep the SQL files and any checksums in private storage.
3. Run the following from that folder using Bash. Set `FLASHFORGE_PROJECT_REF`
   to the production project reference before running the commands.

   ```bash
   npx supabase db dump --remote="$FLASHFORGE_PROJECT_REF" --role-only -f roles.sql &&
     npx supabase db dump --remote="$FLASHFORGE_PROJECT_REF" -f schema.sql &&
     npx supabase db dump --remote="$FLASHFORGE_PROJECT_REF" --data-only --use-copy \
       -x storage.buckets_vectors -x storage.vector_indexes -f data.sql
   ```

   If the CLI requires a database connection URI, use **Connect** in the
   Supabase dashboard to get the direct or session pooler URI, then follow the
   official backup instructions. Keep the database password out of Git, chat,
   and shell history. [Supabase CLI backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

4. Verify that `roles.sql`, `schema.sql`, and `data.sql` exist and that the
   schema and data files are nonempty. Record the export date and private
   location in the team's release notes. Keep the files together for a restore.

For recovery, follow Supabase's restore guide against a separate project first.
Restore project settings and Storage objects separately as needed, and reapply
any custom changes to managed schemas, including FlashForge's signup trigger on
`auth.users`. [Supabase restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

## Private card quotes cutover (#128)

Complete these steps in the same release window as [#87](https://github.com/GABRIEL-CSTND/FlashForge/issues/87).

1. Confirm the production backup above is complete. Deploy the release from `main`
   and verify that the live build reads quotes through `study_set_source()`.
   The pre-migration function still serves quotes to the new build.
2. From the repository root, apply only the private quotes migration to the
   verified production project. Supabase CLI 3.5 uses `--remote` for the target.

   ```bash
   npx supabase@3.5.0 db query --remote="$FLASHFORGE_PROJECT_REF" \
     --file supabase/migrations/20261121000310_private_card_quotes.sql
   ```

3. Run every SQL check under `supabase/tests/` against production with the same
   `db query` command, one file at a time. The test fixtures roll back. For checks
   that return expected and actual values, compare every row. Pay particular
   attention to `card-quotes-private-check.sql`, `class-source-material-check.sql`,
   and `sets-editing-check.sql`.
4. Use a test assessment on the live site. Verify that the set owner sees quotes,
   an enrolled student sees them with source sharing enabled, and the same student
   sees no source material after sharing is turned off and the assessment is reopened.
5. Record the actual application date in the [migration log](../supabase/README.md#migration-log)
   and mark [#128](https://github.com/GABRIEL-CSTND/FlashForge/issues/128) complete
   after the database and live checks pass.

After the migration commits, use a build that reads quotes through
`study_set_source()` for an app rollback. An older build reads the emptied card
columns and needs a coordinated database restore to show quotes again.

## Admin access review (#138)

The December 6, 2026 production review verified that four of 14 FlashForge
accounts had admin access. The review decision was to retain all four admins.
No account roles changed.

For future reviews, confirm who needs admin access in **Admin → Users** and agree
on each person's role before making changes. Use that page to change an approved
account to **Teacher** or **Student**. FlashForge records role changes in its
audit log and prevents removing the last admin. Record the review outcome without
including account names or email addresses in the repository.

## Student email notifications

Start this rollout after the feature PR has been reviewed and merged into `dev`.

1. Apply `supabase/migrations/20261206000100_class_post_email_recipients.sql` to the
   database used by the test deployment. Run `supabase/tests/class-post-email-check.sql`
   there to check recipient eligibility and access restrictions.
2. Verify the sending domain in the team's Resend project. In Vercel **Preview**,
   set `RESEND_API_KEY`, `CLASS_NOTIFICATIONS_FROM`, and `CLASS_NOTIFICATIONS_SITE_URL`.
   Set `CLASS_NOTIFICATIONS_SITE_URL` to the HTTPS address students should visit
   from Preview emails. Store the API key in Vercel.
3. Deploy Preview and post a new assignment and a class file in a test class.
   Confirm that a verified enrolled student receives each email and can follow
   the link to My Classes.
4. For the release to `main`, apply the migration to production if it is still
   pending, then set the three variables in Vercel **Production** and deploy the
   reviewed code. Set `CLASS_NOTIFICATIONS_SITE_URL` to the live FlashForge URL.
   Record the production migration date in the Supabase migration log.

## Admin activity notifications (#182)

Roll out after the PR is reviewed and merged. Test with a separate Supabase
environment and its own Vercel deployment and secret before enabling production.

1. Apply `supabase/migrations/20261207000100_admin_activity_email.sql`. Run
   `supabase/tests/admin-activity-email-check.sql` in the test database. Email
   delivery starts disabled. The in-app inbox starts collecting when
   the migration is applied and keeps the latest 100 alerts per admin.
2. Configure Vercel with the shared Resend key, verified sender, and HTTPS site
   URL from the student email setup. Set `ADMIN_NOTIFICATIONS_SECRET` to a
   random secret of at least 32 bytes (for example, `openssl rand -hex 32`).
   Deploy the reviewed code. The site URL must reach the deployed route directly
   without sign-in, Vercel Deployment Protection, or a redirect.
3. Enable `pg_net`, `pg_cron`, Vault and `pgcrypto` in Supabase. In Vault, store
   that environment's secret as `flashforge_admin_notifications_secret` and the
   exact HTTPS job URL ending in `/api/internal/admin-activity-email` as
   `flashforge_admin_notifications_url`. The SQL below assumes Supabase's
   default `extensions` schema for `pgcrypto`. Run it as the database owner.

   ```sql
   select cron.schedule('flashforge-admin-activity-email', '* * * * *', $job$
     with config as (
       select floor(extract(epoch from now()))::bigint::text as ts,
         (select decrypted_secret from vault.decrypted_secrets
          where name = 'flashforge_admin_notifications_secret') as secret,
         (select decrypted_secret from vault.decrypted_secrets
          where name = 'flashforge_admin_notifications_url') as url
     )
     select net.http_post(
       url := config.url,
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'X-FlashForge-Timestamp', config.ts,
         'X-FlashForge-Signature', encode(extensions.hmac(
           'admin-activity-email:' || config.ts, config.secret, 'sha256'
         ), 'hex')
       ),
       timeout_milliseconds := 55000
     )
     from config where config.secret is not null and config.url like 'https://%';
   $job$);

   update private.admin_activity_email_settings set enabled = true where singleton;
   ```

4. Register a test Google account and complete a study attempt in the test
   environment. Verify both events in the admin notification bell and in a
   verified test admin's email inbox. Confirm the badge clears after marking
   alerts as read and stays clear in a second browser after refreshing. Search
   by the account ID under **Admin → Users**. Confirm the test user has no admin
   bell and an unverified admin receives in-app alerts only.
5. Repeat the setup for the production release after the test passes. For
   delivery troubleshooting, check the Vercel function logs, Resend dashboard,
   and status counts in `private.admin_activity_email_queue`. The sender retries
   for up to 23 hours after the first claim. Queue records expire after seven days
   while the worker is running. To pause email collection and new email sends,
   set `enabled` to `false`. To remove the schedule, run
   `select cron.unschedule('flashforge-admin-activity-email');` as the owner.

Activity covers registrations, new sign-in sessions, profile changes, saved study
actions, class activity and admin audit actions. Page views, local study interactions,
live game messages and signed-out use are outside the recorded activity scope.

## Teacher activity notifications (#183)

1. After the notification PRs are reviewed and merged, apply the admin activity
   migration first, then `supabase/migrations/20261208000100_teacher_activity_notifications.sql`.
   Run `supabase/tests/teacher-activity-notifications-check.sql` in the test database.
2. Deploy the reviewed app and the shared email worker from the admin notification
   rollout. To enable teacher email in the test environment, run:

   ```sql
   update private.admin_activity_email_settings set teacher_email_enabled = true where singleton;
   ```

3. As a test student, join a class and complete an assignment or quiz. Verify
   that the class teacher sees both in the bell and their verified email inbox.
   Verify another teacher sees neither event, and private practice creates no
   teacher alert. Confirm the class links open and the read state persists.
4. Repeat the setup for production after the test passes. To pause teacher email,
   set `teacher_email_enabled` to `false`. The in-app bell starts collecting
   when the migration is applied.
