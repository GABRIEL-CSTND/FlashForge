# Changelog

Notable changes to FlashForge, newest first. Issue and PR numbers refer to
[GABRIEL-CSTND/FlashForge](https://github.com/GABRIEL-CSTND/FlashForge).

## Unreleased (on `dev`, not on the live site yet)

Changes merged into `dev` after the second 2026-12-10 release go here, and reach the live
site with the next release of `dev` to `main`.

## 2026-12-10, second release

Released to the live site on 2026-12-10 (PR #226), after #224 the same day. No database
changes.

### Added

- **How to study, on the desk (#225).** A small **?** beside *Card 3 of 10* (or *Question 3 of
  10*) opens a short guide: how to flip a card and sort it onto a pile (or press → and ←),
  how Type and Match work, what *View*, *← Previous* and *Read aloud* do, and the keyboard
  shortcuts. Quizzes get their own version. It says "tap" on a phone, leaves out what a
  forward-only assignment doesn't have, and closes with Escape or a click outside.

## 2026-12-10

Released to the live site on 2026-12-10 (PR #224): everything merged into `dev` after the
2026-11-16 release. There is only one Supabase database, so the migrations in this section
were already applied there before the release, except two that wait on purpose. The private
card quotes migration (`20261121000310`, #128) goes in after this release is deployed, as the
[release checklist](RELEASE_CHECKLIST.md#private-card-quotes-cutover-128) says, and
`20261206000100` waits until email delivery is set up. Error reports (#136) and notification
emails stay off on the live site until their settings are added in Vercel.

### Security

- **Saved set validation (#134).** Saving checks titles up to 256 characters and
  source filenames or links up to 2,048 characters. The database also enforces the
  title limit on renames, and save errors keep database details in server logs.
  Removed five unused starter images.
- **Browser security headers (#130).** FlashForge blocks framing, disables MIME sniffing,
  limits referrer details on cross-origin requests, and disables camera, microphone and geolocation access.
- **Dependabot is on, and the dev tools are patched (#135).** Dependabot alerts and
  security updates are turned on for the repository. Its first pull requests patch
  `brace-expansion`, `minimatch` and `source-map-js` (#166, #167, #171) and move `vitest`
  from 3.2.7 to 5.1.2 (#169), fixing the `vitest`, `@vitest/mocker` and `tinypool`
  advisories. vitest 5 needs `@types/node` 22 or newer and Node 22.12 or newer, so
  `@types/node` moves from 20.19.43 to 22.20.7 and the README now asks for Node 22.12;
  `vitest.config.ts` sets the JSX runtime with Vite 8's `oxc` option instead of
  `esbuild`. `npm audit --omit=dev` reports nothing.

### Fixed

- **Review follow-ups for #204, #205 and #208.** Missed it practice in Match counts its
  rounds from the practice cards when more cards arrive while the AI is still writing
  (it showed too many rounds and could deal a one-card round). Clicking a flashcard to
  flip it no longer draws the keyboard focus ring. The role chooser keeps Shift+Tab
  inside the dialog after *I'm a teacher* is chosen: `ModalDialog` now treats a radio
  group as one tab stop.
- **Study desk streaming & empty-deck percentage (#204).** Preserved active and
  completed Match round boundaries when new cards stream in so pairings are never wiped
  and the desk never soft-locks, prevented `onComplete` from firing before all
  `expected` cards arrive in `FlashcardDesk` and `QuizDesk`, and guarded empty-deck
  percentages against `NaN% correct`.
- **FlashcardDesk Flip-mode scrolling & Match practice focus (#205).** Enabled
  `pointer-events: auto` on the current card in Flip mode so overflowing card text can
  scroll while clicks (excluding text selections) focus and trigger the flip button,
  and moved focus to the first slip of `MatchBoard` when starting Missed-it practice
  from Match mode.
- **RoleChooser and StudentResultsPanel modal focus & scroll (#208).** Migrated
  `RoleChooser` and `StudentResultsPanel` to the shared `ModalDialog` wrapper so both
  trap keyboard focus inside while open, restore focus on close, scroll cleanly without
  clipping on short viewports (`max-h-[calc(100dvh-3rem)] overflow-y-auto`), and keep
  mandatory role selection open on `Escape`.
- **CardEditor tablist keyboard navigation and set rename accessibility (#210).** Added
  roving `tabIndex` and `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard switching with
  focus movement to `CardEditor` tabs, and added `aria-label`, `aria-invalid`,
  `aria-describedby`, and `role="alert"` error announcements to the set rename input.
- **Save Set and Open Room error recovery (#202).** Wrapped `handleSave` on `/` and
  `host()` on `/play` in `try/catch` so network or room-claim failures re-enable the
  buttons and show an accessible error message instead of staying stuck on `"Saving..."`
  or `"Opening a room…"`, while keeping `"Opening a room…"` disabled during navigation
  after a successful claim.
- **Live game reload state, focus restoration, and announcements (#207).** Locked
  already-answered choice slips and preserved `"Not this time."` verdicts when
  reloading mid-question (including `answered` on `reveal.results` in `roomView()`),
  moved focus to `"Locked in. Waiting for the others…"` on choice picks and kept focus
  on the stage when `GuessForm` unmounts or host confirmations toggle, added
  `aria-live="polite"` / `role="status"` to question reveal and time-up banners, added
  a retry button and `role="alert"` to saved-deck load errors in `DeckPicker`, and
  marked empty nickname errors with `aria-invalid` and `role="alert"` on `/play`.
- **Upgraded Next.js to 16.5.1 (#194):** upgraded `next` and `eslint-config-next` from
  16.4.6 to 16.5.1 so Chrome's hidden-document `ViewTransition` skip reason is treated as
  an expected skip instead of triggering a global recoverable error (React #38034), while
  genuine snapshot failures still report. Committed the `AGENTS.md` generated by Next
  16.5.1 and added `components/desk/view-transition.test.ts`.
- **Assignment dialog focus (#186).** Keyboard focus stays in the dialog and returns to its opener. Older Safari uses a visibility fallback.
- **Generator cancellation (#188).** Leaving intentionally can cancel an unfinished guide. A network interruption can still finish into History for signed-in users. Provider attempts use separate model budgets, and a full source store no longer discards a completed guide.
- **Student NotificationBell clamping, stale-fetch guard, and error state (#203).**
  Added `sm:max-w-[calc(100vw-2rem)]` and horizontal viewport clamping to
  `NotificationBell`, guarded against out-of-order responses across concurrent refreshes
  or account switches, and added loading/error states with a `"Try again"` button instead
  of silently showing `"No teacher posts yet"`.
- **ActivityNotificationBell popover clipping (#197).** Aligned the admin and teacher
  notification bell popover to open to the right (`sm:left-0` and `sm:top-[calc(100%+10px)]`,
  matching `NotificationBell`) with `sm:max-w-[calc(100vw-2rem)]` and horizontal viewport
  clamping so the panel stays inside the viewport across mobile, tablet, and desktop widths.
- **NotesSheet focus ring and drag-leave highlight (#209).** Added a `:focus-visible`
  inset brass ring on `.notes-sheet` for keyboard users and guarded `onDragLeave` so
  dragging a file over child elements no longer flickers the drop highlight off.
- **SlipMenu overflow, clipping, and downward option order (#196).** Added horizontal
  and vertical scrollport padding with `overflow-x: hidden` and subtle scrollbar styling
  when `SlipMenu` needs vertical scrolling so rotated paper slips are not clipped and
  never trigger a horizontal scrollbar. When `SlipMenu` flips downward near the top of
  the viewport, options now render in natural top-to-bottom order (`flex-col`) with
  matching `ArrowUp`/`ArrowDown` navigation, and inline layout styles reset cleanly on
  viewport resize and reopen.
- **MatchBoard mobile term slips and grading labels (#206).** Added vertical padding
  (`py-2`), `min-w-0`, and `[overflow-wrap:anywhere]` to mobile term slips so long
  words wrap cleanly in the 2-column grid, and added `Right`/`Wrong` status to
  submitted term slips' `aria-label`.
- **Admin search loading state (#201).** Submitting the search form on `/admin/sets` or
  `/admin/users` with an unchanged (or empty) query now re-runs the fetch instead of
  leaving the page stuck on `"Loading sets..."` or `"Loading users..."`.
- **Large PDF uploads (#132).** Dense page text fits the upload limit, with sampling
  spread across the document when trimming alone is insufficient. The browser keeps
  reading between page batches in background tabs without relying on timers. Reader
  download failures and PDFs just above 100 MB have clearer messages.
- **Removed ownerless study sets and scoped set access strictly to owners, classes and admins (#131):**
  legacy study sets without an owner (`user_id` null) and their cards, assignments and
  attempts are removed by migration `20261128000200_remove_ownerless_sets.sql`.
  `flashcard_sets.user_id` is now `NOT NULL`, the `"Sets are viewable by owner or anon-created"`
  policy is replaced by `"Sets are viewable by owner"`, and `study_set_source()` and
  `lib/attempts.ts` no longer grant access to ownerless sets. Applied to the live database
  on 2026-11-30: it removed 28 sets and their 128 cards, none of them assigned to a class
  or with saved scores. `20261121000310_private_card_quotes.sql`, still to be applied, no
  longer brings back the ownerless rule in `study_set_source()`.
- **Upgraded Next.js to 16.4.6 (#127):** upgraded `next` and `eslint-config-next` from
  16.3.3 to 16.4.6, resolving all 17 published `next` security advisories (`npm audit`
  now reports nothing for `next`).
- **One Read aloud switch (#117):** the study desk had a Read aloud button and a separate
  Auto switch that did nearly the same thing, which confused people. They're now one brass
  **Read aloud** switch: turning it on reads the card on screen straight away, then each
  card as it comes up and the answer once it's shown (on quizzes too, which before only
  read the answer when asked); turning it off stops the reading. The choice is remembered
  on the device as before.
- **Database checks no longer depend on who's an admin:** `assignments-rls-check.sql`,
  `generation-limits-check.sql`, `generation-logs-check.sql` and `admin-users-check.sql`
  took the oldest live accounts as their students and non-admins. Once those accounts
  became admins, 8 rows failed: admins can read every set and change the limits, and
  one account's real role change was counted with the check's own. Each check now makes
  its own accounts inside the transaction and gives them the roles it needs.

### Added

- **Teacher activity notifications (#183):** teachers get a header notification bell
  (`ActivityNotificationBell.tsx`) with a server-saved unread badge when a student joins
  one of their classes or completes one of its assignments or quizzes (up to 100 recent
  alerts per teacher, with a link to the class; private practice and other teachers'
  classes are excluded, and alerts disappear if the student leaves or is removed). When
  teacher email alerts are enabled, the shared Resend worker also emails the teacher's
  verified address. Migration `20261208000100_teacher_activity_notifications.sql` (apply
  before deploying the app).
- **Admin activity notifications (#182):** admins get a header notification bell
  (`ActivityNotificationBell.tsx`) listing the latest 100 recorded events per admin with
  server-saved read state across devices: new user registrations, every sign-in, account
  deletions, profile name changes, role choices, generated and deleted History guides,
  saved, edited, renamed and deleted sets, completed study attempts, class and assignment
  changes, and admin audit actions. **Admin → Users** now also searches by exact account
  UUID so admins can look up an alert's `Account ID`. When admin email delivery is
  enabled, a signed `pg_cron` worker (`/api/internal/admin-activity-email`) emails
  verified admins via Resend on **new user registrations** (`New user registered`), while
  keeping sign-ins and routine activity in the bell so Resend's 100/day free quota is
  preserved. Migration `20261207000100_admin_activity_email.sql` (apply before deploying
  the app).
- **See the cards in the Got it and Missed it piles (#149):** the top card on each
  non-empty flashcard pile shows its term in the laptop layout. **View** on the pile label
  or **View cards** below the phone tray opens a dialog listing the sorted cards with their
  clues and terms. Forward-only assessments hide the pile terms and View buttons (#102).
- **Student email notifications.** FlashForge can email enrolled students about
  new assignments, quizzes, learning materials, and class files. Delivery requires
  a verified sender domain and configured Resend credentials.
- **Error reporting (#136).** An optional Sentry integration reports browser and
  server failures without sending account details, study material, or raw error
  content. The Privacy page explains what these reports contain.
- **Stay in the card-entry tab when adding cards (#105):** added a dedicated *Enter cards*
  tab in `CardEditor` for back-to-back flashcard and question creation. Saving a new card
  persists it immediately without closing the editor or switching back to the study view,
  resets the question and answer inputs, returns focus to the first input field, increments
  the card counter, and displays an inline *Card saved!* status badge.
- **Shared daily generation limit (#133).** FlashForge starts with a cap of 20
  AI study guide attempts per quota day across all accounts and signed-out
  visitors. Admins can change it on **Admin → Usage**. When it runs out, users
  see the reset time in their own time zone.
- **Forward-only assessments (#102).** Teachers can turn off **Allow going back** for a class assignment or quiz. Students see the setting before opening the assessment and move through cards in order.
- **Previous card during study (#101).** Review earlier flashcards in Flip or Type mode
  and earlier quiz questions. Previously recorded answers and scores are preserved when you resume.
- **Student notification bell for teacher posts (#110):** signed-in students get a bell on
  the front of the card box, with a badge counting the assignments, quizzes, learning
  materials and class files their teachers posted that they haven't opened. It checks when
  a page opens, when the bell is opened and when the window gets focus, so a new post shows
  up the next time a student opens a page or comes back to the tab. It isn't live yet:
  that needs a migration (see ARCHITECTURE, "Student notifications"). The bell opens a
  list of recent posts with times, class and teacher; picking one opens it and marks it
  read, and *Mark all as read* clears the badge. What's been read is remembered on that
  device (`localStorage`). On a phone the list spans the front of the card box.
- **View source file (#111):** a guide made from a file keeps the file, so its owner can open
  it again from History or the saved set: PDFs and photos show in the page, TXT, Word and
  PowerPoint files as text, and any can be downloaded. The new deck has it too, right after
  it's made, signed in or not. Signed in, the browser sends a PDF's original along with its
  text (#44) when both fit in one request; for a bigger PDF the text is kept. Saving a guide
  gives the set the same copy, and each user keeps up to 25 MB of files (150 MB for
  everyone), the oldest unsaved guides' files making room first. Only the owner can open
  them. Migrations `20261121000100_guide_source_files.sql` and
  `20261121000110_guide_source_files_room.sql`. See ARCHITECTURE, "Source files".
- **Share source material with a class (#116):** when a teacher posts a set to a class,
  *Share source material with students* (off unless turned on; also a checkbox under the item
  on the class page) lets the class's students open the set's file and see its cards' quotes
  while they study it. Otherwise only the set's owner sees them. Migrations
  `20261121000300_class_source_material.sql` (the setting, and `study_set_source()`, which the
  set page now reads the quotes through) and `20261121000310_private_card_quotes.sql` (moves
  the quotes off the cards; apply it with the release to `main`).
- **Play live (#26): quiz friends at the same time**, in the style of jklm.fun's PopSauce.
  *Play live* on the front of the card box opens `/play`: pick a nickname, then open a room
  or join one with its 4-character code (or link, `/play/K7MQ`). No account is needed.
  - **The lobby:** players arrive while the host picks the deck. The host can make a new one
    right there, exactly as on the home page; its cards are never shown, only how many have
    been written, so the host can play fairly. Signed in, the host can also pick a deck from
    My Sets or History, and players are told the host may know the answers. A set's page
    has *Play live with friends*, which opens a room with that deck. The host picks 10, 20
    or 30 seconds a question and whether to play too (off: just run it, on a projector).
  - **The game:** everyone gets the same question at once, with a countdown. Multiple
    choice and true or false take one pick, kept secret until time is up; flashcards and a
    mixed quiz's Part III are typed, and can be guessed until right, with one typo allowed
    (`checkTypedAnswer`). A right answer earns 50 points plus up to 50 for speed. The answer
    shows when time is up or everyone has answered, for 4 seconds, then the next question
    comes. Then a podium, the standings and *Play again*.
  - **How it works:** the host's browser runs the game (`lib/live-game.ts`), and the other
    browsers talk to it through two public Supabase Realtime broadcast channels per room
    (`lib/live-room.ts`): the room, which only the host sends on, and the host's inbox,
    which players send to over Realtime's REST API without joining it. No database tables,
    migration or API routes. Nothing about a game is saved, and it doesn't count toward
    scores or grade books. Rooms hold 30 players. See ARCHITECTURE, "Live games".
  - The home page's request code is now also in `lib/guide-request.ts`, which the lobby
    uses; the home page moves onto it once its redesign (#108) has settled.
  - Answer slips can keep a pick secret: lifted with a brass edge until the answer is known.
- **Class files (#112):** teachers post files to a class under *Class files* on its page (PDF,
  Word, PowerPoint, TXT or photos, up to 4 MB each), and the class's students download them
  from *My classes*. A teacher's classes keep up to 50 MB of files in all (100 MB for
  everyone); a file that doesn't fit is refused with a message. Files go with their class.
  Migration `20261121000400_class_file_posts.sql`.
- **Full screen (#126):** a four-corner button beside *Play live* on the front of the card
  box puts the whole app in full screen and back. Browsers that can't (Safari on iPhone,
  for one) don't show it; if the browser refuses, a short note says so for 4 seconds.

### Changed

- **Admin alerts show names (#182).** The admin notification bell shows the person's
  name instead of their account ID. The names are looked up each time the bell loads, so
  an alert shows the person's current name. An account without a name still shows its
  account ID.
- **Automated pull request checks (#139).** GitHub Actions runs TypeScript, lint,
  and tests on pull requests into `dev` and `main` using Node.js 24 and placeholder
  environment variables.
- **Custom deck sizes, up to 50 cards (#104):** the Make Card's *how many* slips add 40
  and 50 to the presets and take any whole number from 5 to 50 typed in (it was 5 to 30).
  Decks over 30 get more time: `/api/generate` may run for 150 seconds (was 90), each
  question over 30 adds 2.5 seconds to the AI's budget and 1.5 seconds to each model's
  timeout, and a timeout on such a deck goes straight to the next model. The page says a
  deck that big can take a couple of minutes.
- **Assignments, quizzes and learning materials (#115):** a teacher shares a set with a class
  as an assignment, a quiz or a learning material, and can change it later on the class
  page; the class page and *My classes* list the three apart. Assignments and quizzes have
  due dates and Grade Book scores as before. Learning materials are for practice: no due
  date, and studying them isn't scored for the teacher. Making a graded set a learning
  material asks first, since its scores leave the Grade Book until it's changed back.
  Sets shared before are assignments. Migration `20261121000200_class_content_categories.sql`.
- **Match is checked when you submit (#119):** picking a clue and a term only pairs them. Each
  pair takes its own colour (blue, purple, teal, orange or pink) and number, and any pair can
  be taken apart or moved. **Submit Answers** checks the whole round at once: right pairs turn
  green, wrong ones red pencil with the right term under the clue, and the quotes appear. A
  card's answer is the term it was paired with when the round was submitted, not the first
  one picked, so changing your mind before submitting no longer counts against you.
- **Sign in with Google asks which account to use:** Google always shows its account
  chooser (`prompt: 'select_account'`), so someone on a shared or school computer no
  longer signs straight back in as whoever used it last.

## 2026-11-16: the desk redesign

Released to the live site on 2026-11-16 (PR #99, `main` = `bde2106`), together with the next
section. The new look was built in 7 phases on the `UI_changes` branch and merged into `dev`
on 2026-11-11. It changes how the app looks, not how it works.

### Changed
- **Friendly error and 404 pages** (2026-11-14, #91): a page that breaks shows *Something
  went wrong* on the desk sheet, with *Try again* and *Back to desk* (`app/error.tsx`), and an
  address that isn't a page shows a 404 on the desk with links to make a deck or open My Sets
  (`app/not-found.tsx`), instead of Next's plain ones. History's empty note now links to
  *Make a deck*. *Try again* uses `retry()`, which loads the page again. Tests: 2 new.
- **You watch the deck being made** (2026-11-12): while the AI writes the guide, the notes
  sheet turns into a scene on the desk instead of a checklist under it. A pencil writes a
  card line by line, the card goes onto a small deck, the deck is riffle shuffled and a fresh
  card comes up, over and over until the cards arrive (`components/make/MakingDeck.tsx`).
  - Under it: what's being made (*Making 10 medium flashcards*, from what, how long it can
    take) and the same steps as before, which screen readers follow.
  - The notes sheet, the deck being made and the new cards turn into one another like pages
    (`components/desk/DeskTurn.tsx`). A failed guide turns back to the notes sheet, with the
    problem on the Make card as before.
  - It shows the work going on until the first cards arrive. Since #94 (below), flashcards
    and multiple choice stream their cards, so the scene gives way to the spread early.
  - With reduced motion it holds still: the card written, the pencil beside it.
  - Tests: one for the scene in place of the notes sheet; 862 in all. Checked in Edge, frame
    by frame through the loop, on a phone's width, with reduced motion, and on the real page
    with the AI's answer made up in the browser (no quota used).
- **Cards land as they're written** (2026-11-14, #94): for flashcards and multiple choice,
  the API sends the first cards while the AI writes the rest, so the deck being made turns
  into the spread as soon as they're written, and the cards land one at a time (*4 of 10
  cards written…*). **Start studying** works straight away: new cards join the back of the
  deck. Save waits for the whole deck.
  - Gemini streams its answer, and `createItemScanner()` in `lib/gemini.ts` picks out each
    card as soon as it's complete. Each is checked like the final deck, which keeps the same
    cards in the same order.
  - If the AI stops partway, the cards on the desk stay as a shorter deck. If it had to
    start again, the study desk starts over with the new deck. Leaving a deck that's still
    being written stops it.
  - True or false, mixed quizzes and the backup model still arrive whole, as does a deck
    brought back after signing in (#89's sign-in save, merged in).
  - Tests: streaming in `lib/gemini.ts`, the study desks taking new cards, and the home page
    (the first cards, a deck cut short, leaving mid-way).
- **Pages turn instead of swapping** (2026-11-07): moving to another page fades the old one
  out as it sinks a little, and the new one rises into place (React's `<ViewTransition>` in
  `components/desk/PageTurn.tsx`, around every page). A deck picked up in the library still
  morphs into the page it opens.
  - Back and Forward ease the new page in too (React runs no view transition for them),
    except after a phone's swipe back, which the browser already animates.
  - What a page loads arrives instead of popping in: decks, folders and class trays one
    after another, and pages that showed only "Loading…" all at once, the study desk
    included. "Loading…" only shows when loading takes more than a moment.
  - With reduced motion, pages and what they load only fade.
  - Tests: 6 for `PageTurn`; 851 in all. Checked in Edge with the animations slowed down.
- **The old look is gone** (phase 7, 2026-11-06): the admin pages (users, sets, AI usage),
  the role chooser, the card editor and the last set and History screens use the desk's
  colors, and the redesign's seven phases are done.
  - Tailwind's gray, red and amber classes became the desk's `muted`, `pencil` and
    `brass-ink` in 16 files. Green stays only as `green-800` for right answers and saved
    states, which reads at 4.5:1 on paper.
  - Emoji buttons are words now: *Save this study guide*, *Save to My Sets*, *Assign to
    class*, *Delete this set*. The tests use the new names.
  - A class page's loading and not-found states lie on the desk, so the paper sheet doesn't
    flash in first.
  - What's next: the team signs off on the printed desk, and `UI_changes` goes to `dev`.
  - Tests: 845 in all.
- **The teacher pages are on the desk** (phase 6, 2026-11-06), following the canvas's
  `Desk-Printed-Teacher`.
  - **Your classes** (was *Teacher dashboard*): each class is a kraft folder with its name,
    student count and join code on a brass plate; a new class is named in the empty folder at
    the end.
  - **A class**: the join code on a paper plate (*Copy code*, *Get a new code*), the assigned
    sets as decks tagged with their due date or *Overdue*, and the roster on a sheet of paper.
    *📊 Student results* is now **Open the grade book**.
  - **The grade book** (was *Student results*) is on a sheet of paper; **An assignment**'s page
    lays its cards out hardest first, each with its % wrong and a red bar.
  - The "Assign to class" and student results dialogs moved onto the paper colors.
  - Not yet: overdue counts on the folders (the classes API doesn't return them) and assigning
    from the class page; sets are still assigned from the set page.
  - Tests: the class and assignment page tests use the new names: 845 in all.
- **The library is on the desk** (phase 5, 2026-11-06): My Sets, History and My Classes lay
  their sets out as decks on the leather, each with a paper tag, as in the canvas's
  `Desk-Printed-Library`.
  - **My Sets** tags each deck with its best score (*Best 9 of 10*) or *Not studied yet*,
    and ends with a **New deck** outline. Delete is a word under the deck instead of 🗑.
  - **History** tags each guide with its day and *saved* or *not saved*, and an unsaved one
    can be saved with **Save to My Sets** right there. Remove replaces 🗑 (same name for
    screen readers: *Remove <title> from history*).
  - **My Classes** puts each class in a tray with its name and teacher on a label, and its
    assignments as decks tagged with the due date, *Overdue*, or *Done · best 8/10*. Join a
    class is a paper card beside the trays. The "+ New set" and "My Sets" links are gone:
    the card box has the tabs.
  - Picking up a deck morphs it into the set or guide it opens (React `<ViewTransition>`,
    where the browser supports it), through a new *Opening the deck…* state on `/sets/[id]`
    and `/history/[id]`.
  - New in `components/desk/`: `LibraryDesk`, `LibraryDeck`, `PaperTag`, `DeckMorph`,
    `OpeningDeck`; helpers in `lib/library.ts`. The old lint error in `app/my-sets/page.tsx`
    is fixed, so lint shows 2 known errors now.
  - Tests: a new My Sets page test, saving from History, the library helpers, and the
    class and History tests updated for the decks: 845 in all.
- **Quizzes are taken on the desk** (phase 4, 2026-11-05): multiple choice, true or
  false and mixed quizzes use the same desk as flashcards: the deck on the left, the
  question card in the middle, and **Right** and **Wrong** piles on the right (trays on a
  phone).
  - The answers are paper slips under the card: four lettered slips (A–D) for multiple
    choice, True and False for a statement. Picking one shows the verdict on the card
    (multiple choice now gets *✓ Correct* or *✗ Not quite. The answer is …* too), the
    correction of a false statement and the quote. The right slip lifts with a brass
    edge and a wrong pick is struck through.
  - **Next question** (*Next statement* in true or false) puts the card on its pile, and
    the last one says **See your score**. *← Prev* is gone, as in the flashcard desk.
  - A mixed quiz opens each part with its own card (*Part II*, **Begin Part II**), and
    Part III is typed on the card like the flashcards' Type mode.
  - At the end, **Try the wrong ones again** deals the Wrong pile again for practice (not
    saved), and **Start over** (was *Try Again*) starts the quiz over and is saved as
    before.
  - Quizzes get the pencil (*Edit cards*) and the brass Read aloud and Auto buttons; Auto
    reads a part's card too.
  - `components/study/QuizViewer.tsx` is replaced by `QuizDesk.tsx` and `AnswerSlips.tsx`.
    The line to type on (`TypedForm.tsx`), the pencil (`components/desk/Pencil.tsx`), the
    line above the desk and the text sizes are shared with the flashcard desk now.
  - Tests: the quiz tests use the new button names, plus tests for the slips, the piles,
    the practice round, focus and reading a part's card: 832 in all.
- **Making a deck happens on the desk** (phase 3, 2026-11-05): one notes sheet takes a
  file (dropped or chosen), notes, a link or a topic, and says what it found ("Looks like a
  topic"), with *Use it as notes* when the guess is wrong. A web address works without
  https://. The "Make me 10 medium flashcards" card replaces the option buttons: each word
  opens paper slips. *Generate Study Guide* is now **Make my deck**. The new cards land one
  by one in a spread, and **Start studying** gathers them onto the study desk. The steps
  while it works are a paper tag. Tests: 825 in all.
- **Flashcards are studied on the desk** (phase 2, 2026-11-05): the deck on the left, the
  card in the middle and the Got it / Missed it piles on the right. On a phone the deck
  peeks out above the card and the piles are trays under it.
  - Click the card to turn it over, then click a pile or press → (Got it) or ← (Missed
    it). Every card gets sorted, so *← Prev*, *Next →* and "not marked" are gone.
  - When the deck is done, a note shows the score, and clicking the Missed it pile deals
    those cards again for practice (not saved). *Review Again* starts the whole deck
    over and is saved as before.
  - **Type** writes the answer on the card. *Check* turns it over with the verdict, and
    *Next card* puts it on the pile the verdict says.
  - **Match** lays out rounds of up to 5 as paper slips: pick a clue and then its term,
    or the other way round. A right pair gets a brass edge and shows its quote; a wrong
    pick flashes red and that clue counts as missed. The first term picked for each clue
    is what's saved, so scores work as before. The dropdowns and *Check answers* are gone.
  - Brass buttons for Flip, Type, Match and Read aloud. The pencil on the desk opens the
    card editor, in place of the *✏️ Edit cards* link (quizzes show an *Edit cards* link).
  - Multiple choice, true or false and mixed quizzes look as they did until phase 4.
  - `components/StudyViewer.tsx` was split into `components/study/*`, keeping its
    scoring and Read aloud code; new `PaperCard` and `useDeskLayout` in `components/desk/`.
  - Tests: the flashcard tests were rewritten for the desk, plus tests for the card and
    the desk layout at four widths: 815 tests in all.
- **Every page sits on a desk** (phase 1, 2026-11-05): a green leather desk with the page
  on a sheet of cream paper, Instrument Sans for text, Fraunces for titles, and brass as
  the one accent color.
  - The header links moved into a **card box** at the top left: its brass *FlashForge*
    button starts a new guide, and a tab sticks up for each section you can open (My
    Sets, History, then My Classes, Classes or Admin, by role). The open section's tab
    stands tallest.
  - The account moved onto a **library card** at the top right: your name, role and
    Sign out, or Sign in with Google.
  - Main buttons are brass with dark text. `.btn-primary` itself turned brass, so every
    main button changed at once (the plan had a separate `.btn-brass` class). Links are
    a darker brass that's readable on paper.
  - Choices filled with the accent color (Upload a file / Paste text / Web link / Topic,
    and Flip / Type / Match) have dark text, since white on brass was hard to read.
  - The leather and paper textures are small tiles made by `scripts/make-textures.cjs`.
- **No dark mode for now:** the paper always stays light.
- Lint skips the Claude app's worktrees (`.claude/`), as the tests already did, and
  allows `require()` in Node scripts.
- The header tests (`app/upload-header.test.tsx`) became tests for the card box and the
  library card (`components/desk/`): 805 tests in all.

## 2026-11-16

Released to the live site on 2026-11-16 (PR #99), with the desk redesign above: everything
done on `dev` between the 2026-10-04 release and 2026-11-14. There is only one Supabase
database, so changes marked **(live)** were applied there before the release.

### Security
- **Browsers can't write cards, even if a policy slips later (live)** (PR #84 and its review):
  RLS already stopped browsers from adding sets or changing cards, but the tables still
  granted them insert, update and delete. Those grants are gone, so the public key can't
  write cards or add sets at all. Signed-in users can still rename and delete their own
  sets, but renaming is now the only change they can make: before, an owner could change
  a set's study type straight through the database, leaving, say, a "multiple choice" set
  whose cards have no choices. Unused truncate, trigger and references grants were
  removed too. (Migrations `20261112000100_server_only_card_writes.sql` and
  `20261112000200_tighten_set_grants.sql`, checked by
  `supabase/tests/server-only-card-writes-check.sql`.)
- **Failed guides can't be repeated all day** (#41): a guide that failed after the AI was
  asked didn't count toward the daily limit, so someone could keep sending, say, a photo
  with nothing to study in it, and about 20 tries used up the AI quota everyone shares.
  Failed guides that asked the AI now have their own daily cap, the same size as the
  limit; past it, new guides are paused until the quota resets, with a message saying
  why. Failures before the AI is asked still don't count. (Migration
  `20261031000100_limit_failed_guides.sql`.)
- Web links (#74) are fetched with protections against server-side request forgery:
  only http/https on ports 80 and 443, every resolved address must be public (checked
  as the connection is made, and again after each redirect), and pages are capped at
  2 MB and 10 seconds. The page text is read without patterns that a hostile page could
  make slow.
- Saving a generated guide now checks the study type and every card with the card
  editor's rules, so a set can't be saved in a shape the study screen can't show, and an
  unknown study type is refused by the database too (#68).
- Admins can now read every study set (to check reported or broken content), but still
  can't edit or delete other people's sets except through the logged admin delete
  (#61). All 8 database check files pass (117 cases).
- Role changes by admins happen in one locked database transaction that refuses to
  remove the last admin, and every change is written to a new server-only `audit_log`
  (#60, 16 of 16 database checks pass).
- Study results can only be written by the server, which scores them from the real cards
  (#57). Teachers can read a student's results only for their own class's assignments,
  and never private study. All 6 database check files pass (86 cases).
- Card access now always follows set access (#56): the cards policy checks the set
  through the set's own RLS, so the two can't drift apart. All 5 database check files pass
  (69 cases), and they now reset the simulated sign-in before acting as anonymous.
- **Closed two database holes (live)** (#46). Anyone with the public anon key could read
  every flashcard, including 110 cards in private sets, and anyone could insert sets
  with any owner. Both policies were removed. The public API now returns only legacy
  ownerless cards, and anonymous inserts are rejected.
- **Database schema and RLS policies are now in the repo** (`supabase/migrations/`),
  with SQL checks in `supabase/tests/` that simulate users in a rolled-back
  transaction (#46).
- The Gemini API key is sent in a request header instead of the URL (#40).
- Vitest updated 3.2.4 → 3.2.7 (fixes a critical advisory for the Vitest UI server).
  Advisories that are still open are listed under *Known limitations* in
  `docs/ARCHITECTURE.md`.

### Added
- **Privacy page and deleting your account** (2026-11-14, #88, PR #96): a *Privacy* page at
  `/privacy`, linked from the library card, says what's kept, who can see it (classmates,
  teachers, admins, and Google on the Gemini free tier) and how long. Signed in, *Delete my
  account and data* deletes the account through Supabase Auth, and the database removes
  everything tied to it in the same step (`DELETE /api/profile/data`, `lib/user-data.ts`).
  - A teacher's account takes their classes and assigned sets along, and so their students'
    scores on those sets. Records of AI use and admin actions stay, without the person.
  - The last admin can't delete their account. A failed delete is reported as one: the
    account isn't left alive behind a "deleted" message.
  - Tests: the delete route, `deleteUserData()` and the page, including the facts its text
    must keep right.
- **User Guide** (#25, PR #93): a *Guide* page at `/guide`, reached from a new *Guide* tab
  in the card box (shown to everyone, signed in or not) and from the home page's tip note.
  It covers making a deck (the notes sheet, the Make card, watching the deck being made,
  the spread), each kind of source, the study formats and modes, the library and History,
  classes for teachers and students, and an FAQ. From the review: facts the app doesn't
  back up were corrected (the join code format, when the daily limit resets, what Auto
  read-aloud does, keyboard keys, typo tolerance, which cards have quotes, no spaced
  repetition), and the page is a static server component. Tests: 10 for the page, 6 for
  the card box; 872 in all.
- **History (live)**: signed in, every study guide you make is kept on a new **History** page
  (linked next to My Sets), saved or not: newest first, with its type, number of
  questions, date and a *Saved* badge. Open one to study it again, or save it to My Sets
  if you didn't; 🗑 removes it from History (a saved set stays in My Sets). Leaving a new
  guide no longer warns that it will be lost when it's in History. New `guide_history`
  table (migration `20261029000200_guide_history.sql`): only its owner can read or remove
  an entry, and only the server adds them. Guides made before this, or while signed out,
  aren't in History.
- **Large PDFs** (#44): a big lecture PDF no longer fails or takes ages to send. The
  browser now reads the PDF itself and sends only its text, so a 12 MB, 300-page PDF goes
  up as about 32 KB and gets past the 4 MB request limit; PDFs can now be up to 100 MB and
  2,000 pages. While it reads, the upload page shows how far it has got (*Reading your PDF
  on this device (12 of 140 pages)*). The guide and its page numbers come out exactly as
  they do for a PDF sent whole. A scanned PDF (pictures of pages) is still sent as a file,
  so a scan over 4 MB gets a plain message saying why; a password-protected PDF and one with
  too many pages get their own. Other files keep the 4 MB limit.
- **Whole long documents** (#38): a PDF or text file longer than the 30,000 characters the
  AI takes is no longer cut off after roughly its first 10 pages. Pages, or paragraphs,
  from across the whole document are sent instead, always with the first and the last,
  and each keeps its real page or line number for the quotes under the cards. Wherever
  something was left out, the AI sees a "part of the document left out" line, so a
  sentence cut off at the end of one page isn't read as going on in a later one, and no
  quote is accepted across that gap.
- **Quotes under cards** (#21): once a card is answered, it shows the sentence of the notes it
  was made from, and the page of a PDF or the line of a text file or pasted notes ("From
  the document · Page 3"). The AI is asked for the sentence, and the app only shows it if
  it's really in the notes. Saved with the set. Not for photos or scanned PDFs, which have
  no text to check against.
- **Topics and difficulty** (#79): with no notes, students can type a topic ("photosynthesis",
  "the OSI model"); the app looks it up on Wikipedia, makes the guide from the best
  article (skipping "may refer to" pages) and credits it with a link. While it works,
  the progress steps say it's looking the topic up on Wikipedia. Every guide can
  also be **Easy**, **Medium** or **Hard**, for any kind of guide and any source. Still
  one AI request per guide.
- **Read aloud** (#77): a **🔊 Read aloud** button on the study screen reads the card that's
  showing (question and choices, the answer once flipped or answered, the clues in
  matching), and **Auto** reads each card as it appears. Uses the browser's built-in voice,
  so it's free and needs no AI; it's hidden where a browser can't speak.
- **Progress while a study guide is being made** (#42): the upload page now shows each step of
  the wait: uploading, reading, then writing with the AI, with what's done, what's under
  way and a seconds counter, so the wait feels shorter and it's clear the app hasn't
  frozen. If the AI needs another try, or a slower backup takes over, it says so under the
  writing step. The steps are real: the server reports each stage as it starts (as a
  stream of one JSON event per line, only when the page asks for it), and answers exactly
  as before otherwise, so the daily limits, errors and the usage log are unchanged. If the
  page is closed while the AI is working, the usage log still waits for the real outcome,
  so abandoned requests count toward the daily limit like finished ones.
- **Web links** (#74): paste a link to an article or other public page, and the server
  fetches it and keeps its main text (no menus, ads or footers). Pages that need signing in
  get a clear message. With this, all of more file types (#20) is done.
- **Scanned PDFs** (#73): a PDF made of scanned pages has little or no text for the app to
  read, so it used to fail with "Could not extract enough readable text". Now such a PDF
  (under 100 characters of text) goes to the AI itself, which reads the pages, still in
  one request. PDFs with text are read as before.
- **Photos of notes** (#72): upload a JPG, PNG or WebP photo of notes, a whiteboard or a
  textbook page. The AI reads the photo itself, still in one request. Big phone photos are
  shrunk in the browser first (to 1,600 pixels), and a photo with nothing readable gets a
  clear message instead of an error. In a test, a photo of handwritten-style cell biology
  notes gave 5 good flashcards, and the Gemma backup could read it too.
- **Word and PowerPoint files** (#71): the upload page takes `.docx` and `.pptx` (slides in
  order, then speaker notes) besides PDF and TXT. Old `.doc` and `.ppt` files get a clear
  "save it as .docx/.pptx or PDF first", and files over 4 MB are stopped before upload
  with their size instead of failing on the hosting limit. Uses the small
  [fflate](https://github.com/101arrowz/fflate) library (0.8.3) to unzip them, with limits
  against zip bombs.
- **Paste text** (#70): the upload page has an *Upload a file / Paste text* switch, so notes
  from Google Docs, a website or a chat can be used without making a file. Up to 30,000
  characters (what the AI reads from a file), with a counter and a clear message when the
  text is too short or too long. The guide is titled by the text's first line. Part of
  more file types (#20).
- **Mixed quiz** (#69, live database): a study guide laid out like a school exam, made with
  one AI request: Part I multiple choice (about 40%), Part II true or false (30%) and
  Part III identification (30%, typed and checked). Studied part by part, with each
  part's score on the finish screen; the editor adds cards of any of the three kinds.
  Together with #65–#68 this completes the study types plan (#64).
- **True or false** (#68, live database): a new kind of study guide. The AI writes
  statements from the notes, about half true and half false; each false one changes one
  key detail and comes with the corrected fact, shown after answering. Scored like
  multiple choice, editable (statement, True/False, optional explanation), and works with
  assignments and results. The upload page now says what each kind of guide is. New
  `flashcards.explanation` column.
- **Matching** (#67, live database): a third way to study flashcard sets. The set is split
  into even rounds of up to 5; students pick the term for each clue from the round's
  shuffled terms (each used once), then check the round. Scored on the server like other
  attempts, shown as *Matched* to teachers, and wrong matches count on the most-missed
  page.
- **Type the answer** (#66, live database): flashcard sets have a **Flip / Type** switch.
  In Type, students type each term and the app checks it right away: capitals, accents,
  spaces and punctuation don't matter, and one small typo is forgiven on longer words
  (never on numbers or short terms). The server runs the same check for the saved score,
  so typed scores can't be self-marked. Teachers see which attempts were typed or
  self-marked, and the most-missed page shows the most common wrong typed answer. New
  `attempts.mode` column.
- **Choose how many questions** (#65): 5, 10, 15, 20 or 30 on the upload page (10 by
  default), for every kind of study guide. It's still one AI request per guide, so the
  daily limits don't change. Bigger guides give the AI a little more time, and the
  "slower backup" notice waits a little longer for them. Part of the new study types plan
  (#64).
- **User roles (live)** (#51): `profiles` table (`student` / `teacher` / `admin`), a
  sign-up trigger that creates a student profile, and the first admin
  (castanedag438@gmail.com). Users can't change their own role. `lib/roles.ts` has
  `requireRole()` for teacher and admin routes (401/403).
- **Choose student or teacher at sign-up** (#52). Signed-in users who haven't chosen
  (including the 2 existing students) see a one-time screen. Teachers land on the
  `/teacher` dashboard, and the upload page links to it. `POST /api/profile/role`
  allows each user exactly one choice, never `admin`.
- **Classes with join codes (live database)** (#53):
  - Teachers create classes on `/teacher` and each class gets a code like `K7M-2QX`.
  - A class page shows the code (copy, or get a new one; the old one stops working) and
    the roster (names and emails), and lets the teacher rename the class, remove students
    and delete it.
  - Teachers can only see and change their own classes, with up to 50 each.
  - New tables `classes` and `class_members`, with RLS and a `class_roster()` function
    (16 of 16 database checks pass).
- **Assign sets to classes** (#56, live database):
  - On a set they own, teachers pick one or more of their classes and an optional due
    date (**📌 Assign to class**).
  - The class page lists assigned sets with due dates and an Overdue badge, and lets the
    teacher change the due date or unassign.
  - Students see each class's assigned sets on **My classes**, in their own time zone, and
    can open them.
  - New `assignments` table. Students can read a set and its cards only while it's
    assigned to a class they're in.
- **Daily generation limits** (#63, live database): signed out 2, students 5, teachers 15
  and admins unlimited per day (Pacific time) by default. Admins change them on
  `/admin/usage`, and changes apply from the next request. Over the limit the upload
  page says *"You've reached today's limit of N study guides."* and when more can be made.
  Parallel requests can't slip past it, and signed-out visitors are counted by a hash of
  their IP (never stored as is).
- **AI usage dashboard** (#62, live database): every generation is logged (after the
  response is sent, so it's never slower) with the model that answered and the requests
  made to each model. `/admin/usage` shows today's requests per model against the main
  model's ~20-a-day free quota, the last 14 days (guides, failures, average wait, backups
  used) and the top users. Days follow Pacific time, when the quota resets.
- **Admin: study sets** (#61, live database): `/admin/sets` lists every set with its
  owner, cards and how many classes it's assigned to, with search. Admins can open any set
  and delete it after a confirmation that warns when classes will lose it and students'
  scores on it will be deleted. Deletions are logged in `audit_log`.
- **Admin: users and roles** (#60, live database): admins get an **Admin** link and an
  `/admin/users` page to find any user (by email or name) and make them a student, teacher
  or admin, with a confirmation. The last admin can't be demoted, and each change is
  logged with who, whom, from → to and when.
- **Most-missed questions** (#59): from the results table, each assignment opens its
  questions hardest first, with the % of students who got each wrong (by their latest
  attempt) and, for multiple choice, the wrong answer picked most often. Edited sets are
  handled by card id: deleted cards drop out and new ones show "No answers yet".
- **Student results for teachers** (#58):
  - Each class has a **📊 Student results** page: every student × assignment with the
    best score, number of attempts, and Late or Not started (never shown as 0%), plus
    each assignment's class average.
  - Selecting a student lists all of their attempts on the class's assignments.
  - **Download CSV** for a grade book (safe against spreadsheet formulas, and Excel keeps
    accents).
  - Teachers see only their own class, its current students, and attempts made from its
    assignments, never private study.
- **Saved study results** (#57, live database):
  - Finished study sessions are saved with their score for signed-in users. Flashcards
    get **✓ Got it / ✗ Missed it** buttons after flipping (self-marking; flashcard scoring
    was removed in September), and multiple choice is scored as before.
  - The server works out multiple-choice scores from the real answers, so they can't be
    faked (flashcard marks are the student's own), and a retried save never counts twice.
  - The finish screen says whether the teacher can see the result (opened from a class
    assignment) or only the student (private study), and lists recent scores.
  - My classes marks finished assignments **Done · best 8/10** instead of Overdue.
  - New `attempts` table: students read their own; teachers read their students' results
    on their own class's assignments only (17 of 17 database checks pass).
- **Card editor** (#55, live database): the owner of a set can edit questions and
  answers, delete, add (up to 50) and reorder cards, and for multiple choice edit the 4
  choices and pick the correct one. Everything saves at once in one transaction
  (`replace_set_cards()`), and edited cards keep their ids. The editor and the server use
  the same rules (`lib/card-rules.ts`), and AI generation now uses the same choice-matching
  rule.
- **Students join classes with a code** (#54, live database):
  - Students get a **My classes** page (`/classes`, linked in the header) to join with a
    code, see their classes and teachers, and leave a class.
  - Before joining, they're told their teacher will see their name, email and scores.
  - Joining twice changes nothing. Codes are checked on the server, and after 10 wrong
    codes in 15 minutes a student has to wait (new `class_join_failures` table, server-only).
  - Teachers' class pages now tell them where students enter the code.
- **Gemma 4 as a last-resort AI backup** (PR #49): when both Gemini models are busy or
  out of quota, requests fall through to `gemma-4-26b-a4b-it`, and they go back to
  Gemini automatically once its quota resets. After 15 seconds the page tells users a
  slower backup may be in use.
- **Automated tests** (`npm test`, 748 tests):
  - Vitest (#51).
  - React Testing Library and jsdom for component tests (#52).
  - `test-utils/fake-supabase.ts`, an in-memory Supabase client for route tests (#53),
    with time-window filters for the join rate limit (#54).
- Plan for teacher and admin features, with a 6-week schedule: parent issue #50 and
  sub-issues #51–#63.

### Changed
- **Short answers only:** AI-generated cards whose answer is too long are now filtered
  out, so every card stays short and easy to identify. The prompt already asked for
  answers of 1 to 4 words, but the code still let flashcard answers run to 8 words and
  multiple-choice choices to 80 characters with no word limit. Now every answer (flashcard
  and identification answers, and every multiple-choice choice, right or wrong) must be
  at most 6 words and 60 characters, or the whole card is dropped. The multiple-choice
  prompts now ask for 1-to-4-word choices too, so fewer cards are lost. Questions and
  true-or-false statements are unchanged.
- **Cleaner look, UI polish phase 1:** the Geist font (the starter template's Arial was
  still forced), soft gray borders instead of black outlines (white in dark mode), a
  FlashForge icon instead of the starter template's, and a browser title per page
  ("My Sets · FlashForge").
- **One set of buttons and one link color, UI polish phase 2:** about nine hand-written
  button styles became `.btn-primary` / `.btn-secondary` (23 buttons). Links use one blue
  that stays readable in dark mode. Selected options and hover outlines use the accent
  color, which is now a single variable, so the team's brand color is a one-line change.
  Fixed a few colors that were hard to read in dark mode.
- `npm test` only runs this project's own tests: it skips the Claude app's worktrees
  in `.claude/` and `node_modules` at any depth (before, a side session's copy added 96
  false failures).
- **Identification-style flashcards** (#35): the question is a clue or definition, and
  the answer is a 1–4 word term. In tests on three sample texts, 30 of 30 answers were
  4 words or fewer.
- **Faster generation** (#39): Gemini's thinking is set to `low`; successful calls took
  about 1.4–12 seconds.
- **Retries and fallbacks** (#40): timeouts, retries with backoff, a fallback to
  `gemini-3.5-flash-lite`, and friendly error messages instead of raw API errors.
  Unreadable files get a clear message.
- **Multiple-choice checks** (#37): the server checks there are exactly 4 options and
  exactly one correct answer, and shuffles the options so the correct answer isn't
  always in the same spot.
- Generation timeout raised to 90 seconds to make room for the Gemma backup.
- New README, plus `docs/ARCHITECTURE.md` and this changelog (#47).

### Fixed
- **Lint passes with no errors** (#89, 2026-11-12): the last 2 errors were in the upload
  page's "sign in to save" flow, two effects that set state as soon as they ran. A guide
  made while signed out is now read back from `sessionStorage` with
  `useSyncExternalStore` (`lib/pending-guide.ts`), and the automatic save after signing in
  remembers that it ran in a ref. It works as before, with two small fixes: if the
  automatic save fails, the guide is kept instead of being lost on the next reload, and
  leftover data that isn't a guide is ignored instead of crashing the page. Tests: 6 new
  in `app/upload-sign-in-save.test.tsx` (the flow had none); 861 in all.
- **Guides came out a card or two short** (2026-11-12): a 10-card guide made from a
  subnetting PDF had 8 or 9 cards. The check for garbled AI output took binary numbers
  ("11111111", "11111111.11111111.11111111.11000000") for a stutter and dropped those
  cards, along with hyphenated terms of 4 parts like "state-of-the-art". Numbers and
  4-part terms now pass; real garbage ("hahahaha", "status-code-404-not-found", HTML) is
  still dropped. The AI is also asked for more spare cards (12 for 10 flashcards, 13 for
  10 multiple choice, up from 11 and 12), so a dropped card or two no longer shortens the
  guide. Tests: 4 new in `lib/gemini.test.ts`; 855 in all.
- On phones, the links at the top of the upload page (My Classes, My Sets, History, the
  email and Sign out) ran off the screen in one line. They now wrap onto a second line.
- **Quotes under cards** (#21), from the review of PR #80:
  - A quote that isn't in the notes word for word is cut down to its longest real part.
    It used to be stitched together from pieces found anywhere in the notes, so a false
    statement could show as a "quote" ("The mitochondria is the organelle that … stores
    … DNA."). Pieces are never joined now.
  - The page or line is found by whole words, so a sentence on page 2 isn't reported as
    page 1 because a longer word there contains it.
  - The label says where the guide came from (*From the document*, *From the notes*,
    *From the web page* or *From Wikipedia*) instead of "From your document", which was
    wrong for links, topics and other people's sets.
  - Rewriting a card's question or answer drops its quote, which may no longer back it
    (`replace_set_cards()`, migration `20261029000100_clear_edited_quotes.sql`).
- **Whole long documents** (#38), from the review of PR #81: the pages kept were
  sometimes fewer than would fit (a binary search that assumed more pages always take
  more room); every count is tried now. A typed topic's guide is no longer told to cover
  the whole article, so it stays on the topic.
- On phones, a teacher's class page could be wider than the screen when a set had a
  long title, cutting off the Rename, Unassign and Remove buttons. Long titles now
  shorten with "…" instead.
- Date pickers, checkboxes and other built-in controls were hard to see in dark mode
  (e.g. a dark calendar icon on a dark background). The page now sets `color-scheme`.
- On phones, My Sets, My classes and the Teacher dashboard could be wider than the screen
  when a set title or class name was long, cutting off buttons such as + New set, Create
  class, Join, Leave and 🗑. Long names now shorten with "…" instead.
- **The Exit button did nothing on a freshly generated study guide.** It now returns
  to the upload page and asks first if the guide hasn't been saved.
- Network failures while generating now show an error instead of leaving the button
  stuck on "Generating…".
- The browser tab title said "Create Next App" (#47).

### Removed
- `components/FileUpload.tsx`, which was unused (#47).

### Findings
- The free Gemini tier allows only about **20 requests a day** on the main model, for
  everyone combined (details in #45).
- Gemma 4 isn't a drop-in replacement: it rejects Gemini's structured output and
  thinking settings, its fast mode produces garbage, and it answered only 1 of 4 test
  requests.

## 2026-10-04
- Signed-in owners can rename a saved study guide (PR #34, #19).

## 2026-09-13
- The flashcard *Finish* button shows a completion screen instead of doing nothing
  (PR #4).

## 2026-09-05
- Saving is explicit and requires sign-in (#15, #18); owners can delete saved sets (#17).

## 2026-09-03
- Flashcard saving moved to the server with the service-role key, and overly
  permissive anon RLS policies were tightened.

## 2026-09-02
- Google sign-in (#13), the My Sets dashboard (#16), and an Exit button during study
  (#12). Flashcard scoring was removed.

## 2026-08-30
- Study type selector: flashcards or multiple choice (#8, #9), immediate feedback and a
  score summary for multiple choice (#10, #11), capped at 10 questions.

## 2026-08-29
- Project created with Next.js, Supabase, and Vercel (#28). Upload UI for PDF/TXT
  (#29), text extraction (#5), AI generation (#6), the Supabase schema, and the set page.
