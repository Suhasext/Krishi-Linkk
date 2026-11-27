import { model, Schema, type InferSchemaType } from 'mongoose';
import {
  CONTACT_METHODS,
  LANGUAGE_CODES,
  PROFICIENCIES,
  TRANSPORTS,
  WAGE_UNITS,
} from '@krishilink/shared';

const placeSchema = new Schema(
  {
    district: { type: String },
    taluk: { type: String },
    village: { type: String },
    lat: { type: Number },
    lng: { type: Number },
  },
  { _id: false },
);

const workerProfileSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    skills: [
      new Schema(
        {
          cropId: { type: String, required: true },
          taskId: { type: String, required: true },
          proficiency: { type: String, enum: PROFICIENCIES, required: true },
        },
        { _id: false },
      ),
    ],
    // Home coordinates are private. They are never serialized into any API response.
    homeArea: { type: placeSchema, default: undefined },
    searchRadiusKm: { type: Number, required: true, default: 15 },
    languages: [{ type: String, enum: LANGUAGE_CODES }],
    availability: [
      new Schema(
        {
          startDate: { type: String, required: true },
          endDate: { type: String, required: true },
          startTime: { type: String, required: true },
          endTime: { type: String, required: true },
        },
        { _id: false },
      ),
    ],
    wagePreference: {
      type: new Schema(
        { amount: { type: Number }, unit: { type: String, enum: WAGE_UNITS } },
        { _id: false },
      ),
      default: undefined,
    },
    transport: { type: String, enum: TRANSPORTS, default: 'NONE' },
    profileComplete: { type: Boolean, default: false },
    safetyAcknowledgedAt: { type: Date },
    // Incremented inside booking transactions so two concurrent bookings for one worker conflict.
    bookingSeq: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export type WorkerProfileDoc = InferSchemaType<typeof workerProfileSchema>;
export const WorkerProfile = model('WorkerProfile', workerProfileSchema);

const farmProfileSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    farmName: { type: String },
    crops: [{ type: String }],
    location: { type: placeSchema, default: undefined },
    searchRadiusKm: { type: Number, required: true, default: 15 },
    preferredContact: { type: String, enum: CONTACT_METHODS, default: 'IN_APP' },
  },
  { timestamps: true },
);
export type FarmProfileDoc = InferSchemaType<typeof farmProfileSchema>;
export const FarmProfile = model('FarmProfile', farmProfileSchema);

const coordinatorProfileSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    organizationName: { type: String },
    baseLocation: { type: placeSchema, default: undefined },
    searchRadiusKm: { type: Number, required: true, default: 15 },
  },
  { timestamps: true },
);
export type CoordinatorProfileDoc = InferSchemaType<typeof coordinatorProfileSchema>;
export const CoordinatorProfile = model('CoordinatorProfile', coordinatorProfileSchema);
