import type { Visibility } from "@ntumie/types";
import request from "supertest";
import type { App } from "supertest/types";

// Changes a collection's read setting the way the client does: PATCH with the current version.
// A caller who can't read the collection sends version 1 and gets the refusal it expects.
export async function setVisibility(
  server: App,
  token: string,
  collectionId: string,
  visibility: Visibility,
  status = 200,
) {
  const current = await request(server)
    .get(`/api/v1/collections/${collectionId}`)
    .auth(token, { type: "bearer" });
  return request(server)
    .patch(`/api/v1/collections/${collectionId}`)
    .auth(token, { type: "bearer" })
    .send({ visibility, version: current.status === 200 ? current.body.data.version : 1 })
    .expect(status);
}
