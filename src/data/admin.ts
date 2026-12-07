import type { DealStatus } from './deals';

export interface AdminKpi {
  label: string;
  value: string;
  trend: 'up' | 'down';
  delta: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
}

export interface VolumePoint {
  day: string;
  gmvK: number;
  disputes: number;
}

export interface MediatorLoadItem {
  id: string;
  name: string;
  openCases: number;
  resolvedWeek: number;
  slaRate: string;
}

export interface RecentSignupItem {
  id: string;
  name: string;
  role: 'User' | 'Mediator';
  joined: string;
  status: 'Active' | 'Pending';
}

export type UserStanding = 'Active' | 'Suspended' | 'Pending';

export interface AdminUserRecord {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: 'User' | 'Mediator';
  mediatorStatus?: string;
  status: UserStanding;
  dealsCount: number;
  volume: string;
}

export interface AdminDealRecord {
  id: string;
  reference: string;
  title: string;
  buyer: string;
  seller: string;
  amount: string;
  fee: string;
  status: DealStatus;
  updatedAt: string;
}

export interface RolePermission {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
}

export const ADMIN_KPIS: AdminKpi[] = [];

export const VOLUME_SERIES: VolumePoint[] = [];

export const MEDIATOR_LOAD: MediatorLoadItem[] = [];

export const RECENT_SIGNUPS: RecentSignupItem[] = [];

export const ADMIN_USERS: AdminUserRecord[] = [];

export const ADMIN_DEALS_LEDGER: AdminDealRecord[] = [];

export const INITIAL_MEDIATOR_PERMISSIONS: RolePermission[] = [
  {
    id: 'perm-freeze',
    label: 'Freeze escrow payouts',
    description: 'Allow mediators to pause settlement immediately when evidence is contested.',
    enabled: true,
  },
  {
    id: 'perm-partial',
    label: 'Issue partial credits up to ₹5,000',
    description: 'Permit single-mediator resolution for verified minor accessory discrepancies.',
    enabled: true,
  },
  {
    id: 'perm-escalate',
    label: 'Escalate account suspension',
    description: 'Flag repeat policy violations for two-step administrative review.',
    enabled: false,
  },
];
