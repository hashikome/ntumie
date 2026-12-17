import { randomUUID } from "node:crypto";
import { maxReasonLength, type OperationAction } from "@ntumie/types";
import { NativeForm } from "./native-form";

const restrictive = (action: OperationAction) =>
  ["collection.hold", "collection.restrict_access"].includes(action);

// The fields every operation submits. The required reason, in the team member's words, plus a
// clearly labelled button is the deliberate step; there is no extra confirmation box.
function OperationFields({
  action,
  targetId,
  version,
  label,
}: {
  action: OperationAction;
  targetId: string;
  version: number;
  label: string;
}) {
  const field = `${action}-reason`;
  return (
    <>
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="targetId" value={targetId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="operationId" value={randomUUID()} />
      <label htmlFor={field}>Reason</label>
      <textarea id={field} name="reason" rows={3} required maxLength={maxReasonLength} />
      <button type="submit" className={`button ${restrictive(action) ? "danger" : ""}`}>
        {label}
      </button>
    </>
  );
}

// A full section on an account or collection page.
export function OperationForm({
  action,
  targetId,
  version,
  label,
  consequence,
}: {
  action: OperationAction;
  targetId: string;
  version: number;
  label: string;
  consequence: string;
}) {
  return (
    <section className="operation-section">
      <h2>{label}</h2>
      <p>{consequence}</p>
      <NativeForm action="/forms/operation">
        <OperationFields action={action} targetId={targetId} version={version} label={label} />
      </NativeForm>
    </section>
  );
}
