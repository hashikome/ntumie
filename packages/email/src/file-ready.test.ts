import { describe, expect, it } from "bun:test";
import { renderFileReady } from "./file-ready.js";

const base = {
  downloadUrl: "https://ntumie.link/exports/0194f2c0-0000-7000-8000-000000000001",
  until: "30 December 2026",
  recipient: "amina@example.org",
  supportUrl: "https://ntumie.link/help/contact",
};

describe("file ready email", () => {
  it("says what the export holds, where to download it and until when", async () => {
    const mail = await renderFileReady({
      ...base,
      kind: "export",
      what: "All collections (5), as an Excel workbook",
    });
    expect(mail.subject).toBe("Your export is ready");
    for (const part of [
      "Your export is ready to download: All collections (5), as an Excel workbook.",
      `Download: ${base.downloadUrl}`,
      "It works until 30 December 2026, only for you: you sign in to download it.",
      "Sent to amina@example.org because you asked for an export on Ntumie.",
      "Didn't ask for it? You can ignore this email; the file is deleted after 7 days.",
    ])
      expect(mail.text).toContain(part);
    expect(mail.html).toContain(base.downloadUrl);
  });

  it("says a copy of the person's data is ready", async () => {
    const mail = await renderFileReady({ ...base, kind: "data" });
    expect(mail.subject).toBe("Your data is ready to download");
    expect(mail.text).toContain("A copy of everything that's yours on Ntumie is ready");
    expect(mail.text).toContain("because you asked for a copy of your data on Ntumie.");
  });

  it("refuses a link that isn't http(s)", async () => {
    await expect(
      renderFileReady({ ...base, kind: "data", downloadUrl: "javascript:alert(1)" }),
    ).rejects.toThrow();
  });
});
