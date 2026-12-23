import { describe, expect, it } from "bun:test";
import { readerHref, readerView } from "../src/lib/reader-view";

const id = "019abcde-0123-7000-8000-bec0437d9c3d";

describe("the reader's mode", () => {
  it("opens in Editing for those who can edit, and in Detailed for everyone else", () => {
    expect(readerView({}, true).editing).toBe(true);
    expect(readerView({}, false).editing).toBe(false);
    expect(readerView({ mode: "editing" }, false).editing).toBe(false);
    expect(readerView({ mode: "detailed" }, true).editing).toBe(false);
    expect(readerView({ view: "compact" }, true)).toMatchObject({ editing: false, compact: true });
  });

  it("writes only the mode that differs from the reader's default", () => {
    const keeper = readerView({}, true);
    expect(readerHref(id, keeper)).toBe(`/c/${id}`);
    expect(readerHref(id, keeper, { editing: false })).toBe(`/c/${id}?mode=detailed`);
    expect(readerHref(id, keeper, { editing: false, compact: true })).toBe(`/c/${id}?view=compact`);
    const reader = readerView({}, false);
    expect(readerHref(id, reader)).toBe(`/c/${id}`);
    expect(readerHref(id, reader, { compact: true })).toBe(`/c/${id}?view=compact`);
    // A keeper's Detailed address read back is Detailed again.
    const back = new URL(readerHref(id, keeper, { editing: false }), "https://ntumie.link");
    expect(readerView(Object.fromEntries(back.searchParams), true).editing).toBe(false);
  });
});
