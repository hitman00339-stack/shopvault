import type { Prisma, PrismaClient } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export type ReferralActorType =
  | 'SYSTEM'
  | 'PARTICIPANT'
  | 'ADMIN'
  | 'WHATSAPP_WEBHOOK';

export async function logReferralStatusHistory(
  db: DbClient,
  params: {
    campaignId: string;
    participantId?: string | null;
    referralId?: string | null;
    fromState?: string | null;
    toState: string;
    actorType: ReferralActorType;
    actorId?: string | null;
    note?: string | null;
    metaJson?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await db.referralStatusHistory.create({
    data: {
      campaignId: params.campaignId,
      participantId: params.participantId ?? null,
      referralId: params.referralId ?? null,
      fromState: params.fromState ?? null,
      toState: params.toState,
      actorType: params.actorType,
      actorId: params.actorId ?? null,
      note: params.note ?? null,
      metaJson: params.metaJson,
    },
  });
}

export async function logReferralAdminAudit(
  db: DbClient,
  params: {
    campaignId?: string | null;
    adminUserId: string;
    adminEmail?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
    metaJson?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await db.referralAdminAuditLog.create({
    data: {
      campaignId: params.campaignId ?? null,
      adminUserId: params.adminUserId,
      adminEmail: params.adminEmail ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      summary: params.summary,
      metaJson: params.metaJson,
    },
  });
}
