import type { ThreadMessage } from './deals';

export type CaseStatus = 'Open' | 'Awaiting response' | 'Escalated' | 'Resolved';

export type MediatorStatus = 'pending' | 'approved' | 'rejected';

export interface MediatorProfile {
  id: string;
  name: string;
  email: string;
  status: MediatorStatus;
  joinedAt: string;
  trustScore: number;
}

export const INITIAL_MEDIATORS: MediatorProfile[] = [
  {
    id: 'med-elena',
    name: 'Elena Vance',
    email: 'elena.vance@shapvault.local',
    status: 'approved',
    joinedAt: '2025-04-12T10:00:00.000Z',
    trustScore: 98,
  },
  {
    id: 'med-rohan',
    name: 'Rohan Iyer',
    email: 'rohan.iyer@shapvault.local',
    status: 'approved',
    joinedAt: '2025-06-19T09:30:00.000Z',
    trustScore: 96,
  },
  {
    id: 'med-sana',
    name: 'Sana Qureshi',
    email: 'sana.qureshi@shapvault.local',
    status: 'approved',
    joinedAt: '2025-09-02T14:15:00.000Z',
    trustScore: 93,
  },
  {
    id: 'med-kabir',
    name: 'Kabir Sethi',
    email: 'kabir.sethi@shapvault.local',
    status: 'pending',
    joinedAt: '2026-12-04T11:20:00.000Z',
    trustScore: 86,
  },
  {
    id: 'med-ananya',
    name: 'Ananya Roy',
    email: 'ananya.roy@shapvault.local',
    status: 'pending',
    joinedAt: '2026-12-05T07:45:00.000Z',
    trustScore: 84,
  },
];

export const AVAILABLE_MEDIATORS = [
  'Elena Vance',
  'Rohan Iyer',
  'Sana Qureshi',
  'Kabir Sethi',
  'Ananya Roy',
] as const;

export interface CaseTimelineEvent {
  id: string;
  label: string;
  actor: string;
  timestamp: string;
  detail: string;
  state: 'resolved' | 'open' | 'pending';
}

export interface EvidenceItem {
  id: string;
  title: string;
  image: string;
  caption: string;
}

export interface DisputeCase {
  id: string;
  caseNumber: string;
  dealTitle: string;
  buyer: string;
  seller: string;
  amount: string;
  status: CaseStatus;
  ageHours: number;
  openedAt: string;
  summary: string;
  evidence: EvidenceItem[];
  timeline: CaseTimelineEvent[];
  log: ThreadMessage[];
}

// TODO: wire to API
export const MEDIATOR_METRICS = [
  {
    label: 'Open disputes',
    value: 14,
    tone: 'danger' as const,
    sparkline: [18, 17, 19, 16, 15, 16, 15, 14],
  },
  {
    label: 'Awaiting response',
    value: 6,
    tone: 'warning' as const,
    sparkline: [9, 8, 10, 7, 8, 7, 6, 6],
  },
  {
    label: 'Resolved this week',
    value: 29,
    tone: 'success' as const,
    sparkline: [14, 16, 18, 21, 22, 25, 27, 29],
  },
];

// TODO: wire to API
export const DISPUTE_CASES: DisputeCase[] = [
  {
    id: 'case-408',
    caseNumber: 'SV-408',
    dealTitle: 'Fujifilm X100V Weather-Sealed Kit',
    buyer: 'Maya Lin',
    seller: 'Arjun Menon',
    amount: '₹89,990',
    status: 'Open',
    ageHours: 26,
    openedAt: '26h ago',
    summary: 'Buyer reported missing weather-sealing adapter ring upon courier unboxing.',
    evidence: [
      {
        id: 'evd-1',
        title: 'Unboxing seal frame',
        image: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800&q=80',
        caption: 'Courier outer tamper tape intact; accessory tray missing adapter ring.',
      },
      {
        id: 'evd-2',
        title: 'Dispatch manifest',
        image: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=800&q=80',
        caption: 'Seller manifest lists secondary pouch weighing 60g.',
      },
    ],
    timeline: [
      {
        id: 'ev-1',
        label: 'Dispute opened by buyer',
        actor: 'Maya Lin',
        timestamp: 'Yesterday, 09:12',
        detail: 'Flagged missing adapter ring inside primary kit parcel.',
        state: 'resolved',
      },
      {
        id: 'ev-2',
        label: 'Escrow payout frozen',
        actor: 'System',
        timestamp: 'Yesterday, 09:13',
        detail: 'Funds locked pending mediator inspection.',
        state: 'resolved',
      },
      {
        id: 'ev-3',
        label: 'Seller submitted manifest',
        actor: 'Arjun Menon',
        timestamp: 'Today, 08:40',
        detail: 'Uploaded courier manifest referencing secondary pouch.',
        state: 'open',
      },
      {
        id: 'ev-4',
        label: 'Final settlement decision',
        actor: 'Elena Vance',
        timestamp: 'Pending',
        detail: 'Awaiting mediator resolution confirmation.',
        state: 'pending',
      },
    ],
    log: [
      {
        id: 'l-1',
        sender: 'system',
        author: 'System',
        body: 'Case SV-408 assigned to Elena Vance',
        timestamp: '09:13',
      },
      {
        id: 'l-2',
        sender: 'user',
        author: 'Maya Lin (Buyer)',
        body: 'The weather-sealing adapter ring was missing from the box when the courier arrived.',
        timestamp: '09:15',
      },
      {
        id: 'l-3',
        sender: 'internal',
        author: 'Elena Vance',
        body: 'Manifest weight shows 1.42 kg vs listed 1.48 kg. Requesting secondary pouch tracking sub-label before issuing partial credit.',
        timestamp: '09:42',
      },
      {
        id: 'l-4',
        sender: 'mediator',
        author: 'Elena Vance (Mediator)',
        body: 'I have paused payout and asked the seller for the secondary pouch sub-label.',
        timestamp: '09:45',
      },
    ],
  },
  {
    id: 'case-412',
    caseNumber: 'SV-412',
    dealTitle: 'Focal Alpha Twin Studio Monitors',
    buyer: 'Dev Kapoor',
    seller: 'Kiran Audio Lab',
    amount: '₹64,990',
    status: 'Awaiting response',
    ageHours: 14,
    openedAt: '14h ago',
    summary: 'Buyer noted minor cabinet scuff on left monitor rear corner.',
    evidence: [
      {
        id: 'evd-21',
        title: 'Rear cabinet macro photo',
        image: 'https://images.unsplash.com/photo-1545454675-3531b543be5d?w=800&q=80',
        caption: 'Cosmetic mark photographed under studio lighting.',
      },
    ],
    timeline: [
      {
        id: 'ev-21',
        label: 'Info requested from buyer',
        actor: 'Elena Vance',
        timestamp: 'Today, 04:10',
        detail: 'Requested acoustic sweep confirmation before partial credit.',
        state: 'open',
      },
    ],
    log: [
      {
        id: 'l-21',
        sender: 'system',
        author: 'System',
        body: 'Case SV-412 opened · Awaiting buyer test confirmation',
        timestamp: '04:10',
      },
    ],
  },
  {
    id: 'case-415',
    caseNumber: 'SV-415',
    dealTitle: 'Keychron Q1 Pro CNC Aluminum Keyboard',
    buyer: 'Samira Rao',
    seller: 'Nadia Patel',
    amount: '₹10,999',
    status: 'Escalated',
    ageHours: 9,
    openedAt: '9h ago',
    summary: 'Bluetooth channel 2 intermittently drops after firmware flash.',
    evidence: [
      {
        id: 'evd-31',
        title: 'Pairing diagnostic log',
        image: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=800&q=80',
        caption: 'Timeout captured on channel 2 after QMK reset.',
      },
    ],
    timeline: [
      {
        id: 'ev-31',
        label: 'Escalated to senior mediator',
        actor: 'Elena Vance',
        timestamp: 'Today, 06:30',
        detail: 'Requires technical firmware reset protocol.',
        state: 'open',
      },
    ],
    log: [
      {
        id: 'l-31',
        sender: 'system',
        author: 'System',
        body: 'Case SV-415 escalated to Senior Mediation Desk',
        timestamp: '06:30',
      },
    ],
  },
  {
    id: 'case-399',
    caseNumber: 'SV-399',
    dealTitle: 'Schiit Modius Balanced Desktop DAC',
    buyer: 'Liam Chen',
    seller: 'Kiran Audio Lab',
    amount: '₹13,499',
    status: 'Resolved',
    ageHours: 48,
    openedAt: '2d ago',
    summary: 'XLR cable omitted from box; ₹1,500 replacement credit accepted by both parties.',
    evidence: [
      {
        id: 'evd-41',
        title: 'Signed credit agreement',
        image: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80',
        caption: 'Both parties signed off on ₹1,500 partial credit.',
      },
    ],
    timeline: [
      {
        id: 'ev-41',
        label: 'Resolved via partial credit',
        actor: 'Elena Vance',
        timestamp: 'Yesterday, 17:20',
        detail: '₹1,500 credited to buyer; remaining ₹11,999 released to seller.',
        state: 'resolved',
      },
    ],
    log: [
      {
        id: 'l-41',
        sender: 'system',
        author: 'System',
        body: 'Case SV-399 resolved · Escrow settled',
        timestamp: '17:20',
      },
    ],
  },
];

export function sortCasesOldestUnresolved(cases: DisputeCase[]): DisputeCase[] {
  return [...cases].sort((a, b) => {
    const aResolved = a.status === 'Resolved' ? 1 : 0;
    const bResolved = b.status === 'Resolved' ? 1 : 0;
    if (aResolved !== bResolved) return aResolved - bResolved;
    return b.ageHours - a.ageHours;
  });
}
