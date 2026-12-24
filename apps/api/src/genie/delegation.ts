import { randomBytes } from "node:crypto";
import { digest } from "../safety.js";
import { User } from "../models.js";
import type { Identity } from "../ownership.js";

// Only the server's loopback MCP endpoint can resolve a turn grant.
type Grant = {
  userId: string;
  sessionHash: string;
  signal: AbortSignal;
  budgetRevision?: number;
};
const grants = new Map<string, Grant>();
export function delegate(
  user: Identity,
  sessionHash: string,
  signal: AbortSignal,
  budgetRevision?: number,
) {
  const token = randomBytes(32).toString("base64url");
  const key = digest(token);
  grants.set(key, {
    userId: user._id.toString(),
    sessionHash,
    signal,
    budgetRevision,
  });
  const revoke = () => grants.delete(key);
  signal.addEventListener("abort", revoke, { once: true });
  return { token, revoke };
}
export async function resolveGrant(header?: string) {
  const token = /^Bearer ([\w-]{43})$/.exec(header ?? "")?.[1];
  const grant = token && grants.get(digest(token));
  if (!grant || grant.signal.aborted) return;
  const user = await User.findOne({
    _id: grant.userId,
    sessionHash: grant.sessionHash,
    sessionExpiresAt: { $gt: new Date() },
  });
  if (user) {
    user.$locals.budgetRevision = grant.budgetRevision;
    return { user, signal: grant.signal };
  }
}
