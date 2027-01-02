import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  adminHospitalApplicationsQuerySchema,
  adminHospitalsQuerySchema,
  adminUsersQuerySchema,
  approveApplicationSchema,
  auditLogsQuerySchema,
  beginReviewApplicationSchema,
  createDepartmentSchema,
  createHospitalApplicationSchema,
  expectedVersionSchema,
  hospitalLifecycleTransitionSchema,
  hospitalStaffQuerySchema,
  lifecycleEventsQuerySchema,
  paginationQuerySchema,
  provisionMembershipSchema,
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

export interface RouteServices {
  authService: AuthService;
  profileService: ProfileService;
  hospitalService: HospitalService;
  doctorService: DoctorService;
  adminService: AdminService;
  hospitalApplicationService: HospitalApplicationService;
  hospitalLifecycleService: HospitalLifecycleService;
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
  router.get(
    '/hospitals/:hospitalId/staff',
    ...tenantMw,
    validate({ params: hospitalParams, query: hospitalStaffQuerySchema }),
    requireAnyPermission(['hospital.staff.read.own', 'platform.hospitals.read']),
    requireHospitalAccess(repo, {
      roles: ['HOSPITAL_ADMIN'],
      allowPlatformAdmin: true,
      readOnly: true,
    }),
    hospitals.listStaff,
  );
  router.get(
    '/hospitals/:hospitalId/departments',
    ...tenantMw,
    validate({ params: hospitalParams }),
    requireAnyPermission(['hospital.departments.read.own', 'platform.hospitals.read']),
    requireHospitalAccess(repo, { allowPlatformAdmin: true, readOnly: true }),
    hospitals.listDepartments,
  );
  router.post(
    '/hospitals/:hospitalId/departments',
    ...tenantMw,
    validate({ params: hospitalParams, body: createDepartmentSchema }),
    requirePermission('hospital.departments.write.own'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    hospitals.createDepartment,
  );
  router.patch(
    '/hospitals/:hospitalId/departments/:departmentId',
    ...tenantMw,
    validate({ params: departmentParams, body: updateDepartmentSchema }),
    requirePermission('hospital.departments.write.own'),
    requireHospitalAccess(repo, { roles: ['HOSPITAL_ADMIN'] }),
    hospitals.updateDepartment,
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
