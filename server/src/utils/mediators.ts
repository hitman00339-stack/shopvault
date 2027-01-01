export interface MediatorSortable {
  name: string;
}

export interface MediatorEligibilityFields {
  role?: string | null;
  mediatorStatus?: string | null;
}

/**
 * Returns true if the mediator name matches "Kaleen" (case-insensitive, trimmed).
 */
export function isKaleenMediatorName(name: string | null | undefined): boolean {
  return String(name ?? '').trim().toLowerCase() === 'kaleen';
}

/**
 * Strict eligibility check for public/user/mediator selection lists:
 * role must be MEDIATOR and mediatorStatus must be APPROVED (case-insensitive).
 */
export function isApprovedMediator(user: MediatorEligibilityFields): boolean {
  const role = String(user.role ?? '').trim().toUpperCase();
  const status = String(user.mediatorStatus ?? '').trim().toUpperCase();
  return role === 'MEDIATOR' && status === 'APPROVED';
}

/**
 * Returns a new array sorted with "Kaleen" pinned first (rank 0, case-insensitive, trimmed),
 * followed by all other mediators alphabetically A-Z (localeCompare, case-insensitive).
 */
export function sortMediatorsKaleenFirst<T extends MediatorSortable>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const aName = String(a.name ?? '').trim();
    const bName = String(b.name ?? '').trim();
    const aRank = isKaleenMediatorName(aName) ? 0 : 1;
    const bRank = isKaleenMediatorName(bName) ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    return aName.localeCompare(bName, undefined, { sensitivity: 'base' });
  });
}
