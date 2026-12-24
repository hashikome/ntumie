/**
 * A top-level discussion with a "?" in it is a question, which waits until a reply is marked as its
 * answer; one without is a comment. The rule, as code and as a query.
 */
export const isQuestion = (body: string) => body.includes("?");
export const questionBody = { contains: "?" } as const;
