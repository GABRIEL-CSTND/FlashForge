-- #134: Enforce the save-set title limit on direct renames too.
-- Keep existing titles intact. New titles and renames must pass the check.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.flashcard_sets'::regclass
      and conname = 'flashcard_sets_title_check'
  ) then
    alter table public.flashcard_sets
      add constraint flashcard_sets_title_check
      check (char_length(title) <= 256 and title ~ '[^[:space:]]') not valid;
  end if;
end $$;
