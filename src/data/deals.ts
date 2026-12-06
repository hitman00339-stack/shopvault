export type DealStatus = 'Active' | 'Pending' | 'Completed' | 'Disputed';

export interface DealCounterparty {
  name: string;
  role: 'Seller' | 'Buyer' | 'Verified Partner';
  rating: string;
}

export interface DealTimelineEntry {
  label: string;
  timestamp: string;
  detail: string;
}

export interface Deal {
  id: string;
  title: string;
  category: string;
  image: string;
  price: string;
  originalPrice: string;
  status: DealStatus;
  counterparty: DealCounterparty;
  urgencyLabel: string;
  location: string;
  description: string;
  terms: string[];
  timeline: DealTimelineEntry[];
}

export interface ThreadMessage {
  id: string;
  sender: 'user' | 'mediator' | 'system' | 'internal';
  author: string;
  body: string;
  timestamp: string;
}

// TODO: wire to API
export const DISCOVER_LOCATIONS = [
  'Bengaluru, IN',
  'Mumbai, IN',
  'Delhi NCR, IN',
  'San Francisco, US',
  'London, UK',
];

// TODO: wire to API
export const FEATURED_DEAL: Deal = {
  id: 'deal-studio-01',
  title: 'Focal Alpha Twin Studio Monitors (Matched Pair)',
  category: 'Pro Audio',
  image: 'https://images.unsplash.com/photo-1545454675-3531b543be5d?w=800&q=80',
  price: '₹64,990',
  originalPrice: '₹94,990',
  status: 'Active',
  counterparty: {
    name: 'Kiran Audio Lab',
    role: 'Verified Partner',
    rating: '4.9',
  },
  urgencyLabel: '3h left · 2 units',
  location: 'Bengaluru, IN',
  description:
    'Factory-calibrated pair of active studio reference monitors with acoustic isolation pads, balanced XLR cables, and escrow-protected inspection window.',
  terms: [
    'Funds remain in ShapVault escrow for 48 hours after courier delivery.',
    'Includes 14-day functional verification guarantee backed by mediator review.',
    'Original packaging and calibration certificate must match serial numbers.',
  ],
  timeline: [
    {
      label: 'Escrow listing verified',
      timestamp: 'Today, 09:15',
      detail: 'Serial numbers and partner invoice confirmed by ShapVault.',
    },
    {
      label: 'Reserve window open',
      timestamp: 'Today, 10:00',
      detail: 'Instant claim holds stock for 15 minutes during handoff.',
    },
    {
      label: 'Protected payout',
      timestamp: 'Upon inspection',
      detail: 'Released automatically or paused immediately if a dispute is opened.',
    },
  ],
};

// TODO: wire to API
export const ACTIVE_DEALS: Deal[] = [
  {
    id: 'deal-kbd-02',
    title: 'Keychron Q1 Pro CNC Aluminum Keyboard',
    category: 'Workstation',
    image: 'https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?w=800&q=80',
    price: '₹10,999',
    originalPrice: '₹16,999',
    status: 'Active',
    counterparty: {
      name: 'Nadia Patel',
      role: 'Seller',
      rating: '4.8',
    },
    urgencyLabel: 'Ends in 6h',
    location: 'Bengaluru, IN',
    description:
      'QMK/VIA wireless mechanical keyboard with lubed tactile switches, PBT keycaps, and coiled aviator cable.',
    terms: [
      '48-hour switch and Bluetooth pairing test window.',
      'Courier pickup insured via ShapVault standard shield.',
    ],
    timeline: [
      {
        label: 'Listed by verified seller',
        timestamp: 'Yesterday, 19:40',
        detail: 'Condition photos reviewed and approved.',
      },
      {
        label: 'Price drop applied',
        timestamp: 'Today, 08:30',
        detail: 'Reduced by 15% for quick settlement.',
      },
    ],
  },
  {
    id: 'deal-cam-03',
    title: 'Fujifilm X100V Weather-Sealed Kit',
    category: 'Imaging',
    image: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800&q=80',
    price: '₹89,990',
    originalPrice: '₹1,14,990',
    status: 'Active',
    counterparty: {
      name: 'Arjun Menon',
      role: 'Verified Partner',
      rating: '5.0',
    },
    urgencyLabel: '1 unit left',
    location: 'Mumbai, IN',
    description:
      'Low shutter count (1,400 actuations) with AR-coated adapter ring, weather filter, and two genuine batteries.',
    terms: [
      'Shutter actuation log verified at handoff.',
      'Escrow release requires buyer confirmation.',
    ],
    timeline: [
      {
        label: 'Inspection passed',
        timestamp: 'Today, 07:50',
        detail: 'Optics and sensor dust check cleared.',
      },
    ],
  },
  {
    id: 'deal-lamp-04',
    title: 'BenQ ScreenBar Halo Asymmetric Monitor Light',
    category: 'Desk',
    image: 'https://images.unsplash.com/photo-1593640495253-23196b27a87f?w=800&q=80',
    price: '₹8,990',
    originalPrice: '₹12,990',
    status: 'Active',
    counterparty: {
      name: 'Rhea Kapoor',
      role: 'Seller',
      rating: '4.9',
    },
    urgencyLabel: '5h remaining',
    location: 'Delhi NCR, IN',
    description:
      'Wireless rotary dial controller, front and rear ambient bias lighting, zero screen glare.',
    terms: [
      'Includes original magnetic counterweight and USB-C power adapter.',
      'Protected 48-hour escrow confirmation.',
    ],
    timeline: [
      {
        label: 'Active listing',
        timestamp: 'Today, 06:20',
        detail: 'Ready for same-day dispatch.',
      },
    ],
  },
  {
    id: 'deal-dac-05',
    title: 'Schiit Modius Balanced Desktop DAC',
    category: 'Pro Audio',
    image: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80',
    price: '₹13,499',
    originalPrice: '₹18,999',
    status: 'Active',
    counterparty: {
      name: 'Kiran Audio Lab',
      role: 'Verified Partner',
      rating: '4.9',
    },
    urgencyLabel: 'Ends tonight',
    location: 'Bengaluru, IN',
    description:
      'AKM-based balanced DAC with Unison USB input, XLR and RCA simultaneous outputs, matte black finish.',
    terms: [
      'Balanced XLR output verified under load.',
      '7-day hardware protection covered in escrow.',
    ],
    timeline: [
      {
        label: 'Bench verified',
        timestamp: 'Yesterday, 15:10',
        detail: 'Noise floor and USB lock confirmed.',
      },
    ],
  },
];

// TODO: wire to API
export const SAVED_DEALS: Deal[] = [ACTIVE_DEALS[1], ACTIVE_DEALS[3]];

// TODO: wire to API
export const RECENT_DEALS: Deal[] = [FEATURED_DEAL, ACTIVE_DEALS[0], ACTIVE_DEALS[2]];

// TODO: wire to API
export const MY_DEALS: Deal[] = [
  FEATURED_DEAL,
  {
    ...ACTIVE_DEALS[0],
    id: 'deal-pending-06',
    title: 'Sony WH-1000XM5 Reference Bundle',
    status: 'Pending',
    urgencyLabel: 'Awaiting courier',
    price: '₹24,990',
  },
  {
    ...ACTIVE_DEALS[1],
    id: 'deal-disp-08',
    title: 'Fujifilm X100V Weather-Sealed Kit',
    status: 'Disputed',
    urgencyLabel: 'Mediator assigned',
    price: '₹89,990',
  },
];

// TODO: wire to API
export const ALL_DEALS_BY_ID: Record<string, Deal> = [
  FEATURED_DEAL,
  ...ACTIVE_DEALS,
  ...MY_DEALS,
].reduce<Record<string, Deal>>((acc, deal) => {
  acc[deal.id] = deal;
  return acc;
}, {});

// TODO: wire to API
export const INITIAL_THREAD_MESSAGES: Record<string, ThreadMessage[]> = {
  'deal-disp-08': [
    {
      id: 'm-1',
      sender: 'system',
      author: 'System',
      body: 'Escrow paused · Dispute #SV-408 opened',
      timestamp: '10:04',
    },
    {
      id: 'm-2',
      sender: 'user',
      author: 'You',
      body: 'The weather-sealing adapter ring was missing from the box when the courier arrived.',
      timestamp: '10:06',
    },
    {
      id: 'm-3',
      sender: 'mediator',
      author: 'Elena Vance (Mediator)',
      body: 'Thanks for flagging this immediately. I have paused payout and requested unboxing photos plus the seller dispatch manifest.',
      timestamp: '10:11',
    },
    {
      id: 'm-4',
      sender: 'system',
      author: 'System',
      body: 'Seller uploaded dispatch manifest · 10:18',
      timestamp: '10:18',
    },
    {
      id: 'm-5',
      sender: 'mediator',
      author: 'Elena Vance (Mediator)',
      body: 'The seller confirmed the adapter ring shipped in a secondary pouch. Can you check if a tracking sub-label was issued, or would you prefer a partial credit?',
      timestamp: '10:24',
    },
  ],
};
