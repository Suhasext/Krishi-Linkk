import type { ClientSession, Types } from 'mongoose';
import type { MessageKey, NotificationType } from '@krishilink/shared';
import { AuditEvent, Notification } from '../models/misc';

interface AuditInput {
  actorUserId?: Types.ObjectId | string | null;
  action: string;
  entityType: string;
  entityId: Types.ObjectId | string;
  httpRequestId?: string;
  before?: unknown;
  after?: unknown;
}

/** Appends an audit event (UTC timestamp). Pass the session to write inside a transaction. */
export async function recordAudit(input: AuditInput, session?: ClientSession): Promise<void> {
  await AuditEvent.create(
    [
      {
        actorUserId: input.actorUserId ?? undefined,
        action: input.action,
        entityType: input.entityType,
        entityId: String(input.entityId),
        httpRequestId: input.httpRequestId,
        before: input.before,
        after: input.after,
      },
    ],
    { session },
  );
}

interface NotifyInput {
  recipientUserId: Types.ObjectId | string;
  type: NotificationType;
  messageKey: MessageKey;
  data?: Record<string, string | number>;
  relatedRequestId?: Types.ObjectId | string;
  relatedBookingId?: Types.ObjectId | string;
}

/** Creates an in-app notification record. No SMS, WhatsApp or push. */
export async function notify(input: NotifyInput, session?: ClientSession): Promise<void> {
  await Notification.create(
    [
      {
        recipientUserId: input.recipientUserId,
        type: input.type,
        messageKey: input.messageKey,
        data: input.data,
        relatedRequestId: input.relatedRequestId,
        relatedBookingId: input.relatedBookingId,
      },
    ],
    { session },
  );
}
