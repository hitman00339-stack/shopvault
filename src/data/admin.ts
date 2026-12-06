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
  role: 'User' | 'Mediator';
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

// TODO: wire to API
export const ADMIN_KPIS: AdminKpi[] = [
  {
    label: 'Active users',
    value: '12,480',
    trend: 'up',
    delta: '+8.4%',
    tone: 'success',
  },
  {
    label: 'GMV (30d)',
    value: '$482,900',
    trend: 'up',
    delta: '+12.1%',
    tone: 'success',
  },
  {
    label: 'Open disputes',
    value: '14',
    trend: 'down',
    delta: '-3 vs last wk',
    tone: 'warning',
  },
  {
    label: 'Mediator SLA',
    value: '96.4%',
    trend: 'up',
    delta: '+1.2%',
    tone: 'info',
  },
];

// TODO: wire to API
export const VOLUME_SERIES: VolumePoint[] = [
  { day: 'Mon', gmvK: 54, disputes: 4 },
  { day: 'Tue', gmvK: 62, disputes: 3 },
  { day: 'Wed', gmvK: 58, disputes: 5 },
  { day: 'Thu', gmvK: 76, disputes: 2 },
  { day: 'Fri', gmvK: 84, disputes: 3 },
  { day: 'Sat', gmvK: 72, disputes: 2 },
  { day: 'Sun', gmvK: 91, disputes: 1 },
];

// TODO: wire to API
export const MEDIATOR_LOAD: MediatorLoadItem[] = [
  { id: 'med-1', name: 'Elena Vance', openCases: 5, resolvedWeek: 12, slaRate: '98%' },
  { id: 'med-2', name: 'Rohan Iyer', openCases: 4, resolvedWeek: 9, slaRate: '96%' },
  { id: 'med-3', name: 'Clara Park', openCases: 5, resolvedWeek: 8, slaRate: '94%' },
];

// TODO: wire to API
export const RECENT_SIGNUPS: RecentSignupItem[] = [
  { id: 'sig-1', name: 'Aarav Mehta', role: 'User', joined: '18m ago', status: 'Active' },
  { id: 'sig-2', name: 'Sana Qureshi', role: 'Mediator', joined: '1h ago', status: 'Pending' },
  { id: 'sig-3', name: 'Marcus Cole', role: 'User', joined: '3h ago', status: 'Active' },
];

// TODO: wire to API
export const ADMIN_USERS: AdminUserRecord[] = [
  {
    id: 'usr-101',
    name: 'Elena Vance',
    email: 'elena.vance@shapvault.local',
    role: 'Mediator',
    status: 'Active',
    dealsCount: 84,
    volume: '$94,200',
  },
  {
    id: 'usr-102',
    name: 'Kiran Audio Lab',
    email: 'desk@kiranaudio.local',
    role: 'User',
    status: 'Active',
    dealsCount: 41,
    volume: '$38,450',
  },
  {
    id: 'usr-103',
    name: 'Sana Qureshi',
    email: 'sana.q@shapvault.local',
    role: 'Mediator',
    status: 'Pending',
    dealsCount: 0,
    volume: '$0',
  },
  {
    id: 'usr-104',
    name: 'Vikram Nair',
    email: 'vikram.n@example.local',
    role: 'User',
    status: 'Suspended',
    dealsCount: 6,
    volume: '$2,140',
  },
];

// TODO: wire to API
export const ADMIN_DEALS_LEDGER: AdminDealRecord[] = [
  {
    id: 'ld-901',
    reference: 'SV-901',
    title: 'Focal Alpha Twin Studio Monitors',
    buyer: 'Maya Lin',
    seller: 'Kiran Audio Lab',
    amount: '$780.00',
    fee: '$23.40',
    status: 'Active',
    updatedAt: '10:20',
  },
  {
    id: 'ld-902',
    reference: 'SV-902',
    title: 'Fujifilm X100V Weather-Sealed Kit',
    buyer: 'Maya Lin',
    seller: 'Arjun Menon',
    amount: '$1,090.00',
    fee: '$32.70',
    status: 'Disputed',
    updatedAt: '09:45',
  },
  {
    id: 'ld-903',
    reference: 'SV-903',
    title: 'Sony WH-1000XM5 Reference Bundle',
    buyer: 'Dev Kapoor',
    seller: 'Nadia Patel',
    amount: '$245.00',
    fee: '$7.35',
    status: 'Pending',
    updatedAt: '08:12',
  },
  {
    id: 'ld-904',
    reference: 'SV-904',
    title: 'Schiit Modius Balanced Desktop DAC',
    buyer: 'Liam Chen',
    seller: 'Kiran Audio Lab',
    amount: '$165.00',
    fee: '$4.95',
    status: 'Completed',
    updatedAt: 'Yesterday',
  },
];

// TODO: wire to API
export const INITIAL_MEDIATOR_PERMISSIONS: RolePermission[] = [
  {
    id: 'perm-freeze',
    label: 'Freeze escrow payouts',
    description: 'Allow mediators to pause settlement immediately when evidence is contested.',
    enabled: true,
  },
  {
    id: 'perm-partial',
    label: 'Issue partial credits up to $250',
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
