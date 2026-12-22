import type { ReaderCount } from "@ntumie/types";

/** "1 link", "3 links": a count and its noun, the noun made plural with "s". */
export const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

/** A count of readers' actions as the API gives it: from 1 to 4 it reads "fewer than 5". */
export const readerNumber = (count: ReaderCount) =>
  count === "few" ? "fewer than 5" : count.toLocaleString("en");

/** "fewer than 5 saves", "1 save", "12 saves". */
export const readerPlural = (count: ReaderCount, one: string) =>
  count === "few" ? `fewer than 5 ${one}s` : plural(count, one);
