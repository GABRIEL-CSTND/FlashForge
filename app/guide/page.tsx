import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'User Guide',
  description:
    'How to use FlashForge: making decks from files, notes, web links and topics, study modes on the desk, saving sets, teacher tools, and live games with friends.',
};

// A static page with no state or handlers, so it's a server component (no 'use client').
export default function GuidePage() {
  return (
    <main className="min-h-screen w-full max-w-4xl mx-auto p-4 sm:p-8 space-y-10 text-ink">
      {/* Top Header */}
      <header className="space-y-3 border-b border-ink/10 pb-5">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm font-semibold text-brass-ink hover:underline"
          >
            ← Back to Desk
          </Link>
          <span className="text-xs uppercase tracking-widest text-muted font-semibold">Documentation</span>
        </div>
        <div className="space-y-1">
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-ink">
            How to Use FlashForge
          </h1>
          <p className="text-muted text-sm sm:text-base max-w-2xl">
            A comprehensive guide to generating AI-crafted study decks on the desk, mastering practice modes, managing your library, and running classes.
          </p>
        </div>

        {/* Quick jump bar */}
        <nav
          aria-label="Table of contents"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-xs font-medium text-muted"
        >
          <a href="#quick-start" className="text-brass-ink hover:underline">
            Quick Start
          </a>
          <span>·</span>
          <a href="#inputs" className="text-brass-ink hover:underline">
            Supported Materials
          </a>
          <span>·</span>
          <a href="#formats" className="text-brass-ink hover:underline">
            Study Formats
          </a>
          <span>·</span>
          <a href="#study-modes" className="text-brass-ink hover:underline">
            Practice Modes
          </a>
          <span>·</span>
          <a href="#library" className="text-brass-ink hover:underline">
            The Library & History
          </a>
          <span>·</span>
          <a href="#teachers" className="text-brass-ink hover:underline">
            Teachers & Classes
          </a>
          <span>·</span>
          <a href="#play-live" className="text-brass-ink hover:underline">
            Play Live
          </a>
          <span>·</span>
          <a href="#faq" className="text-brass-ink hover:underline">
            FAQ
          </a>
        </nav>
      </header>

      {/* Section 1: Quick Start */}
      <section id="quick-start" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          1. Quick Start in 4 Steps
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="paper rounded-lg p-4 space-y-1.5 border border-ink/10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-brass-ink">Step 1</span>
            <h3 className="font-medium text-sm text-ink">Put notes on the sheet</h3>
            <p className="text-xs text-muted leading-relaxed">
              Drop any document (PDF, Word, PowerPoint, TXT, or photo), paste study text, link a web page, or type any topic. FlashForge automatically detects what you provided.
            </p>
          </div>
          <div className="paper rounded-lg p-4 space-y-1.5 border border-ink/10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-brass-ink">Step 2</span>
            <h3 className="font-medium text-sm text-ink">Customize with the Make Card</h3>
            <p className="text-xs text-muted leading-relaxed">
              Click the words in &ldquo;Make me 10 medium flashcards&rdquo; to fan out paper slips. Pick a preset or enter a custom card count from 5 to 50, then choose the difficulty and study format.
            </p>
          </div>
          <div className="paper rounded-lg p-4 space-y-1.5 border border-ink/10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-brass-ink">Step 3</span>
            <h3 className="font-medium text-sm text-ink">Watch your deck being made</h3>
            <p className="text-xs text-muted leading-relaxed">
              Click &ldquo;Make my deck&rdquo; to watch a pencil write each card onto a fresh deck while the AI crafts questions from your source, with live progress shown on a paper tag.
            </p>
          </div>
          <div className="paper rounded-lg p-4 space-y-1.5 border border-ink/10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-brass-ink">Step 4</span>
            <h3 className="font-medium text-sm text-ink">Review the spread and study</h3>
            <p className="text-xs text-muted leading-relaxed">
              Your new cards land in a spread on the desk. Inspect them, click &ldquo;Start studying&rdquo; to practice with interactive modes, and sign in to save the deck to your library.
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Supported Study Materials */}
      <section id="inputs" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          2. Supported Study Materials
        </h2>
        <p className="text-sm text-muted">
          FlashForge securely parses your documents and sends the extracted text to Google Gemini to formulate concise, high-yield study items:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">📄 PDF Documents (.pdf)</h3>
            <p className="text-xs text-muted leading-relaxed">
              Upload textbook chapters, articles, and handouts. Long documents (even 40+ pages) are automatically sampled across the entire document so questions cover every chapter, not just the first few pages.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">📝 Word & PowerPoint (.docx, .pptx)</h3>
            <p className="text-xs text-muted leading-relaxed">
              Upload lecture slide presentations and Word files. Text runs and speaker notes are extracted cleanly without uploading bloated media binaries.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">📋 Pasted Notes</h3>
            <p className="text-xs text-muted leading-relaxed">
              Paste raw study notes or summaries directly onto the sheet (supports up to 30,000 characters). You can also override automatic guesses with &ldquo;Use it as notes&rdquo;.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🌐 Web Page Links (HTTP / HTTPS)</h3>
            <p className="text-xs text-muted leading-relaxed">
              Paste an article link. FlashForge keeps the page&apos;s main text and leaves out menus, headers, footers and sidebars, so the questions come from the article itself.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🔍 Topics (Wikipedia)</h3>
            <p className="text-xs text-muted leading-relaxed">
              Don&apos;t have any notes? Just type any topic like &ldquo;Photosynthesis&rdquo; or &ldquo;Treaty of Versailles&rdquo;. FlashForge automatically looks up the best Wikipedia article and credits it.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">📷 Photos of Paper Notes</h3>
            <p className="text-xs text-muted leading-relaxed">
              Snap or upload photos of handwritten notes, textbook diagrams, or classroom whiteboards. Images are compressed in the browser and read directly using multimodal AI.
            </p>
          </div>
        </div>
      </section>

      {/* Section 3: Study Formats */}
      <section id="formats" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          3. Study Guide Formats
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🃏 Identification Flashcards</h3>
            <p className="text-xs text-muted leading-relaxed">
              A clear clue on the front and a concise 1–4 word term on the back, so you practise recalling the term rather than rereading long sentences.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🔘 Multiple Choice</h3>
            <p className="text-xs text-muted leading-relaxed">
              Four paper slips (A–D) under each question. Selecting a choice reveals immediate feedback, strikes through wrong picks, lifts the right answer with a brass edge, and shows source excerpts.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">⚖️ True or False</h3>
            <p className="text-xs text-muted leading-relaxed">
              Concise statements to evaluate as True or False. If a statement is false, FlashForge provides a clear correction explaining why it is inaccurate.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">📑 Mixed Quiz</h3>
            <p className="text-xs text-muted leading-relaxed">
              Organized like a comprehensive classroom exam in parts: Part I (Multiple Choice), Part II (True or False), and Part III (Typed Identification).
            </p>
          </div>
        </div>
      </section>

      {/* Section 4: Practice Modes on the Desk */}
      <section id="study-modes" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          4. Practice Modes on the Desk
        </h2>
        <p className="text-sm text-muted">
          All study sessions run directly on the green leather desk with tactile paper cards, Got it / Missed it piles, and brass study tools:
        </p>
        <p className="text-sm text-muted">
          Use <strong>Previous</strong> below the card to review earlier flashcards in Flip or Type mode or earlier quiz questions. Continue forward to resume where you left off. The desk keeps your answers and marks.
        </p>
        <div className="space-y-3 text-sm">
          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🔄 Flip Cards</h3>
            <p className="text-xs text-muted leading-relaxed">
              Click the card or press Space/Enter to flip between the clue and the answer. Sort cards onto the <strong>Got it</strong> (→ arrow) or <strong>Missed it</strong> (← arrow) piles. The top card on each pile shows its term, and clicking <strong>View</strong> on a pile&apos;s label opens a list of every card in that pile with its clue and answer (unless your teacher turned off going back for an assessment).
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">⌨️ Type the Answer</h3>
            <p className="text-xs text-muted leading-relaxed">
              Practice exact recall by typing your answer directly onto the card line. Capitals, accents and punctuation don&apos;t matter, and one small typo (a wrong, missing, extra or swapped letter) still counts for answers of five letters or more without numbers.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🧩 Matching Mode</h3>
            <p className="text-xs text-muted leading-relaxed">
              Interactive rounds of paper slips laid out across the desk. Pair each clue with a term (each pair gets its own colour and number) and change any pair you like, then press <strong>Submit Answers</strong> to check the round: right pairs turn green, and wrong ones show the right term.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🔊 Read Aloud</h3>
            <p className="text-xs text-muted leading-relaxed">
              Turn on the brass Read Aloud button to have each card read aloud as it comes up, and the answer when you turn it over, using your browser&apos;s speech. Click it again to stop.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">✏️ Pencil (Edit Cards)</h3>
            <p className="text-xs text-muted leading-relaxed">
              Click the pencil icon on the desk to open the Card Editor. You can modify questions and answers, add new cards, remove cards, or reorder them under <strong>All cards</strong>, or switch to the <strong>Enter cards</strong> tab to type and save new cards back-to-back without leaving the form.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">🎯 Missed-it Practice</h3>
            <p className="text-xs text-muted leading-relaxed">
              When a deck finishes, click the Missed it (or Wrong) pile to drill only the cards you missed for extra practice without affecting your official score.
            </p>
          </div>

          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">📖 Source Quotes</h3>
            <p className="text-xs text-muted leading-relaxed">
              When a card comes from a sentence in your notes, document or web page, that sentence is shown with the card, with its page or line when known. A quote is only shown if it&apos;s really in your text, and cards made from photos or scanned pages don&apos;t have one.
            </p>
          </div>
        </div>
      </section>

      {/* Section 5: The Library */}
      <section id="library" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          5. The Library: Card Box, My Sets & History
        </h2>
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted leading-relaxed">
            The top header of the desk houses your <strong>Card Box</strong> on the left and your <strong>Library Card</strong> on the right:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-xs text-muted">
            <li>
              <strong className="text-ink">Card Box Tabs:</strong> Sticking up from the wooden box are divider tabs for quick navigation: <em>My Sets</em>, <em>History</em>, <em>My Classes</em> (or <em>Classes</em> for teachers), <em>Admin</em> for admins, and <em>Guide</em>, which everyone sees, signed in or not.
            </li>
            <li>
              <strong className="text-ink">Front of the Box:</strong> <em>FlashForge</em> starts a new deck, and <em>Play live</em> opens a live game with friends (see section 7). Use the four-corner button beside <em>Play live</em> to enter or exit full screen when your browser supports it.
            </li>
            <li>
              <strong className="text-ink">My Sets:</strong> Each saved set is displayed as a real deck on the green leather desk, tagged with your best score (e.g. <em>Best 9 of 10</em>) or <em>Not studied yet</em>. Picking up a deck morphs smoothly into your study session.
            </li>
            <li>
              <strong className="text-ink">History:</strong> Every study guide you generate while signed in is automatically archived in History, tagged by date and marked as <em>saved</em> or <em>not saved</em>. You can study any past guide or save it to My Sets anytime. If you made it from a file, <strong>View source file</strong> opens the file (for a PDF over about 4 MB, the text read from it). FlashForge keeps up to 25 MB of your files; when a new one doesn&apos;t fit, your oldest unsaved guides give theirs up.
            </li>
            <li>
              <strong className="text-ink">Library Card:</strong> Shows your account name, role, and Sign out button. Sign in with Google to sync all your decks, progress, and class memberships across devices.
            </li>
          </ul>
        </div>
      </section>

      {/* Section 6: Teachers & Classes */}
      <section id="teachers" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          6. Teachers & Classes
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="paper rounded-lg p-4 space-y-2 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">For Teachers</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted leading-relaxed">
              <li>Manage your classes using kraft folders with brass join-code plates.</li>
              <li>Share each class&apos;s join code (e.g. &ldquo;K7M-2QX&rdquo;) with students.</li>
              <li>Share decks with your classes as an <strong>Assignment</strong> or a <strong>Quiz</strong> (scored, with an optional due date), or as a <strong>Learning material</strong> to practice with (no due date, not scored).</li>
              <li>Turn off <strong>Allow going back</strong> when posting a forward-only assignment or quiz. You can change this setting later from the class page.</li>
              <li>Tick <strong>Share source material with students</strong> when you post a set, or under it on the class page, to let them open the file it was made from and see where its cards came from while they study it. It&apos;s off unless you turn it on.</li>
              <li>Open the <strong>Grade Book</strong> to see student attempts, class averages, and export CSV reports.</li>
              <li>Review <strong>Most-missed questions</strong> to pinpoint difficult concepts before tests.</li>
              <li>Post files for your students under <strong>Class files</strong> on the class page: PDF, Word, PowerPoint, TXT or photos, up to 4 MB each and 50 MB for all your classes.</li>
            </ul>
          </div>

          <div className="paper rounded-lg p-4 space-y-2 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">For Students</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted leading-relaxed">
              <li>Visit the <strong>My Classes</strong> tab and enter your teacher&apos;s join code on the paper card.</li>
              <li>Each class&apos;s tray lists its assignments, quizzes and learning materials; assignments and quizzes are tagged with due dates (<em>Due Fri</em>, <em>Overdue</em>, or <em>Done</em>).</li>
              <li>If your teacher shares a set&apos;s source material, <strong>View source file</strong> opens the file it was made from while you study it.</li>
              <li>Take assigned quizzes and study sets; scores sync directly to your teacher&apos;s grade book.</li>
              <li>On a <strong>Forward-only</strong> assessment, you advance through each card in order.</li>
              <li>Open <strong>Class files</strong> under a class to download the files your teacher posted.</li>
              <li>The <strong>bell</strong> on the front of the card box counts new assignments, quizzes, learning materials and files from your teachers. It checks when you open a page or come back to FlashForge, and picking a post opens it. What you&apos;ve read is remembered on that device only.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Section 7: Play live (#26) */}
      <section id="play-live" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          7. Play Live with Friends
        </h2>
        <p className="text-xs text-muted leading-relaxed">
          Quiz a group at the same time: everyone gets the same question at once, and right answers score more the faster they come. Click{' '}
          <strong className="text-ink">Play live</strong> on the front of the card box. Nobody needs an account to play.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="paper rounded-lg p-4 space-y-2 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">Hosting a game</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted leading-relaxed">
              <li>Click <strong>Open a room</strong> and share its 4-character code (like &ldquo;K7MQ&rdquo;) or its link.</li>
              <li>
                While friends join, pick the deck. Make a new one right there, from notes, a file, a link or a topic: nobody sees its cards until they come up,
                you included, so you can play too. Or, signed in, pick one from My Sets or History, and players are told you may know the answers.
              </li>
              <li>On a set&apos;s page, <strong>Play live with friends</strong> opens a room with that deck.</li>
              <li>
                Pick 10, 20 or 30 seconds for each question. Switch off <strong>Play too</strong> to only run the game, on a projector for example.
              </li>
            </ul>
          </div>

          <div className="paper rounded-lg p-4 space-y-2 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">Playing</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted leading-relaxed">
              <li>Type the code and a nickname. Everyone in the room sees your nickname and points.</li>
              <li>Multiple choice and true or false: one pick, locked in. Whether it&apos;s right shows when time is up.</li>
              <li>Flashcards and a mixed quiz&apos;s Part III: type the answer, and guess again until it&apos;s right. One small typo still counts.</li>
              <li>
                A right answer earns 50 points, plus up to 50 more the faster it comes, and wrong guesses cost nothing. Once everyone has answered, or time runs
                out, the answer shows, and the next question comes on its own.
              </li>
              <li>At the end, a podium shows the top three, and the host can play again.</li>
            </ul>
          </div>
        </div>
        <p className="text-xs text-muted leading-relaxed">
          Live games aren&apos;t saved: they don&apos;t count toward your scores or a teacher&apos;s grade book. A room holds 30 players, and it closes when
          the host closes their page. If you host, keep the room&apos;s page open and on screen: browsers slow down a page in the background, and phones
          pause it, which holds up the game.
        </p>
      </section>

      {/* Section 8: Tips & FAQ */}
      <section id="faq" className="space-y-4">
        <h2 className="font-serif text-xl sm:text-2xl font-normal text-ink border-b border-ink/10 pb-2">
          8. Tips & Frequently Asked Questions
        </h2>
        <div className="space-y-3 text-sm">
          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">Is FlashForge free?</h3>
            <p className="text-xs text-muted leading-relaxed">
              Yes! FlashForge is completely free to use. There is a daily limit on new study guides; it resets at midnight Pacific time (3 PM in the Philippines), and the message you see when you reach it says when.
            </p>
          </div>
          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">Can I study without creating an account?</h3>
            <p className="text-xs text-muted leading-relaxed">
              Yes. You can generate and practice study decks as a guest without signing in. Signing in is only needed to persist decks in My Sets, track History, or join classes.
            </p>
          </div>
          <div className="paper rounded-lg p-3.5 space-y-1 border border-ink/10">
            <h3 className="font-medium text-sm text-ink">Are there keyboard shortcuts for studying?</h3>
            <p className="text-xs text-muted leading-relaxed">
              Yes, for flashcards: press Space or Enter to flip a card, → for Got it and ← for Missed it. In quizzes, use Tab to move between the choices and Enter to pick one. Esc closes the choices on the Make card.
            </p>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <div className="pt-6 border-t border-ink/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
        <div>
          <p className="font-serif text-base font-normal text-ink">Ready to craft your study deck?</p>
          <p className="text-xs text-muted">Place your notes or documents on the sheet to get started.</p>
        </div>
        <Link href="/" className="btn btn-primary">
          Make a study deck →
        </Link>
      </div>
    </main>
  );
}
