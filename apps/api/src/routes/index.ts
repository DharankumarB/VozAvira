import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  adminHospitalApplicationsQuerySchema,
  adminHospitalsQuerySchema,
  adminUsersQuerySchema,
  approveApplicationSchema,
  auditLogsQuerySchema,
  beginReviewApplicationSchema,
  acceptStaffInvitationSchema,
  assignDepartmentsSchema,
  createDepartmentSchema,
  createHospitalApplicationSchema,
  createStaffInvitationSchema,
  declineStaffInvitationSchema,
  departmentArchiveSchema,
  departmentQuerySchema,
  departmentRestoreSchema,
  hospitalLifecycleTransitionSchema,
  hospitalStaffQuerySchema,
  lifecycleEventsQuerySchema,
  membershipTransitionSchema,
  paginationQuerySchema,
  provisionMembershipSchema,
  revokeStaffInvitationSchema,
  rotateStaffInvitationSchema,
  staffInvitationPreviewSchema,
  staffInvitationsQuerySchema,
  rejectApplicationSchema,
  requestChangesSchema,
  submitHospitalApplicationSchema,
  updateDepartmentSchema,
  updateDoctorProfileSchema,
  updateHospitalApplicationSchema,
  updateHospitalSchema,
  updatePreferencesSchema,
  updateProfileSchema,
  uuidSchema,
  withdrawHospitalApplicationSchema,
} from '@vozavira/shared';
import type { AppConfig } from '../config/env.js';
import type { VozAviraRepository } from '../repositories/types.js';
import type { AuthVerifier } from '../services/authVerifier.js';
import type { AuthService } from '../services/authService.js';
import type { ProfileService } from '../services/profileService.js';
import type { HospitalService } from '../services/hospitalService.js';
import type { DoctorService } from '../services/doctorService.js';
import type { AdminService } from '../services/adminService.js';
import type { HospitalApplicationService } from '../services/hospitalApplicationService.js';
import type { HospitalLifecycleService } from '../services/hospitalLifecycleService.js';
import type { DepartmentService } from '../services/departmentService.js';
import type { StaffService } from '../services/staffService.js';
import type { StaffInvitationService } from '../services/staffInvitationService.js';
import { createHealthController } from '../controllers/healthController.js';
import { createAuthController } from '../controllers/authController.js';
import { createProfileController } from '../controllers/profileController.js';
import { createHospitalController } from '../controllers/hospitalController.js';
import { createDoctorController } from '../controllers/doctorController.js';
import { createAdminController } from '../controllers/adminController.js';
import {
  createHospitalApplicationController,
  createPlatformHospitalController,
} from '../controllers/hospitalApplicationController.js';
import { createDepartmentController } from '../controllers/departmentController.js';
import { createStaffController } from '../controllers/staffController.js';
import { createStaffInvitationController } from '../controllers/staffInvitationController.js';
import rateLimit from 'express-rate-limit';
import { ERROR_CODES } from '@vozavira/shared';
import {
  authenticate,
  requireAccountActive,
  requireAnyPermission,
  requirePermission,
  requireVerifiedEmail,
  verifyIdentityToken,
} from '../middleware/authenticate.js';
import { requireHospitalAccess } from '../middleware/tenant.js';
import { validate } from '../middleware/validate.js';
import { openApiSpec } from './openapi.js';

const hospitalParams = z.object({ hospitalId: uuidSchema }).strict();
const departmentParams = z.object({ hospitalId: uuidSchema, departmentId: uuidSchema }).strict();
const applicationParams = z.object({ applicationId: uuidSchema }).strict();
const membershipParams = z.object({ hospitalId: uuidSchema, membershipId: uuidSchema }).strict();
const invitationParams = z.object({ hospitalId: uuidSchema, invitationId: uuidSchema }).strict();

export interface RouteServices {
  authService: AuthService;
  profileService: ProfileService;
  hospitalService: HospitalService;
  doctorService: DoctorService;
  adminService: AdminService;
  hospitalApplicationService: HospitalApplicationService;
  hospitalLifecycleService: HospitalLifecycleService;
  departmentService: DepartmentService;
  staffService: StaffService;
  staffInvitationService: StaffInvitationService;
}

/**
 * Route table. Middleware is attached per-route (never router.use with auth),
 * so unmatched paths fall through to the JSON 404 handler. Order on every
 * protected route: authenticate -> account-status -> email-verified ->
 * validate input -> permission -> tenant membership. Backend enforcement is
 * authoritative; no decision trusts client-supplied roles or hospital ids.
 */
export function createApiRouter(deps: {
  config: AppConfig;
  repo: VozAviraRepository;
  authVerifier: AuthVerifier;
  services: RouteServices;
}): Router {
  const { config, repo, authVerifier, services } = deps;
  const router = Router();

  const health = createHealthController(repo);
  const auth = createAuthController(services.authService);
  const profile = createProfileController(services.profileService);
  const hospitals = createHospitalController(services.hospitalService);
  const doctor = createDoctorController(services.doctorService);
  const admin = createAdminController(services.adminService, config, authVerifier);
  const applications = createHospitalApplicationController(services.hospitalApplicationService);
  const platformHospitals = createPlatformHospitalController(services.hospitalLifecycleService);
  const departmentsCtrl = createDepartmentController(services.departmentService);
  const staffCtrl = createStaffController(services.staffService);
  const invitationsCtrl = createStaffInvitationController(services.staffInvitationService);

  // Stricter per-IP cap for invitation surfaces (token-bearing). The store
  // is in-memory per process — see docs/SECURITY.md (Phase 2.4 hardens this).
  const invitationLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.staffInvitationRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: ERROR_CODES.RATE_LIMITED,
          message: 'Too many invitation requests. Please retry shortly.',
          correlationId: req.correlationId ?? 'unknown',
        },
      });
    },
  });

  const authenticated = authenticate(authVerifier, repo);
  const personalMw: RequestHandler[] = [
    authenticated,
    requireAccountActive({ allowSuspended: true }),
  ];
  const tenantMw: RequestHandler[] = [
    authenticated,
    requireAccountActive(),
    requireVerifiedEmail(),
  ];
  const platformMw: RequestHandler[] = [
    authenticated,
    requireAccountActive(),
    requireVerifiedEmail(),
  ];

  router.get('/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });

  // --- public health ---
  router.get('/health', health.health);
  router.get('/ready', health.ready);

  // --- identity lifecycle ---
  router.post('/auth/sync', verifyIdentityToken(authVerifier), auth.sync);
  router.get('/auth/me', authenticated, auth.me);

  // --- personal profile & preferences (suspended allowed; verification not required) ---
  router.get('/profile', ...personalMw, profile.getProfile);
  router.patch(
    '/profile',
    ...personalMw,
    validate({ body: updateProfileSchema }),
    requirePermission('profile.update'),
    profile.updateProfile,
  );
  router.get('/preferences', ...personalMw, profile.getPreferences);
  router.patch(
    '/preferences',
    ...personalMw,
    validate({ body: updatePreferencesSchema }),
    requirePermission('preferences.update'),
    profile.updatePreferences,
  );

  // --- hospital tenant surface (verified + active accounts only) ---
  router.get('/hospitals/mine', ...tenantMw, hospitals.listMine);
  router.get(
    '/hospitals/:hospitalId',
    ...tenantMw,
    validate({ params: hospitalParams }),
    requireAnyPermission(['hospital.read.own', 'platform.hospitals.read']),
    requireHospitalAccess(repo, { allowPlatformAdmin: true, readOnly: true }),
    hospitals.getHospital,
  );
  router.patch(
    '/hospitals/:hospitalId',
    ...tenantMw,
    validate({ params: hospitalParams, body: updateHospitalSchema }),
    requireAnyPermission(['hospital.update.own', 'platform.hospitals.write']),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'], allowPlatformAdmin: true }),
    hospitals.updateHospital,
  );
  // --- Phase 2.2: departments (tenant-guarded; no platform bypass) ---
  router.get(
    '/hospitals/:hospitalId/departments',
    ...tenantMw,
    validate({ params: hospitalParams, query: departmentQuerySchema }),
    requireAnyPermission(['hospital.departments.read.own']),
    requireHospitalAccess(repo, {}),
    departmentsCtrl.list,
  );
  router.get(
    '/hospitals/:hospitalId/departments/:departmentId',
    ...tenantMw,
    validate({ params: departmentParams }),
    requireAnyPermission(['hospital.departments.read.own']),
    requireHospitalAccess(repo, {}),
    departmentsCtrl.get,
  );
  router.post(
    '/hospitals/:hospitalId/departments',
    ...tenantMw,
    validate({ params: hospitalParams, body: createDepartmentSchema }),
    requirePermission('hospital.departments.create'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    departmentsCtrl.create,
  );
  router.patch(
    '/hospitals/:hospitalId/departments/:departmentId',
    ...tenantMw,
    validate({ params: departmentParams, body: updateDepartmentSchema }),
    requirePermission('hospital.departments.update'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    departmentsCtrl.update,
  );
  router.post(
    '/hospitals/:hospitalId/departments/:departmentId/archive',
    ...tenantMw,
    validate({ params: departmentParams, body: departmentArchiveSchema }),
    requirePermission('hospital.departments.archive'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    departmentsCtrl.archive,
  );
  router.post(
    '/hospitals/:hospitalId/departments/:departmentId/restore',
    ...tenantMw,
    validate({ params: departmentParams, body: departmentRestoreSchema }),
    requirePermission('hospital.departments.restore'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    departmentsCtrl.restore,
  );
  router.get(
    '/hospitals/:hospitalId/departments/:departmentId/history',
    ...tenantMw,
    validate({ params: departmentParams, query: paginationQuerySchema }),
    requirePermission('hospital.departments.history.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    departmentsCtrl.history,
  );

  // --- Phase 2.2: staff directory & membership lifecycle ---
  // /summary and /my-membership are registered before /:membershipId.
  router.get(
    '/hospitals/:hospitalId/staff/summary',
    ...tenantMw,
    validate({ params: hospitalParams }),
    requirePermission('hospital.staff.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.summary,
  );
  router.get(
    '/hospitals/:hospitalId/my-membership',
    ...tenantMw,
    validate({ params: hospitalParams }),
    requireHospitalAccess(repo, {}),
    staffCtrl.own,
  );
  router.get(
    '/hospitals/:hospitalId/staff',
    ...tenantMw,
    validate({ params: hospitalParams, query: hospitalStaffQuerySchema }),
    requirePermission('hospital.staff.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.list,
  );
  router.get(
    '/hospitals/:hospitalId/staff/:membershipId',
    ...tenantMw,
    validate({ params: membershipParams }),
    requirePermission('hospital.staff.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.get,
  );
  router.put(
    '/hospitals/:hospitalId/staff/:membershipId/departments',
    ...tenantMw,
    validate({ params: membershipParams, body: assignDepartmentsSchema }),
    requirePermission('hospital.staff.departments.manage'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.assignDepartments,
  );
  router.post(
    '/hospitals/:hospitalId/staff/:membershipId/suspend',
    ...tenantMw,
    validate({ params: membershipParams, body: membershipTransitionSchema }),
    requirePermission('hospital.staff.suspend'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.suspend,
  );
  router.post(
    '/hospitals/:hospitalId/staff/:membershipId/reactivate',
    ...tenantMw,
    validate({ params: membershipParams, body: membershipTransitionSchema }),
    requirePermission('hospital.staff.reactivate'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.reactivate,
  );
  router.post(
    '/hospitals/:hospitalId/staff/:membershipId/revoke',
    ...tenantMw,
    validate({ params: membershipParams, body: membershipTransitionSchema }),
    requirePermission('hospital.staff.revoke'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.revoke,
  );
  router.get(
    '/hospitals/:hospitalId/staff/:membershipId/history',
    ...tenantMw,
    validate({ params: membershipParams, query: paginationQuerySchema }),
    requirePermission('hospital.staff.history.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    staffCtrl.history,
  );

  // --- Phase 2.2: staff invitations (hospital-admin surface) ---
  router.get(
    '/hospitals/:hospitalId/staff-invitations',
    ...tenantMw,
    validate({ params: hospitalParams, query: staffInvitationsQuerySchema }),
    requirePermission('hospital.staffInvitations.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    invitationsCtrl.list,
  );
  router.post(
    '/hospitals/:hospitalId/staff-invitations',
    invitationLimiter,
    ...tenantMw,
    validate({ params: hospitalParams, body: createStaffInvitationSchema }),
    requirePermission('hospital.staffInvitations.create'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    invitationsCtrl.create,
  );
  router.get(
    '/hospitals/:hospitalId/staff-invitations/:invitationId',
    ...tenantMw,
    validate({ params: invitationParams }),
    requirePermission('hospital.staffInvitations.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    invitationsCtrl.get,
  );
  router.post(
    '/hospitals/:hospitalId/staff-invitations/:invitationId/rotate',
    invitationLimiter,
    ...tenantMw,
    validate({ params: invitationParams, body: rotateStaffInvitationSchema }),
    requirePermission('hospital.staffInvitations.rotate'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    invitationsCtrl.rotate,
  );
  router.post(
    '/hospitals/:hospitalId/staff-invitations/:invitationId/revoke',
    ...tenantMw,
    validate({ params: invitationParams, body: revokeStaffInvitationSchema }),
    requirePermission('hospital.staffInvitations.revoke'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    invitationsCtrl.revoke,
  );
  router.get(
    '/hospitals/:hospitalId/staff-invitations/:invitationId/history',
    ...tenantMw,
    validate({ params: invitationParams, query: paginationQuerySchema }),
    requirePermission('hospital.staffInvitations.read'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    invitationsCtrl.history,
  );

  // --- Phase 2.2: invitation invitee surface (POST-only; token in body) ---
  router.post(
    '/staff-invitations/preview',
    invitationLimiter,
    ...tenantMw,
    validate({ body: staffInvitationPreviewSchema }),
    invitationsCtrl.preview,
  );
  router.post(
    '/staff-invitations/accept',
    invitationLimiter,
    ...tenantMw,
    validate({ body: acceptStaffInvitationSchema }),
    invitationsCtrl.accept,
  );
  router.post(
    '/staff-invitations/decline',
    invitationLimiter,
    ...tenantMw,
    validate({ body: declineStaffInvitationSchema }),
    invitationsCtrl.decline,
  );
  router.post(
    '/hospitals/:hospitalId/memberships',
    ...tenantMw,
    validate({ params: hospitalParams, body: provisionMembershipSchema }),
    requirePermission('hospital.memberships.provision'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'], allowPlatformAdmin: true }),
    hospitals.provisionMembership,
  );

  // --- doctor professional profile (own record, own hospital) ---
  router.get(
    '/doctor/hospitals/:hospitalId/profile',
    ...tenantMw,
    validate({ params: hospitalParams }),
    requirePermission('doctor.profile.read.own'),
    requireHospitalAccess(repo, { roles: ['DOCTOR'] }),
    doctor.getProfile,
  );
  router.patch(
    '/doctor/hospitals/:hospitalId/profile',
    ...tenantMw,
    validate({ params: hospitalParams, body: updateDoctorProfileSchema }),
    requirePermission('doctor.profile.update.own'),
    requireHospitalAccess(repo, { roles: ['DOCTOR'] }),
    doctor.updateProfile,
  );

  // --- platform administration ---
  router.get(
    '/admin/overview',
    ...platformMw,
    requirePermission('platform.overview.read'),
    admin.overview,
  );
  router.get(
    '/admin/hospitals',
    ...platformMw,
    validate({ query: adminHospitalsQuerySchema }),
    requirePermission('platform.hospitals.read'),
    admin.hospitals,
  );
  router.get(
    '/admin/users',
    ...platformMw,
    validate({ query: adminUsersQuerySchema }),
    requirePermission('platform.users.read'),
    admin.users,
  );
  router.get(
    '/admin/audit-logs',
    ...platformMw,
    validate({ query: auditLogsQuerySchema }),
    requirePermission('platform.audit.read'),
    admin.auditLogs,
  );
  router.get(
    '/admin/system-health',
    ...platformMw,
    requirePermission('platform.overview.read'),
    admin.systemHealth,
  );

  // --- Phase 2.1: hospital onboarding applications (applicant-scoped) ---
  // Verified + active accounts only (tenantMw). Ownership is enforced in the
  // service (non-owners receive 404 APPLICATION_NOT_FOUND).
  router.post(
    '/hospital-applications',
    ...tenantMw,
    validate({ body: createHospitalApplicationSchema }),
    requirePermission('hospital.application.create'),
    applications.create,
  );
  router.get(
    '/hospital-applications/mine',
    ...tenantMw,
    validate({ query: paginationQuerySchema }),
    requirePermission('hospital.application.readOwn'),
    applications.listMine,
  );
  router.get(
    '/hospital-applications/:applicationId',
    ...tenantMw,
    validate({ params: applicationParams }),
    requirePermission('hospital.application.readOwn'),
    applications.getMine,
  );
  router.patch(
    '/hospital-applications/:applicationId',
    ...tenantMw,
    validate({ params: applicationParams, body: updateHospitalApplicationSchema }),
    requirePermission('hospital.application.updateOwn'),
    applications.updateMine,
  );
  router.post(
    '/hospital-applications/:applicationId/submit',
    ...tenantMw,
    validate({ params: applicationParams, body: submitHospitalApplicationSchema }),
    requirePermission('hospital.application.submitOwn'),
    applications.submit,
  );
  router.post(
    '/hospital-applications/:applicationId/withdraw',
    ...tenantMw,
    validate({ params: applicationParams, body: withdrawHospitalApplicationSchema }),
    requirePermission('hospital.application.withdrawOwn'),
    applications.withdraw,
  );

  // --- Phase 2.1: platform review workspace + organization lifecycle ---
  // /stats is registered before /:applicationId so it is never captured as a UUID.
  router.get(
    '/admin/hospital-applications/stats',
    ...platformMw,
    requirePermission('platform.hospitalApplications.read'),
    platformHospitals.applicationStats,
  );
  router.get(
    '/admin/hospital-applications',
    ...platformMw,
    validate({ query: adminHospitalApplicationsQuerySchema }),
    requirePermission('platform.hospitalApplications.read'),
    platformHospitals.listApplications,
  );
  router.get(
    '/admin/hospital-applications/:applicationId',
    ...platformMw,
    validate({ params: applicationParams }),
    requirePermission('platform.hospitalApplications.read'),
    platformHospitals.getApplication,
  );
  router.post(
    '/admin/hospital-applications/:applicationId/begin-review',
    ...platformMw,
    validate({ params: applicationParams, body: beginReviewApplicationSchema }),
    requirePermission('platform.hospitalApplications.review'),
    platformHospitals.beginReview,
  );
  router.post(
    '/admin/hospital-applications/:applicationId/request-changes',
    ...platformMw,
    validate({ params: applicationParams, body: requestChangesSchema }),
    requirePermission('platform.hospitalApplications.review'),
    platformHospitals.requestChanges,
  );
  router.post(
    '/admin/hospital-applications/:applicationId/approve',
    ...platformMw,
    validate({ params: applicationParams, body: approveApplicationSchema }),
    requirePermission('platform.hospitalApplications.approve'),
    platformHospitals.approve,
  );
  router.post(
    '/admin/hospital-applications/:applicationId/reject',
    ...platformMw,
    validate({ params: applicationParams, body: rejectApplicationSchema }),
    requirePermission('platform.hospitalApplications.reject'),
    platformHospitals.reject,
  );
  router.get(
    '/admin/hospitals/:hospitalId',
    ...platformMw,
    validate({ params: hospitalParams }),
    requirePermission('platform.hospitals.read'),
    platformHospitals.getHospital,
  );
  router.get(
    '/admin/hospitals/:hospitalId/lifecycle',
    ...platformMw,
    validate({ params: hospitalParams, query: lifecycleEventsQuerySchema }),
    requirePermission('platform.hospitals.lifecycle.read'),
    platformHospitals.listLifecycle,
  );
  router.post(
    '/admin/hospitals/:hospitalId/lifecycle/transition',
    ...platformMw,
    validate({ params: hospitalParams, body: hospitalLifecycleTransitionSchema }),
    requirePermission('platform.hospitals.lifecycle.manage'),
    platformHospitals.transitionLifecycle,
  );
  router.get(
    '/admin/lifecycle-events',
    ...platformMw,
    validate({ query: lifecycleEventsQuerySchema }),
    requirePermission('platform.hospitals.lifecycle.read'),
    platformHospitals.listAllLifecycle,
  );

  return router;
}
