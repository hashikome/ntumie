import { describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { maxTagLength } from "@ntumie/types";
import { openDraft, sealDraft } from "../src/lib/capture-draft";
import { captureUrl, editorTag, parseTags, withScheme } from "../src/lib/validation";

const secret = "synthetic-capture-cookie-secret-32-chars";
describe("private capture drafts", () => {
  it("seals a maximum-length URL, keeps it out of the ciphertext and binds it to its draft", () => {
    const id = randomUUID(),
      issued = Date.now();
    const draft = {
      id,
      operationId: randomUUID(),
      link: { url: `https://fixture-links.dev/${"a".repeat(2022)}` },
      issued,
      destination: "first",
    };
    const sealed = sealDraft(draft, secret);
    expect(sealed).not.toContain("fixture-links.dev");
    expect(openDraft(sealed, id, secret)).toEqual(draft);
    expect(openDraft(sealed, randomUUID(), secret)).toBeNull();
    expect(openDraft(sealed, id, "wrong-secret")).toBeNull();
    expect(openDraft(`${sealed.slice(0, -3)}abc`, id, secret)).toBeNull();
    expect(openDraft(sealed, id, secret, issued + 1800000)).toBeNull();
    expect(openDraft(sealed, id, secret, issued - 1)).toBeNull();
  });
  it("keeps every tag, the note and the new section of a large draft: the browser holds only a reference", () => {
    const id = randomUUID();
    const draft = {
      id,
      operationId: randomUUID(),
      link: {
        url: `https://fixture-links.dev/${"a".repeat(600)}`,
        tags: Array.from({ length: 8 }, (_, t) => `tag-${t}-${"b".repeat(70)}`),
        note: "Read the second part first.",
      },
      sectionId: randomUUID(),
      newSectionTitle: "Further reading",
      issued: Date.now(),
      destination: randomUUID(),
    };
    const opened = openDraft(sealDraft(draft, secret), id, secret);
    expect(opened).toEqual(draft);
    expect(opened?.newSectionTitle).toBe("Further reading");
    // Signed-out Start names its new collection.
    const named = {
      id,
      operationId: draft.operationId,
      link: draft.link,
      issued: draft.issued,
      destination: "first",
      collectionTitle: "Reading list",
      start: true as const,
    };
    expect(openDraft(sealDraft(named, secret), id, secret)).toEqual(named);
    expect(
      openDraft(sealDraft({ ...draft, newSectionTitle: "s".repeat(256) }, secret), id, secret),
    ).toBeNull();
    expect(parseTags(" video, , Beginner ,")).toEqual(["video", "Beginner"]);
    // Tags are capped at 8.
    expect(parseTags(Array.from({ length: 12 }, (_, t) => `t${t}`).join(","))).toHaveLength(8);
  });
  it("gives an address typed without its scheme https://, and leaves a scheme alone", () => {
    expect(withScheme("garden.org/beds")).toBe("https://garden.org/beds");
    expect(withScheme("http://garden.org")).toBe("http://garden.org");
    expect(withScheme("javascript:alert(1)")).toBe("javascript:alert(1)");
    expect(withScheme("")).toBe("");
    expect(captureUrl(withScheme("garden.org/beds"))).toBe("https://garden.org/beds");
    // A host with a port is not a scheme.
    expect(withScheme("garden.org:8080/beds")).toBe("https://garden.org:8080/beds");
    expect(withScheme("localhost:3000/x")).toBe("https://localhost:3000/x");
    expect(withScheme("garden.org:8080")).toBe("https://garden.org:8080");
    expect(withScheme("mailto:someone@garden.org")).toBe("mailto:someone@garden.org");
    expect(withScheme("https://garden.org:8080/")).toBe("https://garden.org:8080/");
  });
  it("makes the editor's tags as letters and digits of any script, other runs a hyphen", () => {
    expect(editorTag("Café")).toBe("café");
    expect(editorTag("#Bustani ya Mboga")).toBe("bustani-ya-mboga");
    expect(editorTag("日本 庭園")).toBe("日本-庭園");
    expect(editorTag("  --soil & compost!  ")).toBe("soil-compost");
    expect(editorTag("x".repeat(100))).toHaveLength(maxTagLength);
  });
  it("rejects executable schemes, credentials, controls and encoded overlong URLs", () => {
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,hello",
      "ftp://fixture-links.dev",
      "https://user:pass@example.com",
      "https://fixture-links.dev/\nfoo",
      `https://fixture-links.dev/${"é".repeat(500)}`,
    ])
      expect(captureUrl(url)).toBeNull();
    expect(captureUrl("https://fixture-links.dev/reading")).toBe(
      "https://fixture-links.dev/reading",
    );
  });
});
