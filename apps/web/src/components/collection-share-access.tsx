import { webServerConfig } from "@ntumie/config/web-server";
import type { Collection, CollectionShareView } from "@ntumie/types";
import { permalink } from "../lib/http";
import { readSettings, visibilityOrder } from "../lib/read-settings";
import { serverRead } from "../lib/server-api";
import { CollectionOperationForm } from "./collection-operation-form";

export async function CollectionShareAccess({ id, returnTo }: { id: string; returnTo: string }) {
  const result = await serverRead<Collection>(`/api/v1/collections/${id}`);
  if (!result.ok) return <p>Access details are unavailable. Reload to try again.</p>;
  const c = result.data;
  if (!c.capabilities?.canManage) return null;
  const shares = await serverRead<CollectionShareView[]>(`/api/v1/collections/${id}/shares`);
  return (
    <>
      <h2>People with access</h2>
      {shares?.ok ? (
        <ul className="plain-list">
          {shares.data.map((s) => (
            <li key={s.userId}>
              {s.displayName}
              {s.email ? ` (${s.email})` : ""} ·{" "}
              {s.role === "contributor" ? "Contributor" : "Viewer"}
              <CollectionOperationForm
                title={c.title}
                returnTo={returnTo}
                id={id}
                action="revoke"
                userId={s.userId}
                label={`Remove access for ${s.displayName}`}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p>Access details are unavailable. Reload to try again.</p>
      )}
      {!c.restriction && (
        <CollectionOperationForm
          returnTo={returnTo}
          id={id}
          title={c.title}
          action="grant"
          label="Grant access"
        >
          <label>
            Email
            <input type="email" name="email" required maxLength={255} />
          </label>
          <label>
            Access
            <select name="role" defaultValue="viewer">
              <option value="viewer">Can view</option>
              <option value="contributor">Can contribute</option>
            </select>
          </label>
        </CollectionOperationForm>
      )}
      <h2>General access</h2>
      <CollectionOperationForm
        title={c.title}
        returnTo={returnTo}
        id={id}
        action="set_visibility"
        label="Save"
      >
        <input type="hidden" name="version" value={c.version} />
        <label>
          Who can read it
          <select name="visibility" defaultValue={c.visibility}>
            {visibilityOrder.map((setting) => (
              <option key={setting} value={setting}>
                {readSettings[setting].label}
              </option>
            ))}
          </select>
        </label>
      </CollectionOperationForm>
      <p className="field-help">{readSettings[c.visibility].line}</p>
      {c.visibility === "link" && c.linkKey && (
        <>
          <p>
            Anyone with this link can read it:{" "}
            <code>{`${webServerConfig().publicOrigin}${permalink(id, c.linkKey)}`}</code>
          </p>
          {!c.restriction && (
            <CollectionOperationForm
              title={c.title}
              returnTo={returnTo}
              id={id}
              action="reset_link"
              label="Reset link"
            />
          )}
        </>
      )}
    </>
  );
}
