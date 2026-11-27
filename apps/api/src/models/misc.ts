import { model, Schema, type InferSchemaType } from 'mongoose';
import { NOTIFICATION_TYPES, REPORT_CATEGORIES, REPORT_STATUSES } from '@krishilink/shared';

const notificationSchema = new Schema(
  {
    recipientUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    messageKey: { type: String, required: true },
    data: { type: Schema.Types.Mixed },
    relatedRequestId: { type: Schema.Types.ObjectId, ref: 'WorkRequest' },
    relatedBookingId: { type: Schema.Types.ObjectId, ref: 'Booking' },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);
notificationSchema.index({ recipientUserId: 1, createdAt: -1 });

export type NotificationDoc = InferSchemaType<typeof notificationSchema>;
export const Notification = model('Notification', notificationSchema);

const reportSchema = new Schema(
  {
    reporterUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    category: { type: String, enum: REPORT_CATEGORIES, required: true },
    description: { type: String, required: true },
    relatedRequestId: { type: Schema.Types.ObjectId, ref: 'WorkRequest' },
    status: { type: String, enum: REPORT_STATUSES, default: 'OPEN' },
    resolutionNote: { type: String },
    resolvedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
reportSchema.index({ status: 1, createdAt: -1 });

export type ReportDoc = InferSchemaType<typeof reportSchema>;
export const Report = model('Report', reportSchema);

const WRITE_OPERATIONS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findOneAndReplace',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const;

const auditEventSchema = new Schema(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true },
    httpRequestId: { type: String },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    // Always stored in UTC.
    createdAt: { type: Date, default: () => new Date(), immutable: true },
  },
  { versionKey: false },
);
auditEventSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditEventSchema.index({ createdAt: -1 });

// Audit events are append-only: reject every update and delete operation.
for (const operation of WRITE_OPERATIONS) {
  auditEventSchema.pre(operation, () => {
    throw new Error('Audit events are append-only');
  });
}
auditEventSchema.pre('save', function () {
  if (!this.isNew) throw new Error('Audit events are append-only');
});

export type AuditEventDoc = InferSchemaType<typeof auditEventSchema>;
export const AuditEvent = model('AuditEvent', auditEventSchema);
