/**
 * A team reason reads "Spam: 14 public collections…": the short reason goes on the Status line, the
 * rest in its own Reason details row. A reason without ": " stays whole on the Status line.
 */
export function reasonParts(reason: string): [string, string] {
  const at = reason.indexOf(": ");
  return at > 0 ? [reason.slice(0, at), reason.slice(at + 2)] : [reason, ""];
}
