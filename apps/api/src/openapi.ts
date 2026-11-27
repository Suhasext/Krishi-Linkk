import { ERROR_CODES, ERROR_HTTP_STATUS } from '@krishilink/shared';

type Role = 'FARMER' | 'WORKER' | 'COORDINATOR' | 'ADMIN';
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

interface Endpoint {
  method: Method;
  path: string;
  summary: string;
  /** Roles allowed. Omitted means any signed-in user. 'public' means no sign-in. */
  roles?: Role[] | 'public';
  /** Name of the shared Zod schema that validates the body. */
  body?: string;
  query?: string[];
  errors?: (typeof ERROR_CODES)[number][];
}

const ENDPOINTS: Endpoint[] = [
  { method: 'get', path: '/health', summary: 'Health check', roles: 'public' },
  {
    method: 'post',
    path: '/auth/register',
    summary: 'Register an account',
    roles: 'public',
    body: 'registerSchema',
    errors: ['VALIDATION_ERROR'],
  },
  {
    method: 'post',
    path: '/auth/login',
    summary: 'Sign in (rate limited)',
    roles: 'public',
    body: 'loginSchema',
    errors: ['UNAUTHENTICATED', 'ACCOUNT_SUSPENDED', 'RATE_LIMITED'],
  },
  {
    method: 'post',
    path: '/auth/refresh',
    summary: 'Rotate the refresh cookie and get a new access token',
    roles: 'public',
    errors: ['UNAUTHENTICATED'],
  },
  { method: 'post', path: '/auth/logout', summary: 'Revoke the refresh token', roles: 'public' },
  {
    method: 'get',
    path: '/auth/me',
    summary: 'The signed-in user',
    errors: ['UNAUTHENTICATED', 'ACCOUNT_SUSPENDED'],
  },

  {
    method: 'get',
    path: '/taxonomies',
    summary: 'Crops, tasks, districts and named places (no coordinates)',
    roles: 'public',
  },

  { method: 'get', path: '/users/me/profile', summary: 'Own profile (never includes coordinates)' },
  {
    method: 'put',
    path: '/users/me/profile',
    summary: 'Update own profile',
    roles: ['FARMER', 'WORKER', 'COORDINATOR'],
    body: 'workerProfileSchema | farmProfileSchema | coordinatorProfileSchema',
  },
  { method: 'get', path: '/users/me/settings', summary: 'Saved search radius and limits' },
  {
    method: 'put',
    path: '/users/me/settings',
    summary: 'Save the default search radius (1 to MAX_SEARCH_RADIUS_KM)',
    roles: ['FARMER', 'WORKER', 'COORDINATOR'],
    body: 'settingsSchema',
    errors: ['VALIDATION_ERROR'],
  },
  {
    method: 'post',
    path: '/users/me/consents',
    summary: 'Record adult confirmation or the safety acknowledgement',
    body: 'consentSchema',
  },
  { method: 'delete', path: '/users/me', summary: 'Request account deletion (soft delete)' },

  {
    method: 'get',
    path: '/requests',
    summary: 'Owners: own requests. Workers: published requests within the search radius',
    query: [
      'cropId',
      'taskId',
      'status',
      'kind',
      'from',
      'to',
      'maxDistanceKm',
      'minWage',
      'wageUnit',
      'language',
      'minHeadcount',
    ],
  },
  {
    method: 'post',
    path: '/requests',
    summary: 'Create a draft request',
    roles: ['FARMER'],
    body: 'workRequestDraftSchema',
  },
  { method: 'get', path: '/requests/{id}', summary: 'Request details' },
  {
    method: 'patch',
    path: '/requests/{id}',
    summary: 'Edit a request (locked fields after a confirmed booking)',
    roles: ['FARMER', 'COORDINATOR'],
    body: 'workRequestUpdateSchema',
    errors: ['REQUEST_STATE_CHANGED', 'FORBIDDEN'],
  },
  {
    method: 'post',
    path: '/requests/{id}/publish',
    summary: 'Publish a draft',
    roles: ['FARMER', 'COORDINATOR'],
    errors: ['VALIDATION_ERROR', 'REQUEST_STATE_CHANGED'],
  },
  {
    method: 'post',
    path: '/requests/{id}/pause',
    summary: 'Pause a published request',
    roles: ['FARMER', 'COORDINATOR'],
    errors: ['REQUEST_STATE_CHANGED'],
  },
  {
    method: 'post',
    path: '/requests/{id}/resume',
    summary: 'Resume a paused request',
    roles: ['FARMER', 'COORDINATOR'],
    errors: ['REQUEST_STATE_CHANGED'],
  },
  {
    method: 'post',
    path: '/requests/{id}/cancel',
    summary: 'Cancel a request and release every confirmed booking once',
    roles: ['FARMER', 'COORDINATOR'],
    errors: ['REQUEST_STATE_CHANGED'],
  },
  {
    method: 'post',
    path: '/requests/{id}/complete',
    summary: 'Complete a filled request',
    roles: ['FARMER', 'COORDINATOR'],
    errors: ['REQUEST_STATE_CHANGED'],
  },
  {
    method: 'get',
    path: '/requests/{id}/matches',
    summary: 'Nearby workers within the mutual radius, scored 0 to 100 with explanations',
    roles: ['FARMER', 'COORDINATOR'],
    query: ['maxDistanceKm'],
  },
  {
    method: 'get',
    path: '/requests/{id}/activity',
    summary: 'Audit activity for a request',
    roles: ['FARMER', 'COORDINATOR'],
  },

  {
    method: 'post',
    path: '/requests/{id}/applications',
    summary: 'Apply for work',
    roles: ['WORKER'],
    errors: ['DUPLICATE_BOOKING', 'REQUEST_STATE_CHANGED', 'FORBIDDEN'],
  },
  {
    method: 'get',
    path: '/requests/{id}/applications',
    summary: 'Applications for a request',
    roles: ['FARMER', 'COORDINATOR'],
  },
  {
    method: 'post',
    path: '/requests/{id}/invitations',
    summary: 'Invite an eligible nearby worker',
    roles: ['FARMER', 'COORDINATOR'],
    body: 'inviteBodySchema',
    errors: ['FORBIDDEN', 'DUPLICATE_BOOKING'],
  },
  {
    method: 'get',
    path: '/applications/mine',
    summary: "The worker's applications and invitations",
    roles: ['WORKER'],
  },
  {
    method: 'patch',
    path: '/applications/{id}',
    summary: 'ACCEPT, REJECT or WITHDRAW an application',
    body: 'applicationActionSchema',
    errors: ['FORBIDDEN', 'REQUEST_STATE_CHANGED'],
  },

  {
    method: 'post',
    path: '/requests/{id}/bookings',
    summary:
      'Confirm a booking in one transaction (capacity, overlap, state, ownership, idempotency)',
    roles: ['FARMER', 'COORDINATOR'],
    body: 'bookingCreateSchema',
    errors: [
      'CAPACITY_FULL',
      'SCHEDULE_CONFLICT',
      'REQUEST_STATE_CHANGED',
      'DUPLICATE_BOOKING',
      'ACCOUNT_SUSPENDED',
      'FORBIDDEN',
    ],
  },
  { method: 'get', path: '/bookings', summary: 'Bookings for the signed-in user' },
  { method: 'get', path: '/bookings/{id}', summary: 'One booking (participants and admins)' },
  {
    method: 'post',
    path: '/bookings/{id}/cancel',
    summary: 'Cancel a confirmed booking (releases capacity once)',
    body: 'bookingCancelSchema',
    errors: ['REQUEST_STATE_CHANGED', 'FORBIDDEN'],
  },

  {
    method: 'post',
    path: '/group-requests',
    summary: 'Create a group request draft',
    roles: ['COORDINATOR'],
    body: 'workRequestDraftSchema',
  },
  {
    method: 'get',
    path: '/group-requests/{id}',
    summary: 'Group details, counts and roster',
    roles: ['COORDINATOR', 'ADMIN'],
  },
  {
    method: 'post',
    path: '/group-requests/{id}/assignments',
    summary: 'Propose a worker (a schedule clash is recorded as CONFLICT)',
    roles: ['COORDINATOR'],
    body: 'assignmentProposeSchema',
    errors: ['FORBIDDEN', 'DUPLICATE_BOOKING'],
  },
  {
    method: 'patch',
    path: '/group-assignments/{id}',
    summary: 'Worker ACCEPT or DECLINE; coordinator REPLACE',
    body: 'assignmentActionSchema',
    errors: ['FORBIDDEN', 'REQUEST_STATE_CHANGED'],
  },
  {
    method: 'post',
    path: '/group-requests/{id}/confirm',
    summary: 'Confirm every worker-accepted assignment',
    roles: ['COORDINATOR'],
    body: 'groupConfirmSchema',
  },
  {
    method: 'get',
    path: '/group-assignments/mine',
    summary: "The worker's group proposals",
    roles: ['WORKER'],
  },

  { method: 'get', path: '/notifications', summary: 'In-app notifications' },
  { method: 'post', path: '/notifications/{id}/read', summary: 'Mark a notification as read' },
  {
    method: 'post',
    path: '/reports',
    summary: 'File a private safety report (rate limited)',
    body: 'reportCreateSchema',
    errors: ['RATE_LIMITED'],
  },
  { method: 'get', path: '/reports', summary: 'All reports', roles: ['ADMIN'] },
  {
    method: 'patch',
    path: '/reports/{id}',
    summary: 'Resolve or dismiss a report',
    roles: ['ADMIN'],
    body: 'reportUpdateSchema',
  },

  { method: 'get', path: '/admin/users', summary: 'Users', roles: ['ADMIN'] },
  {
    method: 'patch',
    path: '/admin/users/{id}',
    summary: 'Suspend or reactivate a user',
    roles: ['ADMIN'],
    body: 'adminUserUpdateSchema',
  },
  { method: 'get', path: '/admin/requests', summary: 'All requests', roles: ['ADMIN'] },
  { method: 'get', path: '/admin/bookings', summary: 'All bookings', roles: ['ADMIN'] },
  {
    method: 'get',
    path: '/admin/audit',
    summary: 'Append-only audit log (UTC timestamps)',
    roles: ['ADMIN'],
  },
  { method: 'get', path: '/admin/taxonomies', summary: 'Taxonomy entries', roles: ['ADMIN'] },
  {
    method: 'patch',
    path: '/admin/taxonomies/{id}',
    summary: 'Activate or deactivate a taxonomy entry',
    roles: ['ADMIN'],
    body: 'adminTaxonomyUpdateSchema',
  },
];

/** Hand-maintained endpoint reference. Request bodies are validated by the named shared Zod schemas. */
export function buildOpenApi(): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const endpoint of ENDPOINTS) {
    const errorResponses = Object.fromEntries(
      [
        ...(endpoint.errors ?? []),
        ...(endpoint.roles === 'public' ? [] : (['UNAUTHENTICATED'] as const)),
      ].map((code) => [
        String(ERROR_HTTP_STATUS[code]),
        {
          description: code,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } },
          },
        },
      ]),
    );
    paths[endpoint.path] ??= {};
    paths[endpoint.path]![endpoint.method] = {
      summary: endpoint.summary,
      security: endpoint.roles === 'public' ? [] : [{ bearerAuth: [] }],
      'x-roles':
        endpoint.roles === 'public' ? ['public'] : (endpoint.roles ?? ['any signed-in user']),
      ...(endpoint.body
        ? {
            'x-body-schema': endpoint.body,
            requestBody: { content: { 'application/json': { schema: { type: 'object' } } } },
          }
        : {}),
      parameters: [
        ...[...endpoint.path.matchAll(/\{(\w+)\}/g)].map((match) => ({
          name: match[1],
          in: 'path',
          required: true,
          schema: { type: 'string' },
        })),
        ...(endpoint.query ?? []).map((name) => ({
          name,
          in: 'query',
          required: false,
          schema: { type: 'string' },
        })),
      ],
      responses: {
        '200': {
          description: 'Success',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/SuccessEnvelope' } },
          },
        },
        ...errorResponses,
      },
    };
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'KrishiLink API',
      version: '0.1.0',
      description:
        'Kannada-first agricultural workforce coordination prototype. All responses use { data, error, meta: { requestId } }. Nearby results return only a rounded distanceKm and never coordinates.',
    },
    servers: [{ url: '/api/v1' }],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: {
        SuccessEnvelope: {
          type: 'object',
          properties: {
            data: {},
            error: { nullable: true },
            meta: { type: 'object', properties: { requestId: { type: 'string' } } },
          },
        },
        ErrorEnvelope: {
          type: 'object',
          properties: {
            data: { nullable: true },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', enum: [...ERROR_CODES] },
                messageKey: { type: 'string' },
                details: {},
              },
            },
            meta: { type: 'object', properties: { requestId: { type: 'string' } } },
          },
        },
      },
    },
  };
}
