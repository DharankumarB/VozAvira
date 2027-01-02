import { describe, expect, it } from 'vitest';
import { bearerHasPermission, hasPermission } from '../src/permissions.js';
import {
  APPLICATION_TRANSITIONS,
  canTransitionApplication,
  canTransitionApplication as canTransitionApplicationRoles,
  canTransitionHospitalLifecycle,
  canTransitionHospitalLifecycle as canTransitionLifecycleRoles,
  HOSPITAL_APPLICATION_STATUSES,
} from '../src/roles.js';
import {
  approveApplicationSchema,
  createHospitalApplicationSchema,
  hospitalLifecycleTransitionSchema,
  isValidTimeZone,
  rejectApplicationSchema,
  requestChangesSchema,
  submitHospitalApplicationSchema,
  updateHospitalApplicationSchema,
} from '../src/schemas.js';

describe('Phase 2.1 permission matrix', () => {
  it('grants every signed-in baseline user applicant permissions (PATIENT carrier)', () => {
    for (const permission of [
      'hospital.application.create',
      'hospital.application.readOwn',
      'hospital.application.updateOwn',
      'hospital.application.submitOwn',
      'hospital.application.withdrawOwn',
    ] as const) {
      expect(hasPermission('PATIENT', permission), permission).toBe(true);
    }
    // Effective-role evaluation: any bearer inherits PATIENT baseline grants.
    expect(
      bearerHasPermission(
        { platformRoles: [], membershipRoles: ['DOCTOR'] },
        'hospital.application.create',
      ),
    ).toBe(true);
  });

  it('reserves review/approve/reject/lifecycle permissions for PLATFORM_ADMIN', () => {
    for (const permission of [
      'platform.hospitalApplications.read',
      'platform.hospitalApplications.review',
      'platform.hospitalApplications.approve',
      'platform.hospitalApplications.reject',
      'platform.hospitals.lifecycle.read',
      'platform.hospitals.lifecycle.manage',
    ] as const) {
      expect(hasPermission('PLATFORM_ADMIN', permission), permission).toBe(true);
      expect(hasPermission('PATIENT', permission), permission).toBe(false);
      expect(hasPermission('DOCTOR', permission), permission).toBe(false);
      expect(hasPermission('RECEPTIONIST', permission), permission).toBe(false);
      expect(hasPermission('HOSPITAL_ADMIN', permission), permission).toBe(false);
    }
  });

  it('platform admins still receive no clinical or tenant-operating permissions', () => {
    expect(hasPermission('PLATFORM_ADMIN', 'hospital.update.own')).toBe(false);
    expect(hasPermission('PLATFORM_ADMIN', 'doctor.profile.read.own')).toBe(false);
    expect(hasPermission('PLATFORM_ADMIN', 'hospital.departments.write.own')).toBe(false);
    expect(hasPermission('PLATFORM_ADMIN', 'hospital.staff.read.own')).toBe(false);
  });
});

describe('application state machine contract', () => {
  it('matches the specified transition table exactly', () => {
    expect(APPLICATION_TRANSITIONS).toEqual({
      DRAFT: ['SUBMITTED', 'WITHDRAWN'],
      SUBMITTED: ['UNDER_REVIEW', 'WITHDRAWN'],
      UNDER_REVIEW: ['CHANGES_REQUESTED', 'APPROVED', 'REJECTED'],
      CHANGES_REQUESTED: ['SUBMITTED', 'WITHDRAWN'],
      APPROVED: [],
      REJECTED: [],
      WITHDRAWN: [],
    });
  });

  it('parameterized: allows listed transitions and forbids unlisted ones', () => {
    for (const from of HOSPITAL_APPLICATION_STATUSES) {
      for (const to of HOSPITAL_APPLICATION_STATUSES) {
        const allowed = APPLICATION_TRANSITIONS[from].includes(to);
        expect(canTransitionApplication(from, to), `${from} -> ${to}`).toBe(allowed);
        expect(canTransitionApplicationRoles(from, to), `${from} -> ${to}`).toBe(allowed);
      }
    }
  });

  it('terminal states have no outgoing transitions', () => {
    for (const terminal of ['APPROVED', 'REJECTED', 'WITHDRAWN'] as const) {
      expect(APPLICATION_TRANSITIONS[terminal]).toEqual([]);
    }
  });
});

describe('hospital lifecycle state machine contract', () => {
  it('allows only the specified lifecycle transitions', () => {
    const cases: Array<[Parameters<typeof canTransitionLifecycleRoles>[0], string, boolean]> = [
      ['ACTIVE', 'SUSPENDED', true],
      ['ACTIVE', 'DISABLED', true],
      ['ACTIVE', 'ACTIVE', false],
      ['SUSPENDED', 'ACTIVE', true],
      ['SUSPENDED', 'DISABLED', true],
      ['SUSPENDED', 'SUSPENDED', false],
      ['DISABLED', 'ACTIVE', true],
      ['DISABLED', 'SUSPENDED', false],
      ['DISABLED', 'DISABLED', false],
      ['ONBOARDING', 'ACTIVE', false],
      ['ONBOARDING', 'SUSPENDED', false],
      ['ONBOARDING', 'DISABLED', false],
    ];
    for (const [from, to, expected] of cases) {
      expect(
        canTransitionLifecycleRoles(from, to as Parameters<typeof canTransitionLifecycleRoles>[1]),
        `${from} -> ${to}`,
      ).toBe(expected);
      expect(canTransitionHospitalLifecycle(from, to as 'ACTIVE'), `${from} -> ${to}`).toBe(
        expected,
      );
    }
  });
});

describe('hospital application schemas', () => {
  const baseDraft = {
    organizationName: 'Test Hospital Alpha',
    organizationType: 'GENERAL_HOSPITAL' as const,
  };

  it('accepts a partial draft with only step-1 fields', () => {
    expect(createHospitalApplicationSchema.parse(baseDraft)).toMatchObject(baseDraft);
  });

  it('accepts a complete draft', () => {
    const parsed = createHospitalApplicationSchema.parse({
      ...baseDraft,
      contactPersonName: 'Asha Rao',
      contactEmail: 'contact@alpha.example',
      contactPhone: '+91 90000 12345',
      addressLine1: '1 Main Street',
      addressLine2: 'Block B',
      city: 'Chennai',
      stateRegion: 'Tamil Nadu',
      postalCode: '600001',
      country: 'India',
      timeZone: 'Asia/Kolkata',
      website: 'https://alpha.example',
      registrationReference: 'TN-REG-001',
      description: 'A synthetic test hospital.',
    });
    expect(parsed.city).toBe('Chennai');
  });

  it('requires an explanation when organization type is OTHER', () => {
    expect(
      createHospitalApplicationSchema.safeParse({
        organizationName: 'Odd Care',
        organizationType: 'OTHER',
      }).success,
    ).toBe(false);
    expect(
      createHospitalApplicationSchema.safeParse({
        organizationName: 'Odd Care',
        organizationType: 'OTHER',
        otherTypeDescription: 'Community hospice',
      }).success,
    ).toBe(true);
  });

  it('rejects review-metadata mass assignment on create and update', () => {
    for (const smuggled of ['status', 'version', 'reviewerId', 'createdHospitalId', 'id']) {
      expect(
        createHospitalApplicationSchema.safeParse({ ...baseDraft, [smuggled]: 'x' }).success,
        smuggled,
      ).toBe(false);
      expect(
        updateHospitalApplicationSchema.safeParse({
          expectedVersion: 1,
          organizationName: 'New Name',
          [smuggled]: 'x',
        }).success,
        smuggled,
      ).toBe(false);
    }
  });

  it('update requires expectedVersion and at least one field', () => {
    expect(
      updateHospitalApplicationSchema.safeParse({ organizationName: 'New Name' }).success,
    ).toBe(false);
    expect(updateHospitalApplicationSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(
      updateHospitalApplicationSchema.safeParse({
        expectedVersion: 2,
        city: 'Madurai',
      }).success,
    ).toBe(true);
  });

  it('submit requires explicit authority + privacy confirmations', () => {
    expect(
      submitHospitalApplicationSchema.parse({
        expectedVersion: 1,
        confirmAuthority: true,
        acknowledgePrivacy: true,
      }).confirmAuthority,
    ).toBe(true);
    expect(
      submitHospitalApplicationSchema.safeParse({
        expectedVersion: 1,
        confirmAuthority: false,
        acknowledgePrivacy: true,
      }).success,
    ).toBe(false);
    expect(submitHospitalApplicationSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
  });

  it('validates IANA time zones', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
    expect(
      createHospitalApplicationSchema.safeParse({ ...baseDraft, timeZone: 'Mars/Olympus' }).success,
    ).toBe(false);
  });

  it('rejects invalid emails, phones and websites', () => {
    expect(
      createHospitalApplicationSchema.safeParse({ ...baseDraft, contactEmail: 'nope' }).success,
    ).toBe(false);
    expect(
      createHospitalApplicationSchema.safeParse({ ...baseDraft, contactPhone: 'call-me' }).success,
    ).toBe(false);
    expect(
      createHospitalApplicationSchema.safeParse({ ...baseDraft, website: 'not a url' }).success,
    ).toBe(false);
  });

  it('review schemas require meaningful messages and expectedVersion', () => {
    expect(requestChangesSchema.safeParse({ expectedVersion: 1, message: 'short' }).success).toBe(
      false,
    );
    expect(
      requestChangesSchema.safeParse({
        expectedVersion: 1,
        message: 'Please add the missing postal code.',
      }).success,
    ).toBe(true);
    expect(rejectApplicationSchema.safeParse({ expectedVersion: 1, reason: 'no' }).success).toBe(
      false,
    );
    expect(
      rejectApplicationSchema.safeParse({
        expectedVersion: 1,
        reason: 'Documentation does not match the organization.',
      }).success,
    ).toBe(true);
    expect(
      approveApplicationSchema.safeParse({ expectedVersion: 1, status: 'APPROVED' }).success,
    ).toBe(false);
  });

  it('lifecycle transitions require target status, reason and version', () => {
    expect(
      hospitalLifecycleTransitionSchema.parse({
        targetStatus: 'SUSPENDED',
        reason: 'Awaiting document verification.',
        expectedVersion: 3,
      }).targetStatus,
    ).toBe('SUSPENDED');
    expect(
      hospitalLifecycleTransitionSchema.safeParse({
        targetStatus: 'ONBOARDING',
        reason: 'Awaiting document verification.',
        expectedVersion: 3,
      }).success,
    ).toBe(false);
    expect(
      hospitalLifecycleTransitionSchema.safeParse({
        targetStatus: 'DISABLED',
        reason: 'brief',
        expectedVersion: 3,
      }).success,
    ).toBe(false);
  });
});
