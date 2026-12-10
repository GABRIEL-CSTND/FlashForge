# FlashForge

Upload your notes and get an AI-generated study guide in seconds.

FlashForge turns a PDF (scanned ones too), Word, PowerPoint or TXT file, a photo of your notes, notes pasted as text, a link to a web page, or just a **topic** (looked up on Wikipedia) into a study guide of 5 to 50 questions (10 by
default): **identification-style flashcards** (a clue on the front, a 1–4 word term on
the back), **multiple-choice questions**, **true-or-false statements** with the
correction shown after each false one, or a **mixed quiz** set out like a school exam
(Part I multiple choice, Part II true or false, Part III identification). Quizzes give
instant feedback and a score at the end. Flashcards can be studied by flipping them (and marking *Got it* or *Missed it*),
by **typing the answer**, which the app checks and forgives one small typo, or by
**matching** clues to terms in rounds of up to 5. Every guide can be **easy, medium or hard**. Any card can be **read aloud**, one at a time
or automatically, with the browser's built-in voice. Sign in
with Google to save study guides, then rename, revisit, or delete them from **My Sets**.
Signed in, every guide you make is also kept in **History**, saved or not, so you can study one again
or save it later.
Use **Previous** during a quiz or while flipping or typing flashcards to review earlier cards and their recorded answers.
Signed in, every finished study session is saved with its score. Teachers can create classes, assign sets, and see each student's scores and
the most-missed questions; students join with a code. Admins manage users' roles and can remove any study set.
With **Play live**, a group plays a deck at the same time, as in a quiz show: everyone gets the same question at once,
faster right answers score more, and a scoreboard updates as people answer. Friends join with a 4-character code, no
account needed, and the host can make the deck right in the lobby, so nobody has seen it.

Live site: https://flash-forge-one.vercel.app

## Tech stack

| Part | Uses |
|---|---|
| Web app | [Next.js 16](https://nextjs.org) (App Router), React 19, Tailwind CSS 4, TypeScript |
| AI | Google Gemini API: `gemini-3.5-flash`, then `gemini-3.5-flash-lite`, then `gemma-4-26b-a4b-it` as backups. All three read photos directly |
| Database and sign-in | [Supabase](https://supabase.com) (Postgres with Row Level Security, Google OAuth) |
| Live games | Supabase Realtime broadcast channels (no database tables) |
| Text extraction | [unpdf](https://github.com/unjs/unpdf) for PDFs; [fflate](https://github.com/101arrowz/fflate) to unzip Word and PowerPoint files |
| Hosting | Vercel (`main` deploys to production; other branches get preview deployments) |
| Tests | [Vitest](https://vitest.dev) and React Testing Library (`npm test`), plus SQL security checks in `supabase/tests/` |

> **Next.js 16 note:** this version has breaking changes compared to older Next.js
> tutorials. Check `node_modules/next/dist/docs/` before using an API you're unsure of
> (see `AGENTS.md`).

## Getting started

### 1. Requirements

- Node.js **22.12 or newer** (production runs on Node 24; the tests need 22.12 or newer since vitest 5)
- Access to the team's Supabase project and a Gemini API key

### 2. Install

```bash
npm install
```

### 3. Environment variables

Create `.env.local` in the project root. It's gitignored; never commit it.

| Variable | Where to find it | Used by |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API → Project URL | Browser and server |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API → `anon` key | Browser (safe to expose; RLS and table grants protect the data) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role` key | **Server only.** It bypasses RLS, so never use it in client code |
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) | Server only (`lib/gemini.ts`) |
| `RESEND_API_KEY` | Optional. API key for the team's Resend project | Server only. Shared by student, teacher and admin email notifications |
| `CLASS_NOTIFICATIONS_FROM` | Optional. Sender address on a verified Resend domain | Server only. Shared From address for notification emails |
| `CLASS_NOTIFICATIONS_SITE_URL` | Optional. Public HTTPS URL for FlashForge | Server only. Base URL for notification links |
| `ADMIN_NOTIFICATIONS_SECRET` | Optional. Random secret shared with Supabase Vault | Server only. Authenticates the [activity email job](docs/RELEASE_CHECKLIST.md#admin-activity-notifications-182) |
| `IP_HASH_SECRET` | Optional: any long random string | Server only. Key for hashing signed-out visitors' IPs for the daily limits (#63); defaults to the service-role key |
| `SENTRY_DSN` | Optional. DSN for a FlashForge Sentry project | Server only. Enables server error reports (#136) |
| `NEXT_PUBLIC_ERROR_REPORTING_ENABLED` | Optional. Set to `true` at build time alongside `SENTRY_DSN` | Enables browser error reports through FlashForge (#136) |

> **Use a separate Gemini key for local development if you can.** The free tier allows
> only about **20 requests per day** on the main model, and testing with the production
> key uses up the live site's quota (see #45). Admins can watch it, and set each role's
> daily limit, on **/admin/usage**.

### 4. Run it

```bash
npm run dev
```

Open http://localhost:3000.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Production build (also type-checks) |
| `npm start` | Run the production build |
| `npx next typegen && npx tsc --noEmit` | Generate route types and check TypeScript |
| `npm run lint` | ESLint (no errors) |
| `npm test` | Unit, API-route and component tests (Vitest + React Testing Library) |

### Pull request checks

[GitHub Actions](.github/workflows/ci.yml) runs **FlashForge checks** on pull requests
into `dev` and `main`. It checks the PR's merge result on Node.js 24 using
`npm ci`, `npx next typegen`, `npx tsc --noEmit`, `npm run lint`, and `npm test`.
The job uses placeholder values for Supabase and Gemini.

After the first successful run, a repository admin can create a branch ruleset in
**Settings → Rules → Rulesets** that targets `dev` and `main`. Require the
**FlashForge checks** job from GitHub Actions and enable **Require branches to be up to
date before merging** to check each PR against the latest base. [GitHub ruleset setup](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)

## Project structure

```
app/
  page.tsx              The desk where a deck is made: notes sheet, Make me card, the new cards spread out, then studying
  layout.tsx            Root layout: fonts, the desk around every page, profile provider,
                        title template ("%s · FlashForge")
  globals.css           Tailwind, the desk's colors and textures, brass buttons, the default border color
  icon.svg              FlashForge icon (favicon.ico and apple-icon.png are the same design)
  */layout.tsx          Section layouts that only set the browser title ("My Sets · FlashForge")
  error.tsx             A page that breaks: Something went wrong on the sheet, with Try again and Back to desk
  not-found.tsx         The 404 for an address that isn't a page, with links to make a deck or open My Sets
  my-sets/page.tsx      My Sets: the saved sets as decks on the desk, each with its best score; delete one
  history/page.tsx      History: every guide made while signed in, as decks; save one to My Sets or remove it
  history/[id]/page.tsx One guide from History: study it again, or save it to My Sets
  guide/page.tsx        User Guide (#25): how to make, study and save decks, and the teacher tools (static)
  privacy/page.tsx      Privacy (#88): what's kept, who can see it, and deleting your account
  sets/[id]/page.tsx    A saved set: study and save the score, or play it live; the owner can edit cards, rename, delete
  play/page.tsx         Play live (#26): pick a nickname, then open a room or join one with its code
  play/[code]/page.tsx  A live game's room: the host's screen in the tab that opened it, a player's everywhere else
  teacher/page.tsx      Your classes (teachers): each class a kraft folder with its join code; make a new one
  teacher/classes/[id]/ One class on the desk: join-code plate, assigned decks, roster on paper, rename, delete
  teacher/classes/[id]/results/  The grade book: best scores, attempts, late / not started, averages, CSV
  teacher/classes/[id]/assignments/[assignmentId]/  One assignment's cards on the desk, hardest first
  classes/page.tsx      My Classes (students): a tray of assigned decks per class (due, overdue, done), join with a code, leave
  admin/page.tsx        Admin home (admins only)
  admin/users/          Users and roles: search users, change roles
  admin/sets/           Study sets: open or delete any set
  admin/usage/          AI usage: guides per day, models used, today's quota, top users
  api/generate/         POST: extract text from the file, generate items with AI (sending the first cards as they're written), keep the guide in History
  api/generate/run/     Register or explicitly cancel a generation run (#188)
  api/save-set/         POST: save a generated guide or one from History (signed-in users only)
  api/sets/[id]/cards/  PUT: save the owner's edited cards, all at once
  api/attempts/         POST: save a finished study session (scored on the server); GET: my recent scores
  api/profile/role/     POST: one-time student/teacher choice at sign-up
  api/profile/data/     DELETE: delete the caller's account, and with it all their data (#88)
  api/admin/users/      Admin API: list users (GET), change a role (PATCH [id])
  api/admin/sets/       Admin API: list sets (GET), delete one (DELETE [id])
  api/admin/usage/      Admin API: generation usage for the last 14 days, and the daily limits
  api/admin/limits/     Admin API: change the daily generation limits (PUT)
  api/admin/notifications/  Admin activity inbox (#182): list latest 100 alerts with each person's name (GET), mark alerts read (POST)
  api/teacher/classes/  Teacher class API (list/create, rename/delete, new code, remove student,
                        change due date / unassign, student results, one student's attempts,
                        an assignment's hardest questions)
  api/teacher/sets/[id]/assignments/  Assign a set to the teacher's classes
  api/teacher/notifications/  Teacher activity inbox (#183): list latest 100 class alerts (GET), mark alerts read (POST)
  api/student/classes/  Student class API (list with assignments and my progress, join with a code, leave)
  api/internal/admin-activity-email/  POST: signed cron worker that sends queued admin sign-up and teacher activity emails via Resend (#182, #183)
components/
  StudyViewer.tsx       Study screen: flashcards and quizzes, each on its own desk; reports each finish
  study/FlashcardDesk.tsx  Flashcards on the desk: deck, card, Got it / Missed it piles, Flip / Type / Match, read aloud
  study/PileModal.tsx   Modal dialog listing the cards sorted into the Got it or Missed it pile (#149)
  study/MatchBoard.tsx  One Match round: clue and term slips paired in colours, checked on Submit Answers (green when right, red pencil when wrong)
  study/QuizDesk.tsx    Quizzes on the desk: question card, Right / Wrong piles, a card for each part, score by part
  study/AnswerSlips.tsx A quiz question's answers as paper slips (A–D, or True and False)
  study/TypedForm.tsx   The line to type an answer on (Type mode, and Part III of a mixed quiz)
  study/StudyTools.tsx  The brass Flip / Type / Match buttons and the Read aloud switch (quizzes: Read aloud only)
  study/logic.ts        Card and result types, scoring and reporting, what Read aloud says (both desks)
  study/sizes.ts        Text sizes that keep a clue, a question or a term on its card
  study/SourceNote.tsx  Where a card came from: its quote and page
  study/parts.tsx       Exit, the line above the desk, and the verdicts for typed and picked answers
  study/StudyHelp.tsx   The ? beside the progress line: how to study this deck or quiz, and the keyboard shortcuts
  CardEditor.tsx        Edit mode for a set: change, add, delete and reorder cards, or enter new cards back-to-back in the Enter cards tab without leaving (#105)
  SourceFileViewer.tsx  "View source file": the file a guide was made from, shown in the page or downloaded (#111)
  AssignPanel.tsx       "Assign to class" dialog on a set the teacher owns
  ModalDialog.tsx       Native modal with keyboard focus containment and restoration (#186)
  ClassFiles.tsx        "Class files": the teacher posts and removes them, a class's students download them (#112)
  StudentResultsPanel.tsx  One student's attempts, opened from the results table
  ProfileProvider.tsx   Shares the signed-in user's profile (role) with every page
  RoleChooser.tsx       "Student or teacher?" screen for users who haven't chosen
  RoleGate.tsx          Shows a page only to the allowed roles (sign-in/denied messages otherwise)
  TeacherOnly.tsx       RoleGate for teacher pages (teachers and admins)
  AdminOnly.tsx         RoleGate for admin pages
  desk/Desk.tsx         The desk around every page: card box and library card on top, the page on a sheet of paper
  desk/PageTurn.tsx     The sheet; turns the page on every navigation (React ViewTransition) and eases it in on Back
  desk/view-transition.ts  React's ViewTransition, looked up, since the tests' React doesn't have it
  desk/DeskTurn.tsx     Turns one view of a page into another the same way (the home page's notes sheet, deck being made, new cards)
  desk/CardBox.tsx      Card box (top left): FlashForge for a new guide, notification bell for students (#110), teachers (#183) and admins (#182), Play live, full screen (#126), and a tab for each section the role can open
  desk/NotificationBell.tsx  Students' bell for new teacher posts, with its list (#110); reloads when a page opens or the window gets focus
  desk/ActivityNotificationBell.tsx  Teachers' (#183) and admins' (#182) activity bell on the card box, with server-saved read state
  desk/LibraryCard.tsx  Library card (top right): name, role and Sign out, or Sign in with Google
  desk/PaperCard.tsx    A card with two faces that turns over
  desk/FullscreenToggle.tsx  Full-screen button on the front of the card box, where the browser allows it (#126)
  desk/Pencil.tsx       The pencil on the desk that opens the card editor
  desk/LibraryDesk.tsx  The library pages' frame on the desk: name, line, tip note, and a paper note for empty states
  desk/LibraryDeck.tsx  A deck lying in the library: the link that picks it up, with its paper tag
  desk/PaperTag.tsx     A small paper tag: best score, saved or not, due date
  desk/DeckMorph.tsx    Morphs a deck picked up in the library into the page it opens (React ViewTransition)
  desk/OpeningDeck.tsx  The deck a set or guide page shows while it loads, so the morph has somewhere to land
  desk/KraftFolder.tsx  A class on the teacher's desk: a kraft folder with its name and join code
  desk/SlipMenu.tsx     A word that fans out paper slips to choose from ("Make me [10] [medium] [flashcards]")
  make/NotesSheet.tsx   One sheet for a file, notes, a link or a topic; says what it found
  make/MakeCard.tsx     The "Make me 10 medium flashcards" card and Make my deck
  make/useGenerationLeave.tsx  Intentional leave confirmation and cancellation recovery (#188)
  make/GenerationOutcome.tsx   Cancellation feedback on the destination page (#188)
  make/MakingDeck.tsx   While the AI works: a pencil writes a card, the deck is shuffled, over and over
  make/DeckSpread.tsx   A new deck spread out on the desk, card by card as they're written; Start studying gathers it
  desk/useDeskLayout.ts Where the deck, the card and the piles lie (laptop and phone), for the card motion
  live/HostRoom.tsx     The host's screen of a live game: the lobby with the deck and settings, End game, Play again
  live/PlayerRoom.tsx   A player's screen: the nickname, then the game; no game, full room, host gone, room closed
  live/useHostGame.ts   Runs the game in the host's tab: players' messages, the clock, sending the room (throttled)
  live/usePlayerGame.ts A player's side: hears the room, sends join, answers and "still here", resends what got lost
  live/LiveScreen.tsx   One screen of a game for everyone: the lobby, a question and its answer, the podium
  live/QuestionStage.tsx  A question with its countdown, slips or the guess line, and the answer once time is up
  live/DeckPicker.tsx   The host's deck: make a new one (notes sheet and Make card, cards never shown), My Sets, History
  live/parts.tsx        The countdown, room code, player slips, scoreboard, guess line and podium
lib/
  gemini.ts             AI model chain, prompts, retries, output validation, streaming the first cards
  roles.ts              getAuthedUser / requireRole / chooseOwnRole (server-only)
  role-types.ts         Role types and helpers shared by server and client
  user-data.ts          Deleting an account: one Supabase Auth delete; the database removes the rest (server-only)
  admin.ts              Admin tools: users and roles, sets, AI usage (server-only)
  generation-request.ts Browser run registration, upload and explicit cancellation (#188)
  generation-runs.ts    Server run lifecycle and provider-attempt reservations (#188)
  generation-logs.ts    Usage log and daily limit check for /api/generate (server-only)
  generation-limits.ts  Shared rules and messages for per-person and overall daily limits
  card-rules.ts         Card rules shared by the editor and the server (validateCards)
  study-types.ts        Study types, their labels, ways to study flashcards, question count rules (shared)
  sources.ts            Where notes come from (file or pasted text), accepted file types and limits (shared)
  source-quotes.ts      Checks each card's quote against the notes, finds its page or line, samples long documents
  office-text.ts        Text from Word (.docx) and PowerPoint (.pptx) files, with zip-bomb limits (server-only)
  shrink-image.ts       Shrinks photos to 1,600 pixels before upload (browser-only)
  pending-guide.ts      Keeps an unsaved guide across the Google sign-in redirect (browser-only)
  speech.ts             Reading cards aloud with the browser's built-in speech, and the Read aloud setting (browser-only)
  web-page.ts           Fetches a linked web page safely (no private addresses) and keeps its main text (server-only)
  topic.ts              Looks a typed topic up on Wikipedia and returns the best article's text (server-only)
  answer-check.ts       Checking typed answers (capitals, accents, one typo), shared by the study screen and server
  live-game.ts          Live games (#26): the rules, run by the host's browser: rooms, players, scoring, standings
  live-room.ts          A live game's messages over Supabase Realtime (room channel, host's inbox), plus an in-memory room for tests
  live-session.ts       What a tab keeps of a live game (sessionStorage), so a reload doesn't end it (browser-only)
  guide-request.ts      Making a guide with /api/generate from the browser: checks, the request, the progress stream
  sets.ts               Study sets scoped to their owner; saving edited cards (server-only)
  history.ts            History: adding each generated guide with its file (#111), marking one saved (server-only)
  library.ts            The library's tags: each deck's best score, short dates ("Today", "Oct 29")
  ids.ts                isUuid() and newId(), shared by server and client
  classes.ts            Class logic, always scoped to the acting teacher (server-only)
  classes-shared.ts     Class name, join-code and student-name rules, and the class content categories (#115), shared by server and client
  student-classes.ts    Joining/leaving classes and the wrong-code rate limit (server-only)
  assignments.ts        Assigning sets to classes, scoped to the teacher/student (server-only)
  student-notifications.ts  Students' notification bell (#110): the list, what's been read (localStorage), what reloads it (browser-only)
  activity-inbox-route.ts  Shared GET/POST handler for the admin and teacher notification inbox routes (server-only)
  admin-activity-email.ts  Queues route-level admin activity after the response and sends queued admin sign-up and teacher activity emails via Resend (server-only)
  class-post-email.ts   Emails verified enrolled students via Resend when a teacher posts an item or file to a class (server-only)
  notification-email-config.ts  Validates the shared Resend API key, sender address and HTTPS site URL (server-only)
  due-dates.ts          Due-date checks, local-time display, Overdue, sorting (shared)
  attempts.ts           Saving study results, scored from the real cards; recent scores, progress (server-only)
  class-results.ts      A teacher's view of student results, scoped like the attempts RLS (server-only)
  results-shared.ts     Done / late / not started, best score, class average, CSV (shared)
  api-client.ts         apiFetch(): calls our API routes with the user's token
  route-helpers.ts      Shared error/404 responses for API routes
  supabase.ts           Browser Supabase client (anon key)
  supabase-admin.ts     Server-only Supabase client (service-role key)
  auth.ts               useUser hook, Google sign-in (always asks which account) and sign-out
test-utils/
  fake-supabase.ts      In-memory Supabase client for route tests
public/
  textures/             Leather and paper tiles for the desk
scripts/
  make-textures.cjs     Makes public/textures, the same bytes on every run:
                        node scripts/make-textures.cjs public/textures
supabase/
  migrations/           Database schema and RLS policies (see supabase/README.md)
  tests/                SQL checks that simulate users; always rolled back
  seed-admins.sql       Makes the first admins
docs/
  ARCHITECTURE.md       How the app works
  CHANGELOG.md          What changed and when
```

## Database

All schema changes go in `supabase/migrations/` and are applied with the Supabase CLI.
There is only one Supabase project, the one the live site uses, so applying a migration
changes production right away. See **[supabase/README.md](supabase/README.md)** for the
commands and the log of applied migrations.

## How we work

1. Plan work as issues on the [project board](https://github.com/users/GABRIEL-CSTND/projects/2).
2. Branch from **`dev`**, the default branch: `feature/<issue#>-short-name` or `fix/short-name`.
3. Open a pull request into `dev` for finished work.
   `Closes #N` lines in the commits close those issues once they reach `dev`, and
   GitHub's Insights count the commits on `dev`.
4. Open a pull request from `dev` to `main` to release (pick `main` as the base; new
   pull requests start out aimed at `dev`). Complete the [release checklist](docs/RELEASE_CHECKLIST.md)
   before merging. Merging into `main` deploys to the live site:
   Vercel's production branch is `main`, and every other branch gets a preview.

**The desk redesign** (the new look) is built in phases on **`UI_changes`**: branch from
`UI_changes` and merge back into it, not into `dev`, until the redesign is ready for `dev`.

The repository ruleset requires pull requests and one approving review. Repository
admins can bypass it with the **"Merge without waiting for requirements"** checkbox.

### Dependency security

Dependabot alerts flag vulnerable dependencies, and security updates open pull
requests into `dev`. Run `npm audit --omit=dev` to check production dependencies
locally. [FlashForge Dependabot alerts](https://github.com/GABRIEL-CSTND/FlashForge/security/dependabot)

## More documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): request flow, AI pipeline, auth and roles, data model, security
- [docs/CHANGELOG.md](docs/CHANGELOG.md): history of changes
- [supabase/README.md](supabase/README.md): database migrations and checks

Generator lifecycle and model quotas are covered in [Architecture](docs/ARCHITECTURE.md#the-ai-pipeline-libgeminits). The two #188 migrations were applied on 2026-12-09 following the [release checklist](docs/RELEASE_CHECKLIST.md#generator-cancellation-188).
