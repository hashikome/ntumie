// Ntumie's own guides (the locked prototype's structure.js GUIDES, owner, 8 December 2026): five
// collections in the @ntumie hub, each link opening a Help answer. They are created on deploy when
// missing and never overwritten: the admin edits them live after that.

/** Fixed identities: what marks the official account, hub and guides, whatever their names become. */
export const officialIds = {
  user: "019af0a0-0000-7000-8000-000000000001",
  hub: "019af0a0-0000-7000-8000-000000000002",
} as const;

export const officialAccount = {
  name: "ntumie.",
  username: "ntumie",
  email: "admin@ntumie.link",
  hubName: "ntumie.",
  handle: "ntumie",
  hubDescription:
    "Ntumie's own guides: how to start, share and keep your collections, and what's new.",
} as const;

type GuideLink = {
  /** A Help answer's id: the link opens /help/<topic>. */
  topic: string;
  title: string;
  description: string;
  note?: string;
  tags: string[];
};
type GuideSection = { title: string; description?: string; links: GuideLink[] };
export type Guide = { id: string; title: string; about: string; sections: GuideSection[] };

const link = (
  topic: string,
  title: string,
  description: string,
  note: string,
  tags: string[],
): GuideLink => ({ topic, title, description, ...(note ? { note } : {}), tags });

export const officialGuides: Guide[] = [
  {
    id: "019af0a0-0000-7000-8000-000000000011",
    title: "Getting started with Ntumie",
    about:
      "Your first collection, the links you already have, and your account, in the order you meet them.",
    sections: [
      {
        title: "Your first collection",
        description:
          "A collection is a page of links on one subject, in the order you'd read them.",
        links: [
          link(
            "start",
            "Start a collection",
            "Paste the first link that explains your idea; name it now or later.",
            "Start with the link you'd send a friend first.",
            ["start"],
          ),
          link(
            "save",
            "Save a link from anywhere",
            "The + in the bar saves a link into any collection or section you keep.",
            "",
            ["start"],
          ),
          link(
            "sections",
            "Group links into sections",
            "Sections keep a long collection readable: a heading, then its links.",
            "",
            ["start"],
          ),
        ],
      },
      {
        title: "Bring in what you have",
        links: [
          link(
            "imports",
            "How do I import my bookmarks?",
            "From Chrome, Firefox, Safari, Pocket or a CSV: you review before anything is added.",
            "Nothing is added until you've reviewed it.",
            ["start"],
          ),
        ],
      },
      {
        title: "Your account",
        links: [
          link(
            "create-account",
            "How do I create an account?",
            "Your email, a code, your name, then a passkey.",
            "",
            ["account"],
          ),
          link(
            "profile-picture",
            "How do I change my picture?",
            "Your Gravatar, or a drawn portrait you Shuffle.",
            "",
            ["account"],
          ),
        ],
      },
    ],
  },
  {
    id: "019af0a0-0000-7000-8000-000000000012",
    title: "Sharing what you collect",
    about: "Who can read a collection, how to share it, and how readers talk about it.",
    sections: [
      {
        title: "Who can read it",
        links: [
          link(
            "who-can-read",
            "Public, anyone with the link, or only people with access",
            "Choose when you start it; change it any time from Share.",
            "Public collections show on Discover and your hub.",
            ["sharing"],
          ),
        ],
      },
      {
        title: "Share",
        links: [
          link(
            "share",
            "Share a collection",
            "WhatsApp, X, LinkedIn or email, or Copy the link.",
            "",
            ["sharing"],
          ),
          link(
            "invite",
            "Add readers and contributors",
            "Contributors add links; readers read. Both by email.",
            "",
            ["sharing"],
          ),
          link(
            "reset-link",
            "Reset a collection's link",
            "The old link stops working at once.",
            "",
            ["sharing"],
          ),
        ],
      },
      {
        title: "Discussion",
        links: [
          link(
            "discussion",
            "Ask and answer beside a collection",
            "Point at a section or link with #; the keeper marks the answer.",
            "",
            ["sharing"],
          ),
        ],
      },
    ],
  },
  {
    id: "019af0a0-0000-7000-8000-000000000013",
    title: "Running a hub",
    about:
      "A hub holds your collections under one name: its people, its page, and how to hide or close it.",
    sections: [
      {
        title: "Your hub",
        links: [
          link(
            "what-is-a-hub",
            "What a hub is",
            "Your collections under one name and one address, @handle.",
            "",
            ["hubs"],
          ),
          link(
            "start-a-hub",
            "Start a hub",
            "Its name, then its first collection: a hub never starts empty.",
            "",
            ["hubs"],
          ),
        ],
      },
      {
        title: "People",
        links: [
          link(
            "hub-people",
            "Managers and editors",
            "Managers run it with you; editors make and edit its collections.",
            "",
            ["hubs"],
          ),
          link("transfer", "Hand a hub over", "Offer it to a manager of 7 days; they accept.", "", [
            "hubs",
          ]),
        ],
      },
      {
        title: "Closing it",
        links: [
          link(
            "hide-hub",
            "Hide a hub",
            "Out of sight for everyone but its people, until you show it again.",
            "",
            ["hubs"],
          ),
          link(
            "delete-hub",
            "Delete a hub",
            "With its collections, after 30 days you can still undo.",
            "Export first if you want a copy.",
            ["hubs"],
          ),
          link(
            "export",
            "Export your collections",
            "A workbook, browser bookmarks, Markdown or CSV.",
            "",
            ["hubs"],
          ),
        ],
      },
    ],
  },
  {
    id: "019af0a0-0000-7000-8000-000000000014",
    title: "Your account and sign-in",
    about: "How you sign in, what to do when you can't, and what happens to your data.",
    sections: [
      {
        title: "Signing in",
        links: [
          link(
            "signing-in",
            "How do I sign in?",
            "A passkey first; a password, with an authenticator, as the fallback.",
            "",
            ["account"],
          ),
          link(
            "passkeys",
            "How do I add a passkey?",
            "Your phone or computer signs you in, with nothing to type.",
            "Two ways in are safer than one.",
            ["account"],
          ),
          link(
            "authenticator",
            "How do I turn on an authenticator app?",
            "A code from your phone after your password.",
            "",
            ["account"],
          ),
        ],
      },
      {
        title: "When something goes wrong",
        links: [
          link("reset", "I forgot my password", "A link to your email sets a new one.", "", [
            "account",
          ]),
          link(
            "recovery",
            "I lost my passkey or authenticator",
            "Sign in another way, then replace it.",
            "",
            ["account"],
          ),
          link(
            "unexpected-email",
            "I got an email I didn't ask for",
            "What to ignore, and when to tell us.",
            "",
            ["account"],
          ),
        ],
      },
      {
        title: "Your data",
        links: [
          link(
            "email",
            "What do you do with my email?",
            "It's never public; we email you only for your account.",
            "",
            ["account"],
          ),
        ],
      },
    ],
  },
  {
    id: "019af0a0-0000-7000-8000-000000000015",
    title: "What's new on Ntumie",
    about: "What changed, newest first, each with where to find it.",
    sections: [
      {
        title: "December 2026",
        links: [
          link(
            "start-a-hub",
            "Start a hub, with its first collection",
            "From your picture's menu.",
            "",
            ["new"],
          ),
          link("hide-hub", "Hide or delete a hub", "Manage › Hub › Profile.", "", ["new"]),
          link(
            "report",
            "Report what breaks the rules",
            "The flag on a collection, a hub or a comment.",
            "",
            ["new"],
          ),
        ],
      },
      {
        title: "November 2026",
        links: [
          link(
            "imports",
            "Import from Chrome, Firefox, Safari and Pocket",
            "Manage › Tools › Import.",
            "",
            ["new"],
          ),
          link("discover", "Discover", "Find collections by topic, and hubs to follow.", "", [
            "new",
          ]),
        ],
      },
    ],
  },
];
