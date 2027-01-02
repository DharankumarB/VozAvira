import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  adminHospitalsQuerySchema,
  adminUsersQuerySchema,
  auditLogsQuerySchema,
  createDepartmentSchema,
  hospitalStaffQuerySchema,
  provisionMembershipSchema,
  updateDepartmentSchema,
  updateDoctorProfileSchema,
  updateHospitalSchema,
  updatePreferencesSchema,
  updateProfileSchema,
  uuidSchema,
} from '@vozavira/shared';
import type { AppConfig } from '../config/env.js';
import type { VozAviraRepository } from '../repositories/types.js';
import type { AuthVerifier } from '../services/authVerifier.js';
import type { AuthService } from '../services/authService.js';
import type { ProfileService } from '../services/profileService.js';
import type { HospitalService } from '../services/hospitalService.js';
import type { DoctorService } from '../services/doctorService.js';
import type { AdminService } from '../services/adminService.js';
import { createHealthController } from '../controllers/healthController.js';
import { createAuthController } from '../controllers/authController.js';
import { createProfileController } from '../controllers/profileController.js';
import { createHospitalController } from '../controllers/hospitalController.js';
import { createDoctorController } from '../controllers/doctorController.js';
import { createAdminController } from '../controllers/adminController.js';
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

export interface RouteServices {
  authService: AuthService;
  profileService: ProfileService;
  hospitalService: HospitalService;
  doctorService: DoctorService;
  adminService: AdminService;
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

  return router;
}
