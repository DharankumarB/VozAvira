/**
 * OpenAPI 3.1 description served at GET /api/v1/openapi.json.
 * Kept in code (no codegen dependency) and covered by a smoke test that
 * asserts every implemented route is documented.
 */
const bearer = [{ bearerAuth: [] }];

function envelope(schema: Record<string, unknown>) {
  return {
    description: 'Success envelope',
    content: {
      'application/json': {
        schema: {
          type: 'object',
          required: ['data'],
          properties: { data: schema, meta: { $ref: '#/components/schemas/PaginationMeta' } },
        },
      },
    },
  };
}
function errorResponse() {
  return {
    description: 'Error envelope with stable machine-readable code',
    content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } },
  };
}
const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const hospitalId = {
  name: 'hospitalId',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const membershipId = {
  name: 'membershipId',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const invitationId = {
  name: 'invitationId',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const pageRef = { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } };
const pageSizeRef = {
  name: 'pageSize',
  in: 'query',
  schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
};

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'VozAvira API',
    version: '0.1.0',
    description:
      'Phase 1+2.1+2.2: authentication/profile synchronization, role-based workspaces, hospital tenant isolation, platform administration, hospital onboarding applications, organization lifecycle management, department management, secure staff invitations and membership lifecycle. Appointment/queue/AI/payment features are future phases and are intentionally absent.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'Firebase ID token' },
    },
    schemas: {
      PaginationMeta: {
        type: 'object',
        properties: {
          page: { type: 'integer' },
          pageSize: { type: 'integer' },
          total: { type: 'integer' },
          totalPages: { type: 'integer' },
        },
      },
      ErrorEnvelope: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'correlationId'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              correlationId: { type: 'string' },
              details: {},
            },
          },
        },
      },
      AuthProfile: {
        type: 'object',
        description:
          'Authoritative profile: roles/memberships resolved server-side from the database.',
      },
      Hospital: { type: 'object' },
      HospitalApplication: { type: 'object' },
      HospitalApplicationDetail: { type: 'object' },
      AdminHospitalApplicationDetail: { type: 'object' },
      HospitalLifecycleEvent: { type: 'object' },
      ApplicationStats: { type: 'object' },
      Department: { type: 'object' },
      DoctorProfile: { type: 'object' },
      Preferences: { type: 'object' },
    },
  },
  paths: {
    '/health': {
      get: { summary: 'Liveness probe', responses: { 200: envelope({ type: 'object' }) } },
    },
    '/ready': {
      get: {
        summary: 'Readiness probe (database check)',
        responses: { 200: envelope({ type: 'object' }), 503: errorResponse() },
      },
    },
    '/auth/sync': {
      post: {
        summary:
          'Idempotently provision/refresh the caller identity from the verified Firebase token (patient-only; body ignored)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/AuthProfile' }),
          401: errorResponse(),
          503: errorResponse(),
        },
      },
    },
    '/auth/me': {
      get: {
        summary: 'Current profile (works for disabled/suspended/unverified accounts)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/AuthProfile' }),
          401: errorResponse(),
        },
      },
    },
    '/profile': {
      get: {
        summary: 'Own profile',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/AuthProfile' }),
          403: errorResponse(),
        },
      },
      patch: {
        summary: 'Update permitted profile fields (strict; role/status fields rejected)',
        security: bearer,
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  fullName: { type: 'string' },
                  phone: { type: 'string', nullable: true },
                  preferredLanguage: { type: 'string' },
                  profileImageUrl: { type: 'string', nullable: true },
                },
              },
            },
          },
        },
        responses: {
          200: envelope({ $ref: '#/components/schemas/AuthProfile' }),
          400: errorResponse(),
          403: errorResponse(),
        },
      },
    },
    '/preferences': {
      get: {
        summary: 'Own preferences',
        security: bearer,
        responses: { 200: envelope({ $ref: '#/components/schemas/Preferences' }) },
      },
      patch: {
        summary: 'Update preferences (theme, language, notification toggles)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/Preferences' }),
          400: errorResponse(),
        },
      },
    },
    '/hospitals/mine': {
      get: {
        summary: 'Hospitals where the caller holds a membership',
        security: bearer,
        responses: {
          200: envelope({ type: 'array', items: { $ref: '#/components/schemas/Hospital' } }),
          403: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}': {
      get: {
        summary: 'Hospital by id (membership or platform admin required)',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          200: envelope({ $ref: '#/components/schemas/Hospital' }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
      patch: {
        summary: 'Update own hospital (hospital admin) or any hospital (platform admin); audited',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          200: envelope({ $ref: '#/components/schemas/Hospital' }),
          403: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff': {
      get: {
        summary: 'Tenant-scoped staff list (hospital admin or platform admin)',
        security: bearer,
        parameters: [hospitalId, pageRef, pageSizeRef],
        responses: {
          200: envelope({ type: 'array', items: { type: 'object' } }),
          403: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/departments': {
      get: {
        summary: 'Departments of a hospital the caller belongs to',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          200: envelope({ type: 'array', items: { $ref: '#/components/schemas/Department' } }),
        },
      },
      post: {
        summary: 'Create department (hospital admin only); audited',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          201: envelope({ $ref: '#/components/schemas/Department' }),
          403: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/departments/{id}': {
      get: {
        summary: 'Department detail incl. staff assignment count (tenant members)',
        security: bearer,
        parameters: [hospitalId, id],
        responses: {
          200: envelope({ $ref: '#/components/schemas/Department' }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
      patch: {
        summary:
          'Update department (hospital admin only, optimistic version); audited. Status changes use archive/restore.',
        security: bearer,
        parameters: [hospitalId, id],
        responses: {
          200: envelope({ $ref: '#/components/schemas/Department' }),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/departments/{id}/archive': {
      post: {
        summary:
          'Archive department (hospital admin only). Blocked (409 DEPARTMENT_IN_USE) while active/suspended assignments or unexpired pending invitations reference it; audited.',
        security: bearer,
        parameters: [hospitalId, id],
        responses: {
          200: envelope({ $ref: '#/components/schemas/Department' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/departments/{id}/restore': {
      post: {
        summary:
          'Restore an archived department (hospital admin only); revalidates normalized uniqueness; audited. Removed assignments are NOT recreated.',
        security: bearer,
        parameters: [hospitalId, id],
        responses: {
          200: envelope({ $ref: '#/components/schemas/Department' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/departments/{id}/history': {
      get: {
        summary: 'Department audit history (hospital admin only)',
        security: bearer,
        parameters: [hospitalId, id, pageRef, pageSizeRef],
        responses: {
          200: envelope({ type: 'array', items: { type: 'object' } }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff/summary': {
      get: {
        summary:
          'Real staff/department/invitation counts for the hospital dashboard (hospital admin only)',
        security: bearer,
        parameters: [hospitalId],
        responses: { 200: envelope({ type: 'object' }), 403: errorResponse() },
      },
    },
    '/hospitals/{hospitalId}/my-membership': {
      get: {
        summary:
          'Caller own membership in this hospital incl. department assignments and (doctors) verificationStatus. Membership status is distinct from professional verification.',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff/{membershipId}': {
      get: {
        summary:
          'Staff detail (hospital admin only, tenant-scoped). No Firebase UIDs or cross-hospital affiliations are exposed.',
        security: bearer,
        parameters: [hospitalId, membershipId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff/{membershipId}/departments': {
      put: {
        summary:
          'Replace department assignments (hospital admin only, optimistic version); audited. Doctors require >=1 department; cross-tenant/archived departments are rejected.',
        security: bearer,
        parameters: [hospitalId, membershipId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff/{membershipId}/suspend': {
      post: {
        summary:
          'Suspend a DOCTOR/RECEPTIONIST membership in this hospital only (reason + expectedVersion required); audited. Global account untouched.',
        security: bearer,
        parameters: [hospitalId, membershipId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff/{membershipId}/reactivate': {
      post: {
        summary:
          'Reactivate a suspended membership (reason + expectedVersion); never revives REVOKED memberships; audited.',
        security: bearer,
        parameters: [hospitalId, membershipId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff/{membershipId}/revoke': {
      post: {
        summary:
          'Revoke a membership permanently (reason + expectedVersion); audited. Revoked memberships cannot be restored via invitations in Phase 2.2.',
        security: bearer,
        parameters: [hospitalId, membershipId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff/{membershipId}/history': {
      get: {
        summary: 'Staff audit history (hospital admin only)',
        security: bearer,
        parameters: [hospitalId, membershipId, pageRef, pageSizeRef],
        responses: {
          200: envelope({ type: 'array', items: { type: 'object' } }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff-invitations': {
      get: {
        summary:
          'List staff invitations (hospital admin only). Never contains token material or digests.',
        security: bearer,
        parameters: [hospitalId, pageRef, pageSizeRef],
        responses: {
          200: envelope({ type: 'array', items: { type: 'object' } }),
          403: errorResponse(),
        },
      },
      post: {
        summary:
          'Create a DOCTOR/RECEPTIONIST invitation. Returns the one-time fragment-only link (/staff/invitation#token=...) exactly once; delivery is manual (no email/SMS in Phase 2.2). Rate-limited; audited.',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          201: envelope({ type: 'object' }),
          403: errorResponse(),
          409: errorResponse(),
          429: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff-invitations/{invitationId}': {
      get: {
        summary: 'Invitation detail (hospital admin only)',
        security: bearer,
        parameters: [hospitalId, invitationId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff-invitations/{invitationId}/rotate': {
      post: {
        summary:
          'Rotate a PENDING invitation token (hospital admin only, optimistic version). The old token stops working atomically; returns the new link once; audited.',
        security: bearer,
        parameters: [hospitalId, invitationId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
          429: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff-invitations/{invitationId}/revoke': {
      post: {
        summary:
          'Revoke a PENDING invitation (hospital admin only, reason + expectedVersion); audited. Terminal.',
        security: bearer,
        parameters: [hospitalId, invitationId],
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/staff-invitations/{invitationId}/history': {
      get: {
        summary: 'Invitation audit history (hospital admin only)',
        security: bearer,
        parameters: [hospitalId, invitationId, pageRef, pageSizeRef],
        responses: {
          200: envelope({ type: 'array', items: { type: 'object' } }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/staff-invitations/preview': {
      post: {
        summary:
          'Invitee preview of an invitation by token (POST body only, authenticated + verified email). Read-only; creates nothing; generic errors avoid token enumeration. Rate-limited.',
        security: bearer,
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
          429: errorResponse(),
        },
      },
    },
    '/staff-invitations/accept': {
      post: {
        summary:
          'Accept an invitation (POST body token only). Binds to the Firebase-verified email; transactionally provisions membership + assignments (+ UNVERIFIED DoctorProfile for doctors) and marks the invitation ACCEPTED; audited. Rate-limited.',
        security: bearer,
        responses: {
          201: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
          429: errorResponse(),
        },
      },
    },
    '/staff-invitations/decline': {
      post: {
        summary:
          'Decline an invitation (POST body token only, verified-email bound); audited. Terminal. Rate-limited.',
        security: bearer,
        responses: {
          200: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
          429: errorResponse(),
        },
      },
    },
    '/hospitals/{hospitalId}/memberships': {
      post: {
        summary:
          'Controlled staff provisioning by email (platform admin or own-hospital hospital admin); audited. Never public.',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          201: envelope({ type: 'object' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/doctor/hospitals/{hospitalId}/profile': {
      get: {
        summary: 'Own doctor profile in a hospital (DOCTOR membership required)',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          200: envelope({ $ref: '#/components/schemas/DoctorProfile' }),
          403: errorResponse(),
        },
      },
      patch: {
        summary: 'Update own doctor profile fields (verificationStatus cannot be self-set)',
        security: bearer,
        parameters: [hospitalId],
        responses: {
          200: envelope({ $ref: '#/components/schemas/DoctorProfile' }),
          400: errorResponse(),
        },
      },
    },
    '/admin/overview': {
      get: {
        summary: 'Platform counts (platform admin)',
        security: bearer,
        responses: { 200: envelope({ type: 'object' }), 403: errorResponse() },
      },
    },
    '/admin/hospitals': {
      get: {
        summary: 'Platform hospital directory (paginated)',
        security: bearer,
        parameters: [pageRef, pageSizeRef],
        responses: {
          200: envelope({ type: 'array', items: { $ref: '#/components/schemas/Hospital' } }),
        },
      },
    },
    '/admin/users': {
      get: {
        summary: 'Platform user directory (paginated, minimized fields)',
        security: bearer,
        parameters: [pageRef, pageSizeRef],
        responses: { 200: envelope({ type: 'array', items: { type: 'object' } }) },
      },
    },
    '/admin/audit-logs': {
      get: {
        summary: 'Audit logs (platform admin, paginated)',
        security: bearer,
        parameters: [pageRef, pageSizeRef],
        responses: { 200: envelope({ type: 'array', items: { type: 'object' } }) },
      },
    },
    '/admin/system-health': {
      get: {
        summary: 'Non-sensitive system health (platform admin)',
        security: bearer,
        responses: { 200: envelope({ type: 'object' }) },
      },
    },
    '/hospital-applications': {
      post: {
        summary: 'Create a hospital onboarding application draft (verified user)',
        security: bearer,
        responses: {
          201: envelope({ $ref: '#/components/schemas/HospitalApplication' }),
          400: errorResponse(),
          401: errorResponse(),
          403: errorResponse(),
        },
      },
    },
    '/hospital-applications/mine': {
      get: {
        summary: "List the caller's own applications (paginated)",
        security: bearer,
        parameters: [pageRef, pageSizeRef],
        responses: {
          200: envelope({
            type: 'array',
            items: { $ref: '#/components/schemas/HospitalApplication' },
          }),
        },
      },
    },
    '/hospital-applications/{applicationId}': {
      get: {
        summary: "The caller's application with applicant-visible history (404 for non-owners)",
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/HospitalApplicationDetail' }),
          404: errorResponse(),
        },
      },
      patch: {
        summary: 'Update an editable draft (optimistic concurrency via expectedVersion)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/HospitalApplication' }),
          400: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospital-applications/{applicationId}/submit': {
      post: {
        summary: 'Submit a complete draft for platform review (snapshots a revision)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/HospitalApplication' }),
          400: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/hospital-applications/{applicationId}/withdraw': {
      post: {
        summary: 'Withdraw an application while DRAFT/SUBMITTED/CHANGES_REQUESTED',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/HospitalApplication' }),
          400: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/admin/hospital-applications': {
      get: {
        summary: 'Platform application directory (search/status/type/date filters, paginated)',
        security: bearer,
        parameters: [pageRef, pageSizeRef],
        responses: {
          200: envelope({
            type: 'array',
            items: { $ref: '#/components/schemas/HospitalApplication' },
          }),
          403: errorResponse(),
        },
      },
    },
    '/admin/hospital-applications/stats': {
      get: {
        summary: 'Application counts by status (platform admin)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/ApplicationStats' }),
          403: errorResponse(),
        },
      },
    },
    '/admin/hospital-applications/{applicationId}': {
      get: {
        summary: 'Full application review detail incl. internal notes and revision snapshots',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/AdminHospitalApplicationDetail' }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/admin/hospital-applications/{applicationId}/begin-review': {
      post: {
        summary: 'SUBMITTED -> UNDER_REVIEW (platform admin, expectedVersion required)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/HospitalApplication' }),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/admin/hospital-applications/{applicationId}/request-changes': {
      post: {
        summary:
          'UNDER_REVIEW -> CHANGES_REQUESTED with applicant-visible message (platform admin)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/HospitalApplication' }),
          400: errorResponse(),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/admin/hospital-applications/{applicationId}/approve': {
      post: {
        summary:
          'UNDER_REVIEW -> APPROVED: transactionally provisions the hospital + initial administrator (idempotent)',
        security: bearer,
        responses: {
          200: envelope({ type: 'object' }),
          400: errorResponse(),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/admin/hospital-applications/{applicationId}/reject': {
      post: {
        summary: 'UNDER_REVIEW -> REJECTED with required applicant-visible reason (platform admin)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/HospitalApplication' }),
          400: errorResponse(),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/admin/hospitals/{hospitalId}': {
      get: {
        summary: 'Operational hospital detail (platform admin)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/Hospital' }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/admin/hospitals/{hospitalId}/lifecycle': {
      get: {
        summary: 'Organization lifecycle history for one hospital (paginated)',
        security: bearer,
        parameters: [pageRef, pageSizeRef],
        responses: {
          200: envelope({
            type: 'array',
            items: { $ref: '#/components/schemas/HospitalLifecycleEvent' },
          }),
          403: errorResponse(),
          404: errorResponse(),
        },
      },
    },
    '/admin/hospitals/{hospitalId}/lifecycle/transition': {
      post: {
        summary:
          'Suspend / disable / reactivate an organization (platform admin, transactional audit)',
        security: bearer,
        responses: {
          200: envelope({ $ref: '#/components/schemas/Hospital' }),
          400: errorResponse(),
          403: errorResponse(),
          404: errorResponse(),
          409: errorResponse(),
        },
      },
    },
    '/admin/lifecycle-events': {
      get: {
        summary: 'Global organization lifecycle history (paginated)',
        security: bearer,
        parameters: [pageRef, pageSizeRef],
        responses: {
          200: envelope({
            type: 'array',
            items: { $ref: '#/components/schemas/HospitalLifecycleEvent' },
          }),
          403: errorResponse(),
        },
      },
    },
  },
} as const;
