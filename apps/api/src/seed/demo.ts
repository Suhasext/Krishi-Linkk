import type { Types } from 'mongoose';
import { PLACES, findPlace, toLocalDate, toWorkInterval, type PlaceKey } from '@krishilink/shared';
import { hashPassword } from '../auth/password';
import type { AppConfig } from '../config';
import { pointNorthOf, type GeoPoint } from '../matching/geo';
import { Application, Booking, GroupAssignment } from '../models/booking';
import { CoordinatorProfile, FarmProfile, WorkerProfile } from '../models/profiles';
import { User } from '../models/user';
import { WorkRequest } from '../models/work-request';

/* Demo credentials live only in this seed script. All names and numbers are fictional. */
const DEMO_PASSWORD = 'DemoPass123!';
const DOMAIN = 'krishilink.local';

type FixtureUser = {
  key: string;
  role: 'FARMER' | 'WORKER' | 'COORDINATOR' | 'ADMIN';
  name: string;
  email: string;
};

const FARMER_DEMO: FixtureUser = {
  key: 'farmer-demo',
  role: 'FARMER',
  name: 'Ramesh Gowda (demo)',
  email: `farmer.demo@${DOMAIN}`,
};
const FARMER_MANDYA: FixtureUser = {
  key: 'farmer-mandya',
  role: 'FARMER',
  name: 'Lakshmi Devi (demo)',
  email: `farmer.mandya@${DOMAIN}`,
};
const COORDINATOR: FixtureUser = {
  key: 'coordinator-demo',
  role: 'COORDINATOR',
  name: 'Suresh Naik (demo)',
  email: `coordinator.demo@${DOMAIN}`,
};
const ADMIN: FixtureUser = {
  key: 'admin-demo',
  role: 'ADMIN',
  name: 'Demo Admin',
  email: `admin.demo@${DOMAIN}`,
};

interface WorkerFixture extends FixtureUser {
  point: GeoPoint;
  radiusKm: number;
  skills: {
    cropId: string;
    taskId: string;
    proficiency: 'BEGINNER' | 'INTERMEDIATE' | 'EXPERIENCED';
  }[];
  languages: ('kn' | 'en' | 'hi' | 'te' | 'ta')[];
  place: PlaceKey;
  wage: { amount: number; unit: 'PER_DAY' } | null;
}

function mudigere(): GeoPoint {
  const place = findPlace('mudigere');
  if (!place) throw new Error('mudigere place missing');
  return { lat: place.lat, lng: place.lng };
}
function townPoint(key: PlaceKey): GeoPoint {
  const place = PLACES.find((entry) => entry.key === key);
  if (!place) throw new Error(`place ${key} missing`);
  return { lat: place.lat, lng: place.lng };
}

const coffeePicking = (proficiency: 'BEGINNER' | 'INTERMEDIATE' | 'EXPERIENCED') => ({
  cropId: 'coffee',
  taskId: 'picking',
  proficiency,
});
const coffeeSorting = (proficiency: 'BEGINNER' | 'INTERMEDIATE' | 'EXPERIENCED') => ({
  cropId: 'coffee',
  taskId: 'sorting',
  proficiency,
});

const workerFixtures = (): WorkerFixture[] => {
  const base = mudigere();
  const chik = townPoint('chikkamagaluru');
  const w = (
    key: string,
    name: string,
    point: GeoPoint,
    place: PlaceKey,
    extra: Partial<WorkerFixture> = {},
  ): WorkerFixture => ({
    key,
    role: 'WORKER',
    name: `${name} (demo)`,
    email: `${key}@${DOMAIN}`,
    point,
    place,
    radiusKm: 15,
    skills: [coffeePicking('EXPERIENCED')],
    languages: ['kn'],
    wage: { amount: 600, unit: 'PER_DAY' },
    ...extra,
  });
  return [
    // Four varied workers for the demo walkthrough.
    w('worker.demo', 'Manjula', pointNorthOf(base, 5), 'mudigere', {
      skills: [coffeePicking('EXPERIENCED'), coffeeSorting('INTERMEDIATE')],
      languages: ['kn', 'en'],
    }),
    w('worker.overlap', 'Basavaraj', pointNorthOf(base, 24), 'chikkamagaluru', {
      radiusKm: 40,
      skills: [coffeePicking('INTERMEDIATE'), coffeeSorting('EXPERIENCED')],
    }),
    // Nearby-search fixtures around the Mudigere coffee request.
    w('worker.near14', 'Kavitha', pointNorthOf(base, 14), 'mudigere', {
      skills: [coffeePicking('INTERMEDIATE')],
    }),
    w('worker.far16', 'Mahesh', pointNorthOf(base, 16), 'koppa', {
      skills: [coffeePicking('BEGINNER')],
      wage: null,
    }),
    w('worker.wide25', 'Shobha', pointNorthOf(base, 20), 'koppa', {
      radiusKm: 25,
      languages: ['kn', 'hi'],
    }),
    // Crew already confirmed on the coffee request.
    w('crew.one', 'Anitha', pointNorthOf(base, 3), 'mudigere', {
      skills: [coffeePicking('EXPERIENCED'), coffeeSorting('BEGINNER')],
    }),
    w('crew.two', 'Prakash', pointNorthOf(base, 6), 'mudigere'),
    w('crew.three', 'Savitha', pointNorthOf(base, 9), 'mudigere'),
    // Coordinator roster (with Basavaraj and Anitha, making six).
    w('roster.two', 'Geetha', pointNorthOf(chik, 4), 'chikkamagaluru', {
      skills: [coffeeSorting('EXPERIENCED')],
    }),
    w('roster.three', 'Nagaraj', pointNorthOf(chik, 6), 'chikkamagaluru', {
      skills: [coffeeSorting('INTERMEDIATE')],
    }),
    w('roster.four', 'Rekha', pointNorthOf(chik, 8), 'kadur', {
      skills: [coffeeSorting('BEGINNER')],
    }),
    w('roster.five', 'Venkatesh', pointNorthOf(chik, 10), 'chikkamagaluru', {
      skills: [coffeeSorting('INTERMEDIATE')],
    }),
  ];
};

interface SeedDates {
  coffeeStart: string;
  coffeeEnd: string;
  paddyStart: string;
  paddyEnd: string;
  arecaStart: string;
  arecaEnd: string;
  historyStart: string;
  historyEnd: string;
  availabilityEnd: string;
}

function datesFrom(now: Date): SeedDates {
  const shift = (days: number) => toLocalDate(new Date(now.getTime() + days * 24 * 60 * 60 * 1000));
  return {
    coffeeStart: shift(14),
    coffeeEnd: shift(16),
    paddyStart: shift(10),
    paddyEnd: shift(12),
    arecaStart: shift(20),
    arecaEnd: shift(22),
    historyStart: shift(-40),
    historyEnd: shift(-39),
    availabilityEnd: shift(730),
  };
}

export interface DemoSeedResult {
  users: number;
  requests: number;
  bookings: number;
  assignments: number;
}

export async function seedDemo(config: AppConfig, now: Date = new Date()): Promise<DemoSeedResult> {
  const passwordHash = await hashPassword(DEMO_PASSWORD, config.bcryptCost);
  const dates = datesFrom(now);
  const ids = new Map<string, Types.ObjectId>();

  async function ensureUser(
    fixture: FixtureUser,
    locale: 'kn-IN' | 'en-IN' = 'kn-IN',
  ): Promise<Types.ObjectId> {
    const adult =
      fixture.role === 'WORKER' || fixture.role === 'COORDINATOR' || fixture.role === 'ADMIN';
    const user = await User.findOneAndUpdate(
      { fixtureKey: fixture.key },
      {
        $setOnInsert: {
          fixtureKey: fixture.key,
          role: fixture.role,
          name: fixture.name,
          email: fixture.email,
          passwordHash,
          preferredLanguage: locale,
          status: 'ACTIVE',
          isAdultConfirmed: adult,
          adultConsentAt: adult ? now : undefined,
          termsVersion: 'demo',
          privacyConsentAt: now,
          isDemo: true,
        },
      },
      { upsert: true, new: true },
    );
    ids.set(fixture.key, user._id);
    return user._id;
  }

  const place = (key: PlaceKey, point?: GeoPoint, village?: string) => {
    const found = findPlace(key);
    if (!found) throw new Error(`place ${key} missing`);
    return {
      district: found.district,
      taluk: found.key,
      village,
      lat: point?.lat ?? found.lat,
      lng: point?.lng ?? found.lng,
    };
  };

  /* Accounts */
  const farmerId = await ensureUser(FARMER_DEMO);
  const mandyaFarmerId = await ensureUser(FARMER_MANDYA);
  const coordinatorId = await ensureUser(COORDINATOR);
  await ensureUser(ADMIN, 'en-IN');

  await FarmProfile.updateOne(
    { userId: farmerId },
    {
      $setOnInsert: {
        farmName: 'Gowda Coffee Estate (demo)',
        crops: ['coffee', 'ragi', 'arecanut'],
        location: place('mudigere', mudigere(), 'Demo village'),
        searchRadiusKm: config.defaultSearchRadiusKm,
        preferredContact: 'IN_APP',
      },
    },
    { upsert: true },
  );
  await FarmProfile.updateOne(
    { userId: mandyaFarmerId },
    {
      $setOnInsert: {
        farmName: 'Devi Paddy Farm (demo)',
        crops: ['paddy', 'sugarcane'],
        location: place('mandyaTown'),
        searchRadiusKm: config.defaultSearchRadiusKm,
        preferredContact: 'IN_APP',
      },
    },
    { upsert: true },
  );
  await CoordinatorProfile.updateOne(
    { userId: coordinatorId },
    {
      $setOnInsert: {
        organizationName: 'Malnad Labour Group (demo)',
        baseLocation: place('chikkamagaluru'),
        searchRadiusKm: config.defaultSearchRadiusKm,
      },
    },
    { upsert: true },
  );

  const workers = workerFixtures();
  for (const worker of workers) {
    const userId = await ensureUser(worker);
    await WorkerProfile.updateOne(
      { userId },
      {
        $setOnInsert: {
          skills: worker.skills,
          homeArea: place(worker.place, worker.point, 'Demo village'),
          searchRadiusKm: worker.radiusKm,
          languages: worker.languages,
          availability: [
            {
              startDate: dates.historyStart,
              endDate: dates.availabilityEnd,
              startTime: '06:00',
              endTime: '18:00',
            },
          ],
          wagePreference: worker.wage ?? undefined,
          transport: 'OWN',
          profileComplete: true,
          safetyAcknowledgedAt: now,
        },
      },
      { upsert: true },
    );
  }
  const workerId = (key: string): Types.ObjectId => {
    const id = ids.get(key);
    if (!id) throw new Error(`fixture ${key} missing`);
    return id;
  };

  /* Requests */
  type RequestSeed = {
    key: string;
    owner: Types.ObjectId;
    group?: boolean;
    status: 'PUBLISHED' | 'PAUSED' | 'COMPLETED';
    title: string;
    description: string;
    cropId: string;
    taskId: string;
    placeKey: PlaceKey;
    point?: GeoPoint;
    start: string;
    end: string;
    startTime: string;
    endTime: string;
    headcount: number;
    filled: number;
    wage: { amount: number; unit: 'PER_DAY' };
    siteNotes: string;
    safetyNotes: string;
  };

  const requestSeeds: RequestSeed[] = [
    {
      key: 'request-coffee-picking-mudigere',
      owner: farmerId,
      status: 'PUBLISHED',
      title: 'Coffee picking - Mudigere',
      description: 'Hand picking of ripe coffee cherries across the estate.',
      cropId: 'coffee',
      taskId: 'picking',
      placeKey: 'mudigere',
      point: mudigere(),
      start: dates.coffeeStart,
      end: dates.coffeeEnd,
      startTime: '08:00',
      endTime: '16:00',
      headcount: 8,
      filled: 3,
      wage: { amount: 650, unit: 'PER_DAY' },
      siteNotes: 'Meet at the estate gate. Lunch and drinking water are provided. Bring a hat.',
      safetyNotes:
        'Wear closed shoes. Watch for snakes in the shade and for slippery slopes after rain.',
    },
    {
      key: 'request-paddy-transplanting-mandya',
      owner: mandyaFarmerId,
      status: 'PUBLISHED',
      title: 'Paddy transplanting - Mandya',
      description: 'Transplanting paddy seedlings in irrigated fields.',
      cropId: 'paddy',
      taskId: 'transplanting',
      placeKey: 'mandyaTown',
      start: dates.paddyStart,
      end: dates.paddyEnd,
      startTime: '07:00',
      endTime: '15:00',
      headcount: 12,
      filled: 0,
      wage: { amount: 700, unit: 'PER_DAY' },
      siteNotes: 'Fields are 10 minutes from the main road. Tea and snacks are provided.',
      safetyNotes: 'Work in standing water. Wear waterproof footwear and take breaks in the shade.',
    },
    {
      key: 'request-arecanut-maintenance-koppa',
      owner: farmerId,
      status: 'PAUSED',
      title: 'Arecanut maintenance - Koppa',
      description: 'Clearing and tying work in the arecanut garden.',
      cropId: 'arecanut',
      taskId: 'estateMaintenance',
      placeKey: 'koppa',
      start: dates.arecaStart,
      end: dates.arecaEnd,
      startTime: '08:00',
      endTime: '16:00',
      headcount: 5,
      filled: 0,
      wage: { amount: 600, unit: 'PER_DAY' },
      siteNotes: 'Paused until the weather clears. Details will be confirmed.',
      safetyNotes: 'Work at height is not required. Use gloves when handling tools.',
    },
    {
      key: 'request-coffee-sorting-group-chikkamagaluru',
      owner: coordinatorId,
      group: true,
      status: 'PUBLISHED',
      title: 'Coffee sorting group - Chikkamagaluru',
      description: 'Sorting and grading of picked coffee at a curing works.',
      cropId: 'coffee',
      taskId: 'sorting',
      placeKey: 'chikkamagaluru',
      start: dates.coffeeStart,
      end: dates.coffeeEnd,
      startTime: '09:00',
      endTime: '17:00',
      headcount: 6,
      filled: 1,
      wage: { amount: 550, unit: 'PER_DAY' },
      siteNotes: 'Indoor work at the curing works. Meet the supervisor at the main hall.',
      safetyNotes: 'Wear a dust mask. Keep walkways clear of sacks.',
    },
    {
      key: 'request-ragi-weeding-history',
      owner: farmerId,
      status: 'COMPLETED',
      title: 'Ragi weeding (completed)',
      description: 'Weeding of the ragi plots. This job is finished.',
      cropId: 'ragi',
      taskId: 'weeding',
      placeKey: 'hassan',
      start: dates.historyStart,
      end: dates.historyEnd,
      startTime: '08:00',
      endTime: '14:00',
      headcount: 2,
      filled: 2,
      wage: { amount: 500, unit: 'PER_DAY' },
      siteNotes: 'Completed history item for the demo.',
      safetyNotes: 'Drink water regularly and rest in the shade.',
    },
  ];

  const requestIds = new Map<string, Types.ObjectId>();
  for (const seed of requestSeeds) {
    const interval = toWorkInterval({
      startDate: seed.start,
      endDate: seed.end,
      startTime: seed.startTime,
      endTime: seed.endTime,
    });
    const request = await WorkRequest.findOneAndUpdate(
      { fixtureKey: seed.key },
      {
        $setOnInsert: {
          fixtureKey: seed.key,
          ownerUserId: seed.owner,
          coordinatorUserId: seed.group ? seed.owner : undefined,
          kind: seed.group ? 'GROUP' : 'INDIVIDUAL',
          status: seed.status,
          cropId: seed.cropId,
          taskId: seed.taskId,
          title: seed.title,
          description: seed.description,
          startDate: seed.start,
          endDate: seed.end,
          startTime: seed.startTime,
          endTime: seed.endTime,
          timezone: config.timezone,
          interval,
          location: place(
            seed.placeKey,
            seed.point,
            seed.key.includes('mudigere') ? 'Demo village' : undefined,
          ),
          headcountRequired: seed.headcount,
          filledCount: seed.filled,
          version: seed.filled,
          wage: { amount: seed.wage.amount, currency: 'INR', unit: seed.wage.unit },
          siteNotes: seed.siteNotes,
          safetyNotes: seed.safetyNotes,
        },
      },
      { upsert: true, new: true },
    );
    requestIds.set(seed.key, request._id);
  }

  const requestId = (key: string): Types.ObjectId => {
    const id = requestIds.get(key);
    if (!id) throw new Error(`request ${key} missing`);
    return id;
  };

  /* Bookings (with their accepted applications) */
  async function ensureBooking(options: {
    key: string;
    requestKey: string;
    worker: Types.ObjectId;
    confirmedBy: Types.ObjectId;
    status: 'CONFIRMED' | 'COMPLETED';
  }): Promise<Types.ObjectId> {
    const request = await WorkRequest.findById(requestId(options.requestKey));
    if (!request || !request.interval?.start || !request.interval.end)
      throw new Error('request incomplete');
    const application = await Application.findOneAndUpdate(
      { requestId: request._id, workerUserId: options.worker },
      {
        $setOnInsert: {
          source: request.kind === 'GROUP' ? 'COORDINATOR_PROPOSED' : 'WORKER_APPLIED',
          status: 'ACCEPTED',
          respondedAt: now,
        },
      },
      { upsert: true, new: true },
    );
    const booking = await Booking.findOneAndUpdate(
      { fixtureKey: options.key },
      {
        $setOnInsert: {
          fixtureKey: options.key,
          requestId: request._id,
          workerUserId: options.worker,
          applicationId: application._id,
          confirmedByUserId: options.confirmedBy,
          status: options.status,
          idempotencyKey: `seed-${options.key}`,
          interval: { start: request.interval.start, end: request.interval.end },
          snapshot: {
            title: request.title,
            cropId: request.cropId,
            taskId: request.taskId,
            startDate: request.startDate,
            endDate: request.endDate,
            startTime: request.startTime,
            endTime: request.endTime,
            location: {
              district: request.location?.district,
              taluk: request.location?.taluk,
              village: request.location?.village,
            },
            wage: {
              amount: request.wage?.amount,
              currency: request.wage?.currency,
              unit: request.wage?.unit,
            },
          },
        },
      },
      { upsert: true, new: true },
    );
    return booking._id;
  }

  const coffee = 'request-coffee-picking-mudigere';
  const sorting = 'request-coffee-sorting-group-chikkamagaluru';
  const history = 'request-ragi-weeding-history';

  for (const crew of ['crew.one', 'crew.two', 'crew.three']) {
    await ensureBooking({
      key: `booking-${crew}-coffee`,
      requestKey: coffee,
      worker: workerId(crew),
      confirmedBy: farmerId,
      status: 'CONFIRMED',
    });
  }
  for (const crew of ['crew.two', 'crew.three']) {
    await ensureBooking({
      key: `booking-${crew}-history`,
      requestKey: history,
      worker: workerId(crew),
      confirmedBy: farmerId,
      status: 'COMPLETED',
    });
  }

  // Basavaraj is confirmed on the sorting group, which overlaps the coffee dates. His accepted
  // application to the coffee request is the intentional overlap for the demo.
  const overlapBookingId = await ensureBooking({
    key: 'booking-worker.overlap-sorting',
    requestKey: sorting,
    worker: workerId('worker.overlap'),
    confirmedBy: coordinatorId,
    status: 'CONFIRMED',
  });
  await Application.updateOne(
    { requestId: requestId(coffee), workerUserId: workerId('worker.overlap') },
    {
      $setOnInsert: {
        source: 'WORKER_APPLIED',
        status: 'ACCEPTED',
        message: 'I can work these days.',
        respondedAt: now,
      },
    },
    { upsert: true },
  );

  // The demo worker has not applied yet, so the walkthrough can show applying and confirming.

  /* Group roster with mixed states */
  async function ensureAssignment(
    workerKey: string,
    status: 'PROPOSED' | 'WORKER_ACCEPTED' | 'DECLINED' | 'CONFLICT' | 'CONFIRMED',
    extra: { bookingId?: Types.ObjectId; conflictReason?: string } = {},
  ): Promise<void> {
    const application =
      status === 'WORKER_ACCEPTED'
        ? await Application.findOneAndUpdate(
            { requestId: requestId(sorting), workerUserId: workerId(workerKey) },
            {
              $setOnInsert: {
                source: 'COORDINATOR_PROPOSED',
                status: 'ACCEPTED',
                respondedAt: now,
              },
            },
            { upsert: true, new: true },
          )
        : status === 'CONFIRMED'
          ? await Application.findOne({
              requestId: requestId(sorting),
              workerUserId: workerId(workerKey),
            })
          : null;
    await GroupAssignment.updateOne(
      { requestId: requestId(sorting), workerUserId: workerId(workerKey) },
      {
        $setOnInsert: {
          coordinatorUserId: coordinatorId,
          status,
          consentAt: status === 'WORKER_ACCEPTED' || status === 'CONFIRMED' ? now : undefined,
          applicationId: application?._id,
          bookingId: extra.bookingId,
          conflictReason: extra.conflictReason,
        },
      },
      { upsert: true },
    );
  }

  await ensureAssignment('worker.overlap', 'CONFIRMED', { bookingId: overlapBookingId });
  await ensureAssignment('roster.two', 'WORKER_ACCEPTED');
  await ensureAssignment('roster.three', 'PROPOSED');
  await ensureAssignment('roster.four', 'DECLINED');
  await ensureAssignment('roster.five', 'PROPOSED');
  // Anitha is confirmed on the coffee request on the same dates, so her proposal is a conflict.
  await ensureAssignment('crew.one', 'CONFLICT', { conflictReason: 'SCHEDULE_CONFLICT' });

  return {
    users: await User.countDocuments({ isDemo: true }),
    requests: await WorkRequest.countDocuments({ fixtureKey: { $exists: true } }),
    bookings: await Booking.countDocuments({ fixtureKey: { $exists: true } }),
    assignments: await GroupAssignment.countDocuments(),
  };
}

export const DEMO_LOGINS = [
  { role: 'FARMER', email: `farmer.demo@${DOMAIN}` },
  { role: 'WORKER', email: `worker.demo@${DOMAIN}` },
  { role: 'COORDINATOR', email: `coordinator.demo@${DOMAIN}` },
  { role: 'ADMIN', email: `admin.demo@${DOMAIN}` },
] as const;
export const DEMO_LOGIN_PASSWORD = DEMO_PASSWORD;
