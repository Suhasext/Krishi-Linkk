import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { HydratedDocument } from 'mongoose';
import type { Role } from '@krishilink/shared';
import type { AppConfig } from '../config';
import { AppError } from '../http/envelope';
import { User, type UserDoc } from '../models/user';
import { verifyAccessToken } from './tokens';

export type AuthUser = HydratedDocument<UserDoc>;

export function getUser(res: Response): AuthUser {
  const user = res.locals.user as AuthUser | undefined;
  if (!user) throw new AppError('UNAUTHENTICATED');
  return user;
}

/** Requires a valid bearer token and loads the user, so suspension takes effect immediately. */
export function authenticate(config: AppConfig): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (res.locals.user) return next();
      const header = req.header('authorization');
      const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
      const claims = token ? verifyAccessToken(config, token) : null;
      if (!claims) throw new AppError('UNAUTHENTICATED');

      const user = await User.findById(claims.sub);
      if (!user || user.status === 'DELETED') throw new AppError('UNAUTHENTICATED');
      if (user.status === 'SUSPENDED') throw new AppError('ACCOUNT_SUSPENDED');

      res.locals.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Role guard. Must run after `authenticate`. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (_req, res, next) => {
    try {
      const user = getUser(res);
      if (!roles.includes(user.role)) throw new AppError('FORBIDDEN', { reason: 'ROLE' });
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Wraps an async route handler so rejected promises reach the error middleware. */
export function handler(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res).catch(next);
  };
}
