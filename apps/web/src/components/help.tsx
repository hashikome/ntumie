import { isValidElement, type ReactNode } from "react";
import { type HelpTopic, helpGroups, helpTopics } from "../lib/help-topics";
import { Icon, type IconName } from "./icon";
import { ScrollRow } from "./scroll-row";

// Help (the locked prototype's legal.js help): a front page of questions on Discover's frame, and
// each question on its own page in three columns: every topic in the side list, the answer, and On
// this page. Addresses: /help, /help/<topic>, /help/<question>, /help/search?q=, /help/contact.

export const topicById = new Map(helpTopics.map((topic) => [topic.id, topic]));
export const groupById = new Map(helpGroups.map((group) => [group.id, group]));
export const groupOf = (topicId: string) => helpGroups.find((g) => g.topics.includes(topicId));

const groupIcon: Record<string, IconName> = {
  "sign-in": "lock",
  account: "person",
  links: "link",
  sharing: "share",
  hubs: "grid",
};

export function HelpRows({ ids }: { ids: string[] }) {
  return (
    <ul className="sp-rows card">
      {ids.flatMap((id) => {
        const topic = topicById.get(id);
        return topic
          ? [
              <li key={id}>
                <a href={`/help/${id}`}>
                  <span className="sp-t">{topic.question}</span>
                  <span className="sp-gist">{topic.gist}</span>
                </a>
              </li>,
            ]
          : [];
      })}
    </ul>
  );
}

export function HelpSection({
  id,
  title,
  more,
  children,
}: {
  id: string;
  title: string;
  more?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="d-sec" aria-labelledby={`sp-${id}-h`}>
      <div className="d-sec-head">
        <h2 id={`sp-${id}-h`}>{title}</h2>
        {more}
      </div>
      {children}
    </section>
  );
}

export function NeedMore() {
  return (
    <p className="sp-need">
      Can't find your answer? <a href="/help/contact">Contact support</a>.
    </p>
  );
}

// The side list: each topic a chevron section, the one you're in open, the question you're on in
// blue; then Contact support. Quieter than the answer.
export function HelpSideNav({ current }: { current?: string }) {
  return (
    <ScrollRow>
      <nav className="sp-nav" aria-label="Help" data-row>
        {helpGroups.map((group) => {
          const here = group.id === current || group.topics.includes(current ?? "");
          return (
            <details key={group.id} className="nav-sect" name="sp-nav" open={here}>
              <summary className={here ? "here" : undefined}>
                <Icon name={groupIcon[group.id] ?? "list"} />
                <span>{group.title}</span>
                <Icon name="next" />
              </summary>
              <div className="nav-sub">
                {group.topics.map((id) => (
                  <a
                    key={id}
                    href={`/help/${id}`}
                    aria-current={id === current ? "page" : undefined}
                  >
                    <span>{topicById.get(id)?.question}</span>
                  </a>
                ))}
              </div>
            </details>
          );
        })}
        <a
          className="sp-contact"
          href="/help/contact"
          aria-current={current === "contact" ? "page" : undefined}
        >
          <Icon name="email" />
          <span>Contact support</span>
        </a>
      </nav>
    </ScrollRow>
  );
}

/** A page beside the side list: a topic's list, search results, Contact support. */
export function HelpFramed({ current, children }: { current?: string; children: ReactNode }) {
  return (
    <div className="discover sp">
      <div className="sp-grid">
        <HelpSideNav current={current} />
        <div className="sp-doc sp-main">{children}</div>
        <aside className="sp-toc" aria-hidden="true" />
      </div>
    </div>
  );
}

// An answer's words, for search: the text of its elements, read from the tree.
function nodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join(" ");
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}
const plainText = new Map<string, string>();
function textOf(topic: HelpTopic) {
  let text = plainText.get(topic.id);
  if (text === undefined) {
    text = nodeText(topic.body).replace(/\s+/g, " ").trim();
    plainText.set(topic.id, text);
  }
  return text;
}

// The questions whose words or answers hold every word searched (at a word's start), those whose
// question holds them first.
export function searchHelp(q: string): HelpTopic[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 12);
  if (!words.length) return [];
  const patterns = words.map(
    (word) => new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "iu"),
  );
  const holds = (text: string) => patterns.every((pattern) => pattern.test(text));
  return helpTopics
    .filter((topic) => holds(`${topic.question} ${textOf(topic)}`))
    .sort((a, b) => Number(holds(b.question)) - Number(holds(a.question)));
}
