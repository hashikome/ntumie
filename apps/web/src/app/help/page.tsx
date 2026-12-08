import type { Metadata } from "next";
import { HelpRows, HelpSection, NeedMore } from "../../components/help";
import { helpGroups, popularHelp } from "../../lib/help-topics";

export const metadata: Metadata = { title: "Help" };

// Help's front page: Popular questions, then each topic's first three with See all.
export default function Page() {
  return (
    <div className="discover sp">
      <h1 className="sr-only">Help</h1>
      <HelpSection id="popular" title="Popular questions">
        <HelpRows ids={popularHelp} />
      </HelpSection>
      {helpGroups.map((group) => (
        <HelpSection
          key={group.id}
          id={group.id}
          title={group.title}
          more={
            group.topics.length > 3 ? (
              <a className="d-more" href={`/help/${group.id}`}>
                See all
              </a>
            ) : undefined
          }
        >
          <HelpRows ids={group.topics.slice(0, 3)} />
        </HelpSection>
      ))}
      <NeedMore />
    </div>
  );
}
