/**
 * Maps Firebase/Api error codes to safe, human-readable messages.
 * Never surfaces raw provider payloads or credential details.
 */
export function friendlyErrorMessage(error: unknown): string {
  const code =
    error !== null && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const message = error instanceof Error ? error.message : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/missing-password':
      return 'Enter your password.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Check your details and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in instead, or use “Forgot password” if you have locked yourself out.';
    case 'auth/weak-password':
      return 'That password is too weak. Use at least 8 characters with a mix of letters and numbers.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was cancelled before it finished.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site or use email sign-in.';
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled. Contact support or use another method.';
    case 'auth/network-request-failed':
      return 'Network problem while contacting the sign-in service. Check your connection and retry.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support if you believe this is an error.';
    case 'auth/unconfigured':
      return 'Sign-in is not configured on this deployment yet. Please try again later.';
    case 'NETWORK_ERROR':
      return 'Cannot reach the VozAvira server. Check your connection and try again.';
    case 'TOKEN_EXPIRED':
    case 'TOKEN_INVALID':
    case 'TOKEN_REVOKED':
      return 'Your session has expired. Please sign in again.';
    case 'EMAIL_NOT_VERIFIED':
      return 'Please verify your email address to continue.';
    case 'ACCOUNT_DISABLED':
      return 'This account has been disabled. Contact support if you believe this is an error.';
    case 'SERVICE_UNAVAILABLE':
      return 'The server sign-in service is unavailable right now. Please try again shortly.';
    case 'HOSPITAL_SUSPENDED':
      return 'This organization is temporarily suspended by the platform. Your other workspaces remain available.';
    case 'HOSPITAL_DISABLED':
      return 'This organization has been disabled by the platform. Contact VozAvira support if you believe this is an error.';
    case 'APPLICATION_VERSION_CONFLICT':
    case 'HOSPITAL_VERSION_CONFLICT':
      return 'This record changed since you loaded it. Reload the page and try again.';
    case 'INVALID_APPLICATION_TRANSITION':
    case 'INVALID_HOSPITAL_TRANSITION':
      return 'That action is not available in the current state. Reload and try again.';
    case 'APPLICATION_NOT_EDITABLE':
      return 'This application can no longer be edited in its current status.';
    case 'APPLICATION_NOT_FOUND':
      return 'Hospital application was not found. It may belong to a different account.';
    case 'HOSPITAL_DUPLICATE_CONFLICT':
      return 'An organization with this registration reference already exists on the platform.';
    case 'HOSPITAL_ADMIN_REQUIRED':
      return 'No eligible active hospital administrator exists, so this organization cannot be reactivated.';
    case 'ACCOUNT_INACTIVE':
      return 'The applicant account is not active and cannot receive an administrator membership.';
    default:
      return message && message.length < 200 ? message : 'Something went wrong. Please try again.';
  }
}

export function errorCode(error: unknown): string {
  return error !== null && typeof error === 'object' && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
}

/** True when an API error means the organization lifecycle blocks tenant access. */
export function isOrganizationRestrictedError(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'HOSPITAL_SUSPENDED' || code === 'HOSPITAL_DISABLED';
}

export function organizationRestrictionCode(
  error: unknown,
): 'HOSPITAL_SUSPENDED' | 'HOSPITAL_DISABLED' | null {
  const code = errorCode(error);
  return code === 'HOSPITAL_SUSPENDED' || code === 'HOSPITAL_DISABLED' ? code : null;
}
