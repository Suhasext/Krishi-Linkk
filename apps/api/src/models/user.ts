import { model, Schema, type InferSchemaType } from 'mongoose';
import { LOCALES, ROLES, USER_STATUSES } from '@krishilink/shared';

const userSchema = new Schema(
  {
    role: { type: String, enum: ROLES, required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String },
    preferredLanguage: { type: String, enum: LOCALES, default: 'kn-IN' },
    status: { type: String, enum: USER_STATUSES, default: 'ACTIVE' },
    isAdultConfirmed: { type: Boolean, default: false },
    adultConsentAt: { type: Date },
    termsVersion: { type: String },
    privacyConsentAt: { type: Date },
    deletionRequestedAt: { type: Date },
    isDemo: { type: Boolean, default: false },
    fixtureKey: { type: String },
  },
  { timestamps: true },
);
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);
userSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: 'string' } } },
);
userSchema.index(
  { fixtureKey: 1 },
  { unique: true, partialFilterExpression: { fixtureKey: { $type: 'string' } } },
);

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = model('User', userSchema);

const refreshTokenSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
  },
  { timestamps: true },
);
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = model('RefreshToken', refreshTokenSchema);
