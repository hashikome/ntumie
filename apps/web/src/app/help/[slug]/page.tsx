import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  groupById,
  groupOf,
  HelpFramed,
  HelpRows,
  HelpSideNav,
  NeedMore,
  topicById,
} from "../../../components/help";
import { HelpToc } from "../../../components/help-toc";
import { queryValue } from "../../../lib/http";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const title = topicById.get(slug)?.question ?? groupById.get(slug)?.title;
  return { title: title ? `${title} · Help` : "Help" };
}

// A topic lists its questions; a question opens its answer in three columns: every topic on the
// left (the question's own open), the answer, and On this page beside it.
export default async function Page({ params, searchParams }: Props) {
  const { slug } = await params;
  const group = groupById.get(slug);
  if (group)
    return (
      <HelpFramed current={group.id}>
        <p className="sp-crumb">
          <a href="/help">Help</a>
        </p>
        <h1 className="sp-h1">{group.title}</h1>
        <HelpRows ids={group.topics} />
        <NeedMore />
      </HelpFramed>
    );
  const topic = topicById.get(slug);
  const home = topic && groupOf(topic.id);
  if (!topic || !home) notFound();
  const next = topicById.get(home.topics[home.topics.indexOf(topic.id) + 1] ?? "");
  // "Was this helpful?" works without script: each answer is a button of a GET form that says it in
  // the address, which the page's analytics records. After "No", the way to say what was missing.
  const said = queryValue((await searchParams).helpful);
  const answer = said === "yes" || said === "no" ? said : undefined;
  return (
    <div className="discover sp">
      <div className="sp-grid">
        <HelpSideNav current={topic.id} />
        <article className="lg-doc sp-doc" aria-labelledby="lg-h">
          <p className="sp-crumb">
            <a href="/help">Help</a> › <a href={`/help/${home.id}`}>{home.title}</a>
          </p>
          <h1 id="lg-h">{topic.question}</h1>
          {topic.body}
          <div className="sp-helpful">
            <p id="sp-helpful-q">Was this helpful?</p>
            <form className="sp-helpful-form" action={`/help/${topic.id}`} method="get">
              {(["yes", "no"] as const).map((value) => (
                <button
                  key={value}
                  className="btn pill"
                  type="submit"
                  name="helpful"
                  value={value}
                  aria-pressed={answer === value}
                  aria-describedby="sp-helpful-q"
                  data-ph-capture-attribute-helpful={value}
                >
                  {value === "yes" ? "Yes" : "No"}
                </button>
              ))}
            </form>
            {answer && (
              <p className="sp-thanks" role="status">
                Thanks for telling us.
                {answer === "no" && (
                  <>
                    {" "}
                    <a href="/help/contact">Tell us what was missing</a>.
                  </>
                )}
              </p>
            )}
          </div>
          <p className="sp-next">
            {next ? (
              <>
                Next: <a href={`/help/${next.id}`}>{next.question}</a>
              </>
            ) : (
              <a href={`/help/${home.id}`}>All of {home.title}</a>
            )}
          </p>
        </article>
        {topic.sections.length > 0 ? (
          <HelpToc sections={topic.sections} />
        ) : (
          <aside className="sp-toc" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}
