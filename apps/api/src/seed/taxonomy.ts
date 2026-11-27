import { TAXONOMY_KEYS, TAXONOMY_KINDS } from '@krishilink/shared';
import { Taxonomy } from '../models/taxonomy';

/** Idempotent: rows are upserted by (kind, key), so reruns never create duplicates. */
export async function seedTaxonomy(): Promise<number> {
  await Taxonomy.syncIndexes();
  const operations = TAXONOMY_KINDS.flatMap((kind) =>
    TAXONOMY_KEYS[kind].map((key) => ({
      updateOne: {
        filter: { kind, key },
        update: { $setOnInsert: { kind, key, active: true } },
        upsert: true,
      },
    })),
  );
  await Taxonomy.bulkWrite(operations);
  return operations.length;
}
