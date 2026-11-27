import { Router } from 'express';
import { PLACES, type DistrictKey } from '@krishilink/shared';
import { handler } from '../auth/middleware';
import { successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { Taxonomy } from '../models/taxonomy';

export function createTaxonomiesRouter(): Router {
  const router = Router();

  // Public: taxonomy holds only crop, task and district keys plus named places (no coordinates).
  router.get(
    '/',
    handler(async (_req, res) => {
      const entries = await Taxonomy.find({ active: true }).sort({ key: 1 });
      const keysOf = (kind: 'CROP' | 'TASK' | 'DISTRICT') =>
        entries.filter((entry) => entry.kind === kind).map((entry) => entry.key);
      const districts = keysOf('DISTRICT');
      res.json(
        successEnvelope(
          {
            crops: keysOf('CROP'),
            tasks: keysOf('TASK'),
            districts,
            places: PLACES.filter((place) => districts.includes(place.district as DistrictKey)).map(
              (place) => ({ key: place.key, district: place.district }),
            ),
          },
          getRequestId(res),
        ),
      );
    }),
  );

  return router;
}
