/** "1 link", "3 links": a count and its noun, the noun made plural with "s". */
export const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;
