import { model, Schema, type InferSchemaType } from 'mongoose';
import { REQUEST_KINDS, REQUEST_STATUSES, WAGE_UNITS } from '@krishilink/shared';

const locationSchema = new Schema(
  {
    district: { type: String },
    taluk: { type: String },
    village: { type: String },
    lat: { type: Number },
    lng: { type: Number },
  },
  { _id: false },
);

const workRequestSchema = new Schema(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    coordinatorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    kind: { type: String, enum: REQUEST_KINDS, default: 'INDIVIDUAL' },
    status: { type: String, enum: REQUEST_STATUSES, default: 'DRAFT' },
    cropId: { type: String },
    taskId: { type: String },
    title: { type: String, required: true },
    description: { type: String },
    startDate: { type: String },
    endDate: { type: String },
    startTime: { type: String },
    endTime: { type: String },
    timezone: { type: String, default: 'Asia/Kolkata' },
    interval: {
      type: new Schema({ start: { type: Date }, end: { type: Date } }, { _id: false }),
      default: undefined,
    },
    location: { type: locationSchema, default: undefined },
    searchRadiusKm: { type: Number },
    headcountRequired: { type: Number },
    wage: {
      type: new Schema(
        {
          amount: { type: Number },
          currency: { type: String, default: 'INR' },
          unit: { type: String, enum: WAGE_UNITS },
        },
        { _id: false },
      ),
      default: undefined,
    },
    siteNotes: { type: String },
    safetyNotes: { type: String },
    filledCount: { type: Number, default: 0, min: 0 },
    version: { type: Number, default: 0 },
    fixtureKey: { type: String },
  },
  { timestamps: true },
);
workRequestSchema.index({ status: 1, cropId: 1, taskId: 1 });
workRequestSchema.index({ ownerUserId: 1, status: 1 });
workRequestSchema.index({ coordinatorUserId: 1 });
workRequestSchema.index(
  { fixtureKey: 1 },
  { unique: true, partialFilterExpression: { fixtureKey: { $type: 'string' } } },
);

export type WorkRequestDoc = InferSchemaType<typeof workRequestSchema>;
export const WorkRequest = model('WorkRequest', workRequestSchema);
