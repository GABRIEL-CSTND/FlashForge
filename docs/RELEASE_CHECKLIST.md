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
