// DRAFT COPY: plain-language notes written for review by the operator before
// launch. They are not legal advice. Update CONTACT_EMAIL before publishing.
export const CONTACT_EMAIL = 'hello@walky.wims.vc';
const UPDATED = 'December 2, 2026';

const Privacy = () => (
  <>
    <h1>Privacy</h1>
    <p className="legal-updated">Last updated {UPDATED}</p>
    <p>
      Walky is a small shared walking tracker for couples. It is built to know
      as little about you as possible.
    </p>
    <h2>What we store</h2>
    <ul>
      <li>The two first names you type when you start.</li>
      <li>Your time zone, so “today” ends at your midnight.</li>
      <li>The dates you log a walk.</li>
      <li>The deals, checklist items and rewards you write in Streaker.</li>
      <li>
        If you choose to map a walk and save it: the route (location points with
        times), plus its distance, duration and laps.
      </li>
    </ul>
    <h2>What we don’t collect</h2>
    <ul>
      <li>No email address, phone number or password.</li>
      <li>
        No location unless you start a mapped walk, and none once you finish it.
      </li>
      <li>No step counts or health data.</li>
      <li>No advertising, analytics trackers or third-party cookies.</li>
    </ul>
    <h2>Mapped walks and location</h2>
    <p>
      Mapping a walk is optional. Walky asks for location access the first time,
      and reads your position only while a walk is recording. In the Android app
      a walk keeps recording with your phone locked or another app in front, and
      a notification stays visible the whole time; it stops when you finish or
      discard the walk. Until you save, the recording stays on your device. When
      you save, the route is stored in your Walky and anyone holding your link
      can see it. Routes often begin and end at home, which is one more reason
      to keep your link private.
    </p>
    <p>
      You can delete any mapped walk from its page; the day stays checked on
      your calendar. Map imagery is loaded from OpenFreeMap, so their servers
      receive standard requests from your device for the area on screen. We do
      not send them your route.
    </p>
    <h2>Your link is your key</h2>
    <p>
      There are no accounts. Your private link opens your Walky, and anyone who
      has it can see and change your shared calendar. We keep only a scrambled
      fingerprint of it, so we cannot look it up or recover it for you. If it
      gets out, choose Settings → Your data → Get a new link.
    </p>
    <h2>Cookies and device storage</h2>
    <p>
      One essential cookie keeps this device signed in to your Walky. Your
      browser also remembers small preferences, such as which view you last
      opened. Nothing is used for tracking.
    </p>
    <h2>Abuse prevention</h2>
    <p>
      When a new Walky is started we keep a scrambled counter derived from the
      network address for about a day, only to limit bulk sign-ups. Our hosting
      provider keeps standard server logs.
    </p>
    <h2>Export and delete</h2>
    <p>
      Settings → Your data lets you download everything as a file, including
      mapped routes, or delete your Walky. Deleting removes your names, walks,
      routes and deals from our storage right away and cannot be undone.
    </p>
    <h2>Sharing</h2>
    <p>
      We do not sell or share your data. It is stored with our hosting provider
      in order to run the service. The only other party involved is the map
      imagery provider described above.
    </p>
    <h2>Children</h2>
    <p>Walky is meant for adults and is not directed at children under 13.</p>
    <h2>Contact</h2>
    <p>
      Questions or requests:{' '}
      <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
    </p>
  </>
);

const Terms = () => (
  <>
    <h1>Terms</h1>
    <p className="legal-updated">Last updated {UPDATED}</p>
    <p>
      Walky is a free, small service offered as-is. By using it you agree to
      these terms.
    </p>
    <h2>Using Walky</h2>
    <ul>
      <li>Use it for its purpose: a couple keeping track of shared walks.</li>
      <li>
        Don’t try to break it, overload it, create Walkys in bulk, or access
        anyone else’s Walky.
      </li>
      <li>
        Keep your link private. You are responsible for what happens with it.
      </li>
    </ul>
    <h2>Your content</h2>
    <p>
      The names, walks and deals you add are yours. You give us permission to
      store and display them to people holding your link, which is how the app
      works.
    </p>
    <h2>No guarantees</h2>
    <p>
      We work to keep Walky running, but it may change, pause or end, and data
      can be lost. Export a copy if your history matters to you. Walky is not
      medical or fitness advice, and distances, paces and laps are estimates.
      Watch where you are going, not the screen. To the extent the law allows,
      Walky is provided without warranties and we are not liable for losses from
      using it.
    </p>
    <h2>Ending</h2>
    <p>
      You can delete your Walky at any time. We may remove Walkys that abuse the
      service.
    </p>
    <h2>Changes</h2>
    <p>
      If these terms change, the date above changes with them. Continuing to use
      Walky means you accept the update.
    </p>
    <h2>Contact</h2>
    <p>
      <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
    </p>
  </>
);

export default function Legal({ page }: { page: 'privacy' | 'terms' }) {
  return (
    <main className="walky-app legal-page">
      <header className="masthead">
        <a className="wordmark" href="/" aria-label="Walky home">
          walky<span>✳</span>
        </a>
        <a className="text-link" href="/">
          Back to Walky
        </a>
      </header>
      <article className="legal">
        {page === 'privacy' ? <Privacy /> : <Terms />}
      </article>
      <footer className="bottomline">
        <span>
          <i /> Small steps, together.
        </span>
        <span>
          <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
        </span>
      </footer>
    </main>
  );
}
