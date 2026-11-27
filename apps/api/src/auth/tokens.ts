import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import type { Role } from '@krishilink/shared';
import type { AppConfig } from '../config';
import { RefreshToken } from '../models/user';

export const REFRESH_COOKIE = 'krishilink_refresh';

interface AccessClaims {
  sub: string;
  role: Role;
}

export function signAccessToken(
  config: AppConfig,
  user: { _id: Types.ObjectId; role: Role },
): string {
  const claims: AccessClaims = { sub: String(user._id), role: user.role };
  return jwt.sign(claims, config.jwtSecret, { expiresIn: config.accessTokenTtlSeconds });
}

export function verifyAccessToken(config: AppConfig, token: string): AccessClaims | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === 'string') return null;
    const { sub, role } = decoded as Partial<AccessClaims>;
    return typeof sub === 'string' && typeof role === 'string' ? { sub, role } : null;
  } catch {
    return null;
  }
}

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

function cookieOptions(config: AppConfig): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    path: '/api/v1/auth',
    maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  };
}

/** Creates a refresh token, stores only its hash, and sets it as an httpOnly cookie. */
export async function issueRefreshToken(
  config: AppConfig,
  res: Response,
  userId: Types.ObjectId,
): Promise<void> {
  const token = randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
  await RefreshToken.create({ userId, tokenHash: hashToken(token), expiresAt });
  res.cookie(REFRESH_COOKIE, token, cookieOptions(config));
}

export function clearRefreshCookie(config: AppConfig, res: Response): void {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    path: '/api/v1/auth',
  });
}

export type RotationResult = { ok: true; userId: Types.ObjectId } | { ok: false };

/**
 * Validates and rotates a refresh token. Presenting an already-revoked token is treated as
 * theft: every refresh token of that user is revoked.
 */
export async function rotateRefreshToken(
  config: AppConfig,
  res: Response,
  token: string | undefined,
): Promise<RotationResult> {
  if (!token) return { ok: false };
  const record = await RefreshToken.findOne({ tokenHash: hashToken(token) });
  if (!record) return { ok: false };
  if (record.revokedAt) {
    await RefreshToken.updateMany(
      { userId: record.userId, revokedAt: null },
      { revokedAt: new Date() },
    );
    return { ok: false };
  }
  if (record.expiresAt.getTime() <= Date.now()) return { ok: false };

  // Atomic claim so two parallel refreshes cannot both succeed.
  const claimed = await RefreshToken.findOneAndUpdate(
    { _id: record._id, revokedAt: null },
    { revokedAt: new Date() },
  );
  if (!claimed) return { ok: false };

  await issueRefreshToken(config, res, record.userId);
  return { ok: true, userId: record.userId };
}

export async function revokeRefreshToken(token: string | undefined): Promise<void> {
  if (!token) return;
  await RefreshToken.updateOne(
    { tokenHash: hashToken(token), revokedAt: null },
    { revokedAt: new Date() },
  );
}

export async function revokeAllRefreshTokens(userId: Types.ObjectId): Promise<void> {
  await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
}
