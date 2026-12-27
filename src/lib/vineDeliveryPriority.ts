export type ExpectedSectionVariant =
  | 'delivered'
  | 'today'
  | 'tomorrow'
  | 'upcoming'
  | 'default';

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const MONTH_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

/**
 * Deterministic delivery priority rank for sorting pending Vine parcels:
 *  tier 0: Out for delivery / Arriving today
 *  tier 1: Arriving tomorrow
 *  tier 2: Upcoming parsed date or weekday (ascending days from today)
 *  tier 3: Arriving soon / generic upcoming text
 *  tier 4: Unknown / blank / already delivered
 */
export function getDeliverySortKey(
  eta: string | null | undefined,
  now = new Date(),
): [number, number] {
  const text = (eta ?? '').toLowerCase().trim();
  if (!text) return [4, 9999];
  if (text.includes('delivered')) return [4, 9999];
  if (
    text.includes('out for delivery') ||
    text.includes('arriving today') ||
    text === 'today' ||
    (text.includes('arriving') && /(?:today|by\s+\d)/i.test(text))
  ) {
    return [0, 0];
  }
  if (text.includes('tomorrow')) return [1, 1];

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msPerDay = 86_400_000;

  const dm = text.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/,
  );
  const md = !dm
    ? text.match(
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/,
      )
    : null;

  if (dm || md) {
    const day = parseInt(dm ? dm[1] : md![2], 10);
    const month = MONTH_INDEX[dm ? dm[2] : md![1]];
    if (month !== undefined && Number.isFinite(day) && day >= 1 && day <= 31) {
      let cand = new Date(now.getFullYear(), month, day);
      const daysDiff = Math.round((cand.getTime() - todayStart.getTime()) / msPerDay);
      if (daysDiff < -7) {
        cand = new Date(now.getFullYear() + 1, month, day);
      }
      const finalDiff = Math.round((cand.getTime() - todayStart.getTime()) / msPerDay);
      return [2, Math.max(0, finalDiff)];
    }
  }

  const wd = text.match(
    /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thurs?|fri|sat)\b/,
  );
  if (wd) {
    const targetDay = WEEKDAY_INDEX[wd[1]];
    if (targetDay !== undefined) {
      let delta = (targetDay - todayStart.getDay() + 7) % 7;
      if (delta === 0) delta = 7;
      return [2, delta];
    }
  }

  if (text.includes('arriving')) return [3, 999];
  return [4, 9999];
}

export function isDeliveredEta(eta: string | null | undefined): boolean {
  const text = (eta ?? '').toLowerCase().trim();
  if (!text) return false;
  return /(?:delivered|handed\s+to\s+resident|left\s+near|left\s+at)/i.test(text);
}

function parseEtaDateDiffDays(
  eta: string | null | undefined,
  now = new Date(),
): number | null {
  const text = (eta ?? '').toLowerCase().trim();
  if (!text) return null;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msPerDay = 86_400_000;

  const dm = text.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/,
  );
  const md = !dm
    ? text.match(
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/,
      )
    : null;
  if (!dm && !md) return null;

  const day = parseInt(dm ? dm[1] : md![2], 10);
  const month = MONTH_INDEX[dm ? dm[2] : md![1]];
  if (month === undefined || !Number.isFinite(day) || day < 1 || day > 31) {
    return null;
  }
  let cand = new Date(now.getFullYear(), month, day);
  let diff = Math.round((todayStart.getTime() - cand.getTime()) / msPerDay);
  if (diff < -180) {
    cand = new Date(now.getFullYear() - 1, month, day);
    diff = Math.round((todayStart.getTime() - cand.getTime()) / msPerDay);
  }
  return diff;
}

/**
 * Sort rank for unclaimed "Delivered — Pending Receiver Scan" items:
 *  0 = Delivered today / today's date first, then most recent delivery dates ascending by days ago.
 */
export function getDeliveredSortAgeDays(
  eta: string | null | undefined,
  now = new Date(),
): number {
  const text = (eta ?? '').toLowerCase().trim();
  if (text.includes('today')) return 0;
  const daysAgo = parseEtaDateDiffDays(text, now);
  if (daysAgo !== null && daysAgo >= 0) return daysAgo;
  return 9999;
}

export function getDeliveredBadgeLabel(
  eta: string | null | undefined,
  now = new Date(),
): string {
  const raw = (eta ?? '').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('today')) return 'DELIVERED TODAY';
  const daysAgo = parseEtaDateDiffDays(lower, now);
  if (daysAgo === 0) return 'DELIVERED TODAY';
  const datePart = raw
    .replace(/^delivered\s*(?:on|:)?\s*/i, '')
    .replace(/^handed\s+to\s+resident\s*/i, '')
    .trim();
  if (datePart && datePart.length <= 24) {
    return `DELIVERED: ${datePart.toUpperCase()}`;
  }
  return 'DELIVERED';
}

export function getUrgentEtaBadge(eta: string | null | undefined): string | null {
  const text = (eta ?? '').toLowerCase().trim();
  if (!text || isDeliveredEta(text)) return null;
  if (text.includes('out for delivery')) return 'OUT FOR DELIVERY';
  const tier = getDeliverySortKey(text)[0];
  if (tier === 0) return 'ARRIVING TODAY';
  if (tier === 1) return 'ARRIVING TOMORROW';
  return null;
}

export function groupExpectedByDeliveryPriority<
  T extends { expectedDate?: string | null },
>(items: T[], now = new Date()): {
  deliveredPending: T[];
  todayUrgent: T[];
  tomorrowUrgent: T[];
  upcoming: T[];
} {
  const delivered: Array<{ item: T; idx: number; age: number }> = [];
  const today: Array<{ item: T; idx: number }> = [];
  const tomorrow: Array<{ item: T; idx: number }> = [];
  const upcoming: Array<{ item: T; idx: number; key: [number, number] }> = [];

  items.forEach((item, idx) => {
    if (isDeliveredEta(item.expectedDate)) {
      delivered.push({
        item,
        idx,
        age: getDeliveredSortAgeDays(item.expectedDate, now),
      });
      return;
    }
    const key = getDeliverySortKey(item.expectedDate, now);
    if (key[0] === 0) {
      today.push({ item, idx });
    } else if (key[0] === 1) {
      tomorrow.push({ item, idx });
    } else {
      upcoming.push({ item, idx, key });
    }
  });

  delivered.sort((a, b) => (a.age !== b.age ? a.age - b.age : a.idx - b.idx));
  upcoming.sort((a, b) => {
    if (a.key[0] !== b.key[0]) return a.key[0] - b.key[0];
    if (a.key[1] !== b.key[1]) return a.key[1] - b.key[1];
    return a.idx - b.idx;
  });

  return {
    deliveredPending: delivered.map((d) => d.item),
    todayUrgent: today.map((d) => d.item),
    tomorrowUrgent: tomorrow.map((d) => d.item),
    upcoming: upcoming.map((d) => d.item),
  };
}
