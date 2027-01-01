import { describe, expect, it } from 'vitest';
import { bearerHasPermission, effectiveRoles, hasPermission, PRIVILEGED_ROLES, } from '../src/permissions.js';
import { updateDoctorProfileSchema, updateHospitalSchema, updatePreferencesSchema, updateProfileSchema, paginationQuerySchema, provisionMembershipSchema, } from '../src/schemas.js';
describe('RBAC permission matrix (Phase 1)', () => {
    it('denies patients every privileged permission by default', () => {
        expect(hasPermission('PATIENT', 'profile.read')).toBe(true);
        expect(hasPermission('PATIENT', 'hospital.update.own')).toBe(false);
        expect(hasPermission('PATIENT', 'hospital.memberships.provision')).toBe(false);
        expect(hasPermission('PATIENT', 'platform.users.read')).toBe(false);
        expect(hasPermission('PATIENT', 'platform.audit.read')).toBe(false);
    });
    it('grants hospital admins only own-hospital administration permissions', () => {
        expect(hasPermission('HOSPITAL_ADMIN', 'hospital.update.own')).toBe(true);
        expect(hasPermission('HOSPITAL_ADMIN', 'hospital.departments.write.own')).toBe(true);
        expect(hasPermission('HOSPITAL_ADMIN', 'platform.hospitals.read')).toBe(false);
        expect(hasPermission('HOSPITAL_ADMIN', 'platform.users.read')).toBe(false);
    });
    it('does not grant platform admins clinical or doctor-profile permissions', () => {
        expect(hasPermission('PLATFORM_ADMIN', 'platform.overview.read')).toBe(true);
        expect(hasPermission('PLATFORM_ADMIN', 'doctor.profile.update.own')).toBe(false);
        expect(hasPermission('PLATFORM_ADMIN', 'hospital.update.own')).toBe(false);
    });
    it('treats every privileged role as never self-assignable', () => {
        expect(PRIVILEGED_ROLES).toEqual(['DOCTOR', 'RECEPTIONIST', 'HOSPITAL_ADMIN', 'PLATFORM_ADMIN']);
    });
    it('derives effective roles from platform roles + memberships, always including PATIENT baseline', () => {
        expect(effectiveRoles({ platformRoles: [], membershipRoles: [] })).toEqual(['PATIENT']);
        expect(effectiveRoles({ platformRoles: ['PLATFORM_ADMIN'], membershipRoles: ['DOCTOR'] })).toEqual([
            'PATIENT',
            'PLATFORM_ADMIN',
            'DOCTOR',
        ]);
    });
    it('evaluates bearer permissions across all held roles', () => {
        const bearer = { platformRoles: [], membershipRoles: ['RECEPTIONIST'] };
        expect(bearerHasPermission(bearer, 'hospital.read.own')).toBe(true);
        expect(bearerHasPermission(bearer, 'hospital.update.own')).toBe(false);
    });
});
describe('mass-assignment guards (strict schemas)', () => {
    it('rejects role/status/firebaseUid escalation fields on profile update', () => {
        expect(updateProfileSchema.safeParse({ fullName: 'New Name', role: 'PLATFORM_ADMIN' }).success).toBe(false);
        expect(updateProfileSchema.safeParse({ status: 'ACTIVE' }).success).toBe(false);
        expect(updateProfileSchema.safeParse({ firebaseUid: 'x' }).success).toBe(false);
        expect(updateProfileSchema.safeParse({ platformRoles: ['PLATFORM_ADMIN'] }).success).toBe(false);
    });
    it('rejects verificationStatus on doctor profile update (no self-verification)', () => {
        expect(updateDoctorProfileSchema.safeParse({ displayName: 'Dr X', verificationStatus: 'VERIFIED' }).success).toBe(false);
    });
    it('rejects hospital status/slug changes via hospital PATCH', () => {
        expect(updateHospitalSchema.safeParse({ status: 'ACTIVE' }).success).toBe(false);
        expect(updateHospitalSchema.safeParse({ slug: 'other-hospital' }).success).toBe(false);
    });
    it('accepts well-formed permitted updates', () => {
        expect(updateProfileSchema.parse({ fullName: '  Asha Rao ', phone: '+91 90000 12345' })).toMatchObject({
            fullName: 'Asha Rao',
        });
        expect(updatePreferencesSchema.parse({ theme: 'DARK', emailNotifications: false })).toMatchObject({
            theme: 'DARK',
        });
    });
    it('rejects empty PATCH bodies', () => {
        expect(updateProfileSchema.safeParse({}).success).toBe(false);
        expect(updatePreferencesSchema.safeParse({}).success).toBe(false);
    });
});
describe('pagination validation', () => {
    it('applies defaults, coerces query strings and bounds pageSize', () => {
        expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
        expect(paginationQuerySchema.parse({ page: '2', pageSize: '50' })).toEqual({ page: 2, pageSize: 50 });
        expect(paginationQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
        expect(paginationQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    });
});
describe('staff provisioning schema', () => {
    it('only allows hospital membership roles (never PLATFORM_ADMIN via provisioning)', () => {
        expect(provisionMembershipSchema.parse({ email: 'A@Hospital.test', role: 'DOCTOR' }).role).toBe('DOCTOR');
        expect(provisionMembershipSchema.safeParse({ email: 'a@b.test', role: 'PLATFORM_ADMIN' }).success).toBe(false);
        expect(provisionMembershipSchema.safeParse({ email: 'a@b.test', role: 'PATIENT' }).success).toBe(false);
    });
});
//# sourceMappingURL=permissions.test.js.map