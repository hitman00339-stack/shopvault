import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthPayload {
  userId: string;
  email: string;
  name: string;
  role: 'user' | 'mediator' | 'admin';
  mediatorStatus?: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

function getJwtSecret(): string {
  return process.env.JWT_SECRET || 'shapvault-super-secret-key';
}

function getJwtExpiresIn(): jwt.SignOptions['expiresIn'] {
  const configured = process.env.JWT_EXPIRES_IN?.trim();
  return (configured || '30d') as jwt.SignOptions['expiresIn'];
}

export function signToken(payload: AuthPayload): string {
  const normalizedPayload: AuthPayload = {
    ...payload,
    role: payload.role.toLowerCase() as 'user' | 'mediator' | 'admin',
  };
  return jwt.sign(normalizedPayload, getJwtSecret(), {
    expiresIn: getJwtExpiresIn(),
  });
}

export function signSignupVerificationToken(email: string): string {
  return jwt.sign(
    { email: email.trim().toLowerCase(), purpose: 'signup-otp' },
    getJwtSecret(),
    { expiresIn: '15m' },
  );
}

export function verifySignupVerificationToken(token: string): string | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as {
      email?: string;
      purpose?: string;
    };
    if (decoded.purpose !== 'signup-otp' || typeof decoded.email !== 'string') {
      return null;
    }
    return decoded.email.trim().toLowerCase();
  } catch {
    return null;
  }
}

export function authenticate(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AuthPayload;
    req.user = {
      ...decoded,
      role: decoded.role.toLowerCase() as 'user' | 'mediator' | 'admin',
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireRole(...roles: Array<'user' | 'mediator' | 'admin'>) {
  const allowed = roles.map((r) => r.toLowerCase());
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.user.role.toLowerCase())) {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    next();
  };
}
