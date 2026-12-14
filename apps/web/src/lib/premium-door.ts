import "server-only";
import { formPost } from "./form-server";

// Choosing Only people with access on the free plan is the Upgrade fake door: the API refuses it
// (`premium_required`), the interest is recorded, and the page says plans are coming. The setting
// stays as it was.
export const premiumNotice = "soon-private_collections";
export async function notePremiumInterest(request: Request) {
  await formPost(request, "/api/v1/interest", { feature: "private_collections" });
}
