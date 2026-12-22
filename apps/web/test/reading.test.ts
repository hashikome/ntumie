import { describe, expect, it } from "bun:test";
import { notePage, viewSource } from "../src/lib/reading";

const at = (address: string) => {
  const url = new URL(address, "https://ntumie.invalid");
  return { pathname: url.pathname, search: url.search };
};

// Each case moves from one in-app page to a collection, as the trail sees it.
const from = (previous: string, here = "/c/one") => {
  notePage(previous);
  notePage(here);
  return viewSource(at(here));
};

describe("viewSource", () => {
  it("names where an in-app reader came from, by category", () => {
    expect(from("/discover?tab=newest")).toBe("discover");
    expect(from("/discover?q=compost")).toBe("search");
    expect(from("/h/9f1c/search?q=beds")).toBe("search");
    expect(from("/h/9f1c")).toBe("hub");
    expect(from("/@amina")).toBe("hub");
    expect(from("/home")).toBe("other");
  });

  it("works whichever of the trail and the view notices the page first", () => {
    notePage("/@amina");
    expect(viewSource(at("/c/two"))).toBe("hub");
  });

  it("counts a shared link as shared, and a first page as from elsewhere", () => {
    expect(from("/discover", "/c/three?via=whatsapp")).toBe("shared");
    notePage("/c/four");
    notePage("/c/four");
    expect(viewSource(at("/c/four"))).toBe("other");
  });
});
