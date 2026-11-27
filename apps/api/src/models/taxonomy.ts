import { model, Schema, type InferSchemaType } from 'mongoose';
import { TAXONOMY_KINDS } from '@krishilink/shared';

const taxonomySchema = new Schema(
  {
    kind: { type: String, enum: TAXONOMY_KINDS, required: true },
    key: { type: String, required: true, trim: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
taxonomySchema.index({ kind: 1, key: 1 }, { unique: true });

export type TaxonomyDoc = InferSchemaType<typeof taxonomySchema>;
export const Taxonomy = model('Taxonomy', taxonomySchema);
