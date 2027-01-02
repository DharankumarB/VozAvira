import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  canTransitionDepartment,
  canTransitionMembership,
  canTransitionStaffInvitation,
  ERROR_CODES,
  hasPermission,
  INVITABLE_ROLES,
  normalizeDepartmentCode,
  normalizeDepartmentName,
  normalizeEmail,
  STAFF_INVITATION_STATUSES,
} from '../src/index.js';

describe('Phase 2.2 normalization policies', () => {
  it('email: trim + lowercase only (no alias stripping)', () => {
    expect(normalizeEmail('  Jane.Doe+Team@Example.COM ')).toBe('jane.doe+team@example.com');
  });

  it('department name: trim, collapse whitespace, lowercase', () => {
    expect(normalizeDepartmentName('  General   Medicine ')).toBe('general medicine');
    expect(normalizeDepartmentName('Cardiology')).toBe('cardiology');
  });

  it('department code: trim + uppercase', () => {
    expect(normalizeDepartmentCode(' card-1 ')).toBe('CARD-1');
  });
});

describe('Phase 2.2 state machines', () => {
  it('invitation: PENDING can reach every terminal state; terminals are stuck', () => {
    for (const target of ['ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED'] as const) {
      expect(canTransitionStaffInvitation('PENDING', target)).toBe(true);
    }
    for (const terminal of STAFF_INVITATION_STATUSES) {
      if (terminal === 'PENDING') continue;
      for (const target of STAFF_INVITATION_STATUSES) {
        expect(canTransitionStaffInvitation(terminal, target)).toBe(false);
      }
    }
    expect(canTransitionStaffInvitation('PENDING', 'PENDING')).toBe(false);
  });

  it('membership: ACTIVE ⇄ SUSPENDED, both → REVOKED, REVOKED terminal', () => {
    expect(canTransitionMembership('ACTIVE', 'SUSPENDED')).toBe(true);
    expect(canTransitionMembership('SUSPENDED', 'ACTIVE')).toBe(true);
    expect(canTransitionMembership('ACTIVE', 'REVOKED')).toBe(true);
    expect(canTransitionMembership('SUSPENDED', 'REVOKED')).toBe(true);
    expect(canTransitionMembership('REVOKED', 'ACTIVE')).toBe(false);
    expect(canTransitionMembership('REVOKED', 'SUSPENDED')).toBe(false);
    expect(canTransitionMembership('ACTIVE', 'ACTIVE')).toBe(false);
  });

  it('department: ACTIVE ⇄ ARCHIVED only', () => {
    expect(canTransitionDepartment('ACTIVE', 'ARCHIVED')).toBe(true);
    expect(canTransitionDepartment('ARCHIVED', 'ACTIVE')).toBe(true);
    expect(canTransitionDepartment('ACTIVE', 'ACTIVE')).toBe(false);
  });

  it('invitable roles are exactly DOCTOR and RECEPTIONIST', () => {
    expect(INVITABLE_ROLES).toEqual(['DOCTOR', 'RECEPTIONIST']);
  });
});

describe('Phase 2.2 permission matrix', () => {
  const staffPermissions = PERMISSIONS.filter(
    (p) =>
      p.startsWith('hospital.departments.') ||
      p.startsWith('hospital.staff.') ||
      p.startsWith('hospital.staffInvitations.'),
  );

  it('hospital admin receives all department/staff/invitation permissions', () => {
    const newOnes = staffPermissions.filter(
      (p) => !p.endsWith('.read.own') && !p.endsWith('.write.own'),
    );
    expect(newOnes.length).toBe(15);
    for (const permission of newOnes) {
      expect(hasPermission('HOSPITAL_ADMIN', permission), permission).toBe(true);
    }
  });

  it('patients, doctors and receptionists receive none of the new admin permissions', () => {
    const newOnes = staffPermissions.filter(
      (p) => !p.endsWith('.read.own') && !p.endsWith('.write.own'),
    );
    for (const role of ['PATIENT', 'DOCTOR', 'RECEPTIONIST'] as const) {
      for (const permission of newOnes) {
        expect(hasPermission(role, permission), `${role}:${permission}`).toBe(false);
      }
    }
  });

  it('platform admin receives no tenant staff-management permissions', () => {
    for (const permission of staffPermissions) {
      expect(hasPermission('PLATFORM_ADMIN', permission), permission).toBe(false);
    }
  });
});

describe('Phase 2.2 error codes', () => {
  it('registers the department/invitation/membership codes', () => {
    for (const code of [
      'DEPARTMENT_NOT_FOUND',
      'DEPARTMENT_NAME_CONFLICT',
      'DEPARTMENT_CODE_CONFLICT',
      'DEPARTMENT_ARCHIVED',
      'DEPARTMENT_IN_USE',
      'DEPARTMENT_VERSION_CONFLICT',
      'INVITATION_INVALID',
      'INVITATION_EXPIRED',
      'INVITATION_ALREADY_PENDING',
      'INVITATION_EMAIL_MISMATCH',
      'INVITING_ADMIN_INELIGIBLE',
      'MEMBERSHIP_ALREADY_EXISTS',
      'MEMBERSHIP_REVOKED',
      'STAFF_ROLE_NOT_MANAGEABLE',
      'CROSS_TENANT_ASSIGNMENT',
    ] as const) {
      expect(ERROR_CODES[code]).toBe(code);
    }
  });
});
