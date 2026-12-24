// Help's answers (the locked prototype's legal.js TOPICS): one page per question, grouped in five
// topics. Each answer's first sentence is its gist in lists; its headings make On this page.
import type { ReactNode } from "react";

export type HelpTopic = {
  id: string;
  question: string;
  gist: string;
  /** The answer's headings, for On this page. */
  sections: Array<{ id: string; title: string }>;
  body: ReactNode;
};

export const helpTopics: HelpTopic[] = [
  {
    id: "signing-in",
    question: "How do I sign in?",
    gist: "Enter your email and choose Continue, then choose how: Use a passkey, or Use your password.",
    sections: [{ id: "sp-s-a-passkey-or-your-password", title: "A passkey, or your password" }],
    body: (
      <>
        <p>
          Enter your email and choose Continue, then choose how: <b>Use a passkey</b>, or{" "}
          <b>Use your password</b>. Every address sees the same choice, so the page never tells
          anyone which addresses have an account.
        </p>
        <h2 id="sp-s-a-passkey-or-your-password">A passkey, or your password</h2>
        <p>
          A passkey signs you in with your device's fingerprint, face or PIN, with nothing to type.
          Your password is the fallback, for a device without your passkey. If you turned on an
          authenticator app, signing in with your password asks for its code next.
        </p>
      </>
    ),
  },
  {
    id: "reset",
    question: "I forgot my password",
    gist: "On Sign in, choose Forgot your password? and enter your email.",
    sections: [{ id: "sp-s-your-new-password", title: "Your new password" }],
    body: (
      <>
        <p>
          On Sign in, choose <b>Forgot your password?</b> and enter your email. If it has an
          account, we email a link to choose a new password. It works once, for one hour.
        </p>
        <h2 id="sp-s-your-new-password">Your new password</h2>
        <p>
          A new password is at least 12 characters; a few words together is easiest to remember.
          After you save it, we email you to say it changed, every time, so a change you didn't make
          never goes unseen.
        </p>
      </>
    ),
  },
  {
    id: "passkeys",
    question: "How do I add a passkey?",
    gist: "Open Settings \u203a Sign-in and security and choose Add a passkey.",
    sections: [{ id: "sp-s-how-many-you-can-keep", title: "How many you can keep" }],
    body: (
      <>
        <p>
          Open Settings › Sign-in and security and choose <b>Add a passkey</b>. Your device asks for
          its fingerprint, face or PIN. Next time, choose Use a passkey after your email, or pick it
          from the email field's suggestions.
        </p>
        <h2 id="sp-s-how-many-you-can-keep">How many you can keep</h2>
        <p>
          You can keep up to ten. Your last passkey can't be removed while you have no password, so
          your account always keeps a way in.
        </p>
      </>
    ),
  },
  {
    id: "authenticator",
    question: "How do I turn on an authenticator app?",
    gist: "Open Settings \u203a Sign-in and security and choose Set up under Authenticator app.",
    sections: [],
    body: (
      <>
        <p>
          Open Settings › Sign-in and security and choose <b>Set up</b> under Authenticator app. Add
          Ntumie to your app with the key shown, then enter the six-digit code it gives you. When
          it's on, a password alone can't sign in to your account.
        </p>
      </>
    ),
  },
  {
    id: "recovery",
    question: "I lost my passkey or authenticator",
    gist: "Sign in with what you still have, another passkey, or your password with your authenticator app, then replace what you lost in Settings \u203a Sign-in and security.",
    sections: [
      { id: "sp-s-if-you-forgot-your-password-too", title: "If you forgot your password too" },
    ],
    body: (
      <>
        <p>
          Sign in with what you still have, another passkey, or your password with your
          authenticator app, then replace what you lost in Settings › Sign-in and security. A
          passkey or the app is replaced only from another one, never with your password alone or by
          email, so someone who gets into your inbox can't take your account.
        </p>
        <h2 id="sp-s-if-you-forgot-your-password-too">If you forgot your password too</h2>
        <p>
          Forgot your password? Choose <b>Forgot your password?</b> on Sign in: we email you a link
          to choose a new one, and your passkey or app is still asked for after it. Left with no
          second way in, or lost every way in? <a href="/help/contact">Contact support</a> from the
          address you use with Ntumie. Keep two ways in, such as a passkey on your phone and the
          authenticator app, and you won't need to.
        </p>
      </>
    ),
  },
  {
    id: "create-account",
    question: "How do I create an account?",
    gist: "Choose Create an account on Sign in, enter your email, and type the code we email you (it works for 10 minutes).",
    sections: [
      { id: "sp-s-starting-a-collection-signed-out", title: "Starting a collection signed out" },
    ],
    body: (
      <>
        <p>
          Choose <b>Create an account</b> on Sign in, enter your email, and type the code we email
          you (it works for 10 minutes). Then add your name and create a passkey, or use a password
          instead.
        </p>
        <h2 id="sp-s-starting-a-collection-signed-out">Starting a collection signed out</h2>
        <p>
          Starting a collection while signed out creates your account the same way. Your hub comes
          with your first collection; its handle starts as your username. Change your username in
          Your account, and the hub's handle in Manage › Profile.
        </p>
      </>
    ),
  },
  {
    id: "profile-picture",
    question: "How do I change my picture?",
    gist: "Ntumie shows the Gravatar picture for the email you sign in with.",
    sections: [{ id: "sp-s-without-a-gravatar", title: "Without a Gravatar" }],
    body: (
      <>
        <p>
          Ntumie shows the <a href="https://gravatar.com/">Gravatar</a> picture for the email you
          sign in with. Sign in there, add and verify the same email, and choose a picture; Ntumie
          shows it within a day.
        </p>
        <h2 id="sp-s-without-a-gravatar">Without a Gravatar</h2>
        <p>
          Without a Gravatar, Ntumie draws a portrait for you. In Your account, Shuffle draws
          another until you like one.
        </p>
      </>
    ),
  },
  {
    id: "imports",
    question: "How do I import my bookmarks?",
    gist: "In a hub you run, open Manage \u203a Tools \u203a Import, choose where your links are, and drop the file.",
    sections: [
      { id: "sp-s-from-a-browser-or-a-csv", title: "From a browser, or a CSV" },
      { id: "sp-s-where-the-links-go", title: "Where the links go" },
      { id: "sp-s-review-then-import", title: "Review, then import" },
      { id: "sp-s-undo-an-import", title: "Undo an import" },
    ],
    body: (
      <>
        <p>
          In a hub you run, open Manage › Tools › <b>Import</b>, choose where your links are, and
          drop the file. Nothing is added until you've seen what was found and pressed <b>Import</b>
          .
        </p>
        <h2 id="sp-s-from-a-browser-or-a-csv">From a browser, or a CSV</h2>
        <p>
          Chrome, Edge, Firefox and Safari each export their bookmarks as a file; Import says where
          to find it in each. A CSV has the columns Ntumie's own export writes:{" "}
          <code>collection</code>, <code>collection description</code>, <code>section</code>,{" "}
          <code>section description</code>, <code>url</code>, <code>title</code>, <code>tags</code>{" "}
          and <code>note</code>. Only <code>url</code> is needed; start from the template on the
          Import page. A CSV exported from Ntumie imports back whole.
        </p>
        <h2 id="sp-s-where-the-links-go">Where the links go</h2>
        <p>
          A folder goes into your collection with the same name, and a folder inside it becomes a
          section. A folder with no match becomes a new collection named after it: Anyone with the
          link, or Only people with access when the hub's owner has the paid plan, until you choose
          otherwise. You can change where any link goes.
        </p>
        <h2 id="sp-s-review-then-import">Review, then import</h2>
        <p>
          <b>What we found</b> shows each folder and where it goes. <b>Review</b> lists your links
          as Ready or Needs attention: a link already saved there, one repeated in the file, or a
          page that couldn't be reached. Select links to move them, use the file's title, try again
          or leave them out, then press <b>Import</b>. A file can hold up to 5,000 links and 10 MB;
          up to three imports can wait for you, each for 30 days after you last changed it.
        </p>
        <h2 id="sp-s-undo-an-import">Undo an import</h2>
        <p>
          When it's done, <b>Undo import</b> takes the links it added back out, and the collections
          and sections it made if they're empty and nobody else uses them. You can undo until you
          start your next import.
        </p>
      </>
    ),
  },
  {
    id: "email",
    question: "What do you do with my email?",
    gist: "Your email is never public: people see your name and username.",
    sections: [{ id: "sp-s-what-we-never-ask-for", title: "What we never ask for" }],
    body: (
      <>
        <p>
          Your email is never public: people see your name and username. We email you only to
          confirm your address, to reset or change your password, and for invitations; never to sign
          you in. Gravatar receives a coded form of it to find your picture. When you invite someone
          to a collection, its owner sees their address in the access list.
        </p>
        <h2 id="sp-s-what-we-never-ask-for">What we never ask for</h2>
        <p>
          We will never ask for your password or a code. More in the{" "}
          <a href="/privacy">Privacy notice</a>.
        </p>
      </>
    ),
  },
  {
    id: "unexpected-email",
    question: "I got an email I didn't ask for",
    gist: "You can ignore it.",
    sections: [],
    body: (
      <>
        <p>
          You can ignore it. A confirmation code does nothing unless someone types it, a reset link
          changes nothing unless it's used, and an invitation changes nothing unless you accept it.
          If we tell you your password changed and it wasn't you,{" "}
          <a href="/help/contact">contact support</a> now.
        </p>
      </>
    ),
  },
  {
    id: "start",
    question: "How do I start a collection?",
    gist: "Signed in, press + in the bar and paste the first link: the one that best explains your idea.",
    sections: [{ id: "sp-s-what-comes-next", title: "What comes next" }],
    body: (
      <>
        <p>
          Signed in, press <b>+</b> in the bar and paste the first link: the one that best explains
          your idea. Choose <b>New collection</b>, name it now or later (left blank, it's named with
          today's date), and choose who can read it. Signed out, choose <b>Start a collection</b> on
          the home page: your account comes next.
        </p>
        <h2 id="sp-s-what-comes-next">What comes next</h2>
        <p>
          Your first collection brings your hub with it. Notes, more links and sections come after,
          on the collection itself.
        </p>
      </>
    ),
  },
  {
    id: "save",
    question: "How do I save a link?",
    gist: "Press + in the bar, from any page, and paste the link.",
    sections: [{ id: "sp-s-where-the-next-one-goes", title: "Where the next one goes" }],
    body: (
      <>
        <p>
          Press <b>+</b> in the bar, from any page, and paste the link. Its title and site come from
          the page; you never type them. Choose the collection and the section it goes in, add a
          note if you like, and save.
        </p>
        <h2 id="sp-s-where-the-next-one-goes">Where the next one goes</h2>
        <p>
          Ntumie remembers where you saved last, so the next link goes there unless you choose
          otherwise.
        </p>
      </>
    ),
  },
  {
    id: "sections",
    question: "How do I group links into sections?",
    gist: "Open the collection in Editing (the mode menu in its toolbar).",
    sections: [{ id: "sp-s-in-the-outline", title: "In the outline" }],
    body: (
      <>
        <p>
          Open the collection in <b>Editing</b> (the mode menu in its toolbar). Under any link,
          press <b>+</b> or type <b>/</b> and choose <b>Section</b>: give it a heading and, if you
          like, a line on what it's for. The links below it belong to it until the next section.
        </p>
        <h2 id="sp-s-in-the-outline">In the outline</h2>
        <p>Sections show in the collection's outline on the left, so readers can jump to one.</p>
      </>
    ),
  },
  {
    id: "export",
    question: "How do I export my collections?",
    gist: "In a hub you run, open Manage \u203a Tools \u203a Export, choose the collections and a format: an Excel workbook to read or pass on, browser bookmarks\u2026",
    sections: [],
    body: (
      <>
        <p>
          In a hub you run, open Manage › Tools › <b>Export</b>, choose the collections and a
          format: an <b>Excel workbook</b> to read or pass on, <b>browser bookmarks</b> to keep in a
          browser, <b>Markdown</b> for notes apps, or <b>CSV</b>, which imports back into Ntumie.
          Each file carries the day it was made.
        </p>
        <p>
          A big export is prepared and emailed to you, and listed under Recent exports; its link
          works for 7 days, only for you. For a copy of everything that's yours (collections,
          comments, saves, subscriptions and your account), use <b>Download your data</b> in
          Settings › Account.
        </p>
      </>
    ),
  },
  {
    id: "discover",
    question: "How do I find collections to read?",
    gist: "Open Discover in the bar.",
    sections: [],
    body: (
      <>
        <p>
          Open <b>Discover</b> in the bar. <b>For you</b> comes first, from what you've saved; pick
          a topic in the row, or search from the bar. <b>Save</b> a collection to keep it in your
          home, or <b>Subscribe</b> to a hub to hear when it publishes.
        </p>
      </>
    ),
  },
  {
    id: "who-can-read",
    question: "Who can read my collection?",
    gist: "Each collection has one of three settings, chosen when you start it and changed any time from Share: Public: anyone can find and read it, on\u2026",
    sections: [],
    body: (
      <>
        <p>
          Each collection has one of three settings, chosen when you start it and changed any time
          from <b>Share</b>:
        </p>
        <ul>
          <li>
            <b>Public</b>: anyone can find and read it, on Discover and your hub.
          </li>
          <li>
            <b>Anyone with the link</b>: anyone with the link can read it; it isn't listed anywhere.
          </li>
          <li>
            <b>Only people with access</b>: only you and the people you add.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "share",
    question: "How do I share a collection?",
    gist: "Choose Share in the collection's bar.",
    sections: [{ id: "sp-s-sharing-a-hub", title: "Sharing a hub" }],
    body: (
      <>
        <p>
          Choose <b>Share</b> in the collection's bar. Send it to WhatsApp, X, LinkedIn or Email, or{" "}
          <b>Copy</b> the link and paste it anywhere. On a phone, Share opens your phone's own share
          sheet.
        </p>
        <h2 id="sp-s-sharing-a-hub">Sharing a hub</h2>
        <p>A hub has a Share of its own, on its page.</p>
      </>
    ),
  },
  {
    id: "invite",
    question: "How do I add readers and contributors?",
    gist: "In a collection you keep, open Manage access (the people icon at the left of its toolbar).",
    sections: [{ id: "sp-s-readers-and-contributors", title: "Readers and contributors" }],
    body: (
      <>
        <p>
          In a collection you keep, open <b>Manage access</b> (the people icon at the left of its
          toolbar). Type their email, choose <b>Reader</b> or <b>Contributor</b>, add a message if
          you like, and send. Someone with an account is added at once and told; anyone else gets an
          invitation by email.
        </p>
        <h2 id="sp-s-readers-and-contributors">Readers and contributors</h2>
        <p>
          Readers read; contributors add links too. Change or remove someone from the same list.
        </p>
      </>
    ),
  },
  {
    id: "reset-link",
    question: "How do I stop an old link working?",
    gist: "For a collection shared with anyone who has the link, open Share and choose Reset link.",
    sections: [],
    body: (
      <>
        <p>
          For a collection shared with anyone who has the link, open <b>Share</b> and choose{" "}
          <b>Reset link</b>. A new link replaces it, and the old one stops working at once. People
          you added by email keep their access.
        </p>
      </>
    ),
  },
  {
    id: "discussion",
    question: "How does a collection's discussion work?",
    gist: "Every collection has a Discussion beside it.",
    sections: [],
    body: (
      <>
        <p>
          Every collection has a <b>Discussion</b> beside it. Ask a question or add what you know;
          type <b>#</b> to point at a section or a link. The people who keep the collection hear of
          each new question, and the keeper can mark a reply as the answer and pin one thread to the
          top.
        </p>
      </>
    ),
  },
  {
    id: "report",
    question: "How do I report something?",
    gist: "Choose the flag on a collection, on a hub's page, or on a comment's menu.",
    sections: [],
    body: (
      <>
        <p>
          Choose the flag on a collection, on a hub's page, or on a comment's menu. Pick what's
          wrong and, if you like, say a few words. The Ntumie team looks at every report and tells
          you what happened; whoever you report isn't told it was you.
        </p>
      </>
    ),
  },
  {
    id: "what-is-a-hub",
    question: "What is a hub?",
    gist: "A hub holds your collections under one name and one address, @handle.",
    sections: [{ id: "sp-s-more-than-one-hub", title: "More than one hub" }],
    body: (
      <>
        <p>
          A hub holds your collections under one name and one address, <b>@handle</b>. Its page
          lists its public collections, the same for everyone; people who subscribe hear when it
          publishes. A hub never stands empty: it comes with its first collection.
        </p>
        <h2 id="sp-s-more-than-one-hub">More than one hub</h2>
        <p>You can run more than one; switch between them from your picture's menu.</p>
      </>
    ),
  },
  {
    id: "start-a-hub",
    question: "How do I start another hub?",
    gist: "Open your picture's menu and choose Start a new hub.",
    sections: [],
    body: (
      <>
        <p>
          Open your picture's menu and choose <b>Start a new hub</b>. Name it, then add its first
          collection (its first link, what it's about, and who can read it): the hub and the
          collection are made together. Its handle comes from its name; change it in Manage › Hub ›
          Profile, once every 30 days.
        </p>
      </>
    ),
  },
  {
    id: "hub-people",
    question: "Who can run a hub with me?",
    gist: "In Manage \u203a Hub \u203a People, invite people as: Managers: run it with you: its people, its profile and every collection.",
    sections: [{ id: "sp-s-invitations-and-roles", title: "Invitations and roles" }],
    body: (
      <>
        <p>
          In Manage › Hub › <b>People</b>, invite people as:
        </p>
        <ul>
          <li>
            <b>Managers</b>: run it with you: its people, its profile and every collection. They
            invite editors.
          </li>
          <li>
            <b>Editors</b>: make and edit every collection in the hub, and delete those they made.
          </li>
        </ul>
        <h2 id="sp-s-invitations-and-roles">Invitations and roles</h2>
        <p>
          Invitations last 7 days. Change someone's role from their row's menu; anyone can leave a
          hub.
        </p>
      </>
    ),
  },
  {
    id: "transfer",
    question: "How do I hand my hub over?",
    gist: "In Manage › Hub › People, choose Transfer and pick a manager who has been one for at least 7 days.",
    sections: [],
    body: (
      <>
        <p>
          In Manage › Hub › People, choose <b>Transfer</b> and pick a manager who has been one for
          at least 7 days. They accept from the email we send; until then nothing changes. Once they
          accept, you stay on as a manager.
        </p>
      </>
    ),
  },
  {
    id: "hide-hub",
    question: "How do I hide my hub?",
    gist: "As its owner, open Manage \u203a Hub \u203a Profile and choose Hide hub.",
    sections: [],
    body: (
      <>
        <p>
          As its owner, open Manage › Hub › Profile and choose <b>Hide hub</b>. Its page and every
          collection disappear for everyone but its owner, managers and editors, including people
          you shared a collection with, until you show it again. Nothing is deleted, and its
          managers and editors are told. Choose <b>Show hub</b> to bring it back.
        </p>
      </>
    ),
  },
  {
    id: "delete-hub",
    question: "How do I delete my hub?",
    gist: "As its owner, open Manage \u203a Hub \u203a Profile and choose Delete hub, then type its handle to confirm.",
    sections: [{ id: "sp-s-before-you-delete", title: "Before you delete" }],
    body: (
      <>
        <p>
          As its owner, open Manage › Hub › Profile and choose <b>Delete hub</b>, then type its
          handle to confirm. It goes with every collection in it, 30 days later; until then it's out
          of sight, and you can restore it from Profile or its page. Its managers and editors are
          told.
        </p>
        <h2 id="sp-s-before-you-delete">Before you delete</h2>
        <p>
          Deleting a hub's last collection deletes the hub with it.{" "}
          <a href="/help/export">Export</a> first if you want a copy.
        </p>
      </>
    ),
  },
];

export const helpGroups: Array<{ id: string; title: string; topics: string[] }> = [
  {
    id: "sign-in",
    title: "Signing in",
    topics: ["signing-in", "reset", "recovery", "passkeys", "authenticator"],
  },
  {
    id: "account",
    title: "Your account",
    topics: ["create-account", "profile-picture", "email", "unexpected-email"],
  },
  {
    id: "links",
    title: "Your links",
    topics: ["start", "save", "sections", "imports", "export", "discover"],
  },
  {
    id: "sharing",
    title: "Sharing",
    topics: ["who-can-read", "share", "invite", "reset-link", "discussion", "report"],
  },
  {
    id: "hubs",
    title: "Hubs",
    topics: ["what-is-a-hub", "start-a-hub", "hub-people", "transfer", "hide-hub", "delete-hub"],
  },
];

export const popularHelp = ["reset", "recovery", "imports", "profile-picture", "unexpected-email"];
