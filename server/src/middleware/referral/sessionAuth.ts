import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sha256Hex } from '../../utils/referral/crypto';

export interface ReferralParticipantAuth {
  sessionId: string;
  participantId: string;
  campaignId: string;
  normalizedPhone: string;
  fullName: string;
  status: string;
  isSuspended: boolean;
}

export interface ReferralAuthenticatedRequest extends Request {
  referralAuth?: ReferralParticipantAuth;
}

export function extractReferralBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function requireReferralSession(
  req: ReferralAuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const rawToken = extractReferralBearerToken(req);
  if (!rawToken) {
    res.status(401).json({ error: 'Referral session required.' });
    return;
  }

  try {
    const tokenHash = sha256Hex(rawToken);
    const session = await prisma.referralSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        participant: {
          select: {
            id: true,
            campaignId: true,
            normalizedPhone: true,
            fullName: true,
            status: true,
            isSuspended: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      res.status(401).json({ error: 'Referral session expired. Please sign in again.' });
      return;
    }

    if (session.participant.isSuspended) {
      res.status(403).json({
        error: 'This referral account is suspended. Please contact support.',
      });
      return;
    }

    // Best-effort lastUsedAt touch without blocking response latency
    void prisma.referralSession
      .update({
        where: { id: session.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => {});

    req.referralAuth = {
      sessionId: session.id,
      participantId: session.participant.id,
      campaignId: session.participant.campaignId,
      normalizedPhone: session.participant.normalizedPhone,
      fullName: session.participant.fullName,
      status: session.participant.status,
      isSuspended: session.participant.isSuspended,
    };
    next();
  } catch (err) {
    console.error('Referral session verification error:', err);
    res.status(500).json({ error: 'Could not verify referral session.' });
  }
}
