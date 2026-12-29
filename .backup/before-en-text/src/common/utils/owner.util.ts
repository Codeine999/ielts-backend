import { ForbiddenException } from '../exceptions/http.exception';
import type { RequestActor } from '../guards/auth.guard';

/** The columns every record owned by a user or a guest carries. */
export interface OwnedRecord {
  userId: string | null;
  guestSessionId: string | null;
}

/** Prisma filter for "belongs to whoever is calling". */
export const ownerWhere = (actor: RequestActor) =>
  actor.type === 'user' ? { userId: actor.userId } : { guestSessionId: actor.guestSessionId };

/** Columns to store on a new record. */
export const ownerData = (actor: RequestActor): OwnedRecord => ({
  userId: actor.userId,
  guestSessionId: actor.guestSessionId,
});

export function assertOwner(record: OwnedRecord, actor: RequestActor, what = 'attempt') {
  const owns =
    actor.type === 'user' ? record.userId === actor.userId : record.guestSessionId === actor.guestSessionId;
  if (!owns) throw new ForbiddenException(`You do not have access to this ${what}`);
}
