import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth.middleware.js';
import { ForbiddenError } from '../shared/errors.js';

export function requirePermission(...required: string[]) {
  return (req: AuthRequest, _res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) return next(new ForbiddenError('Not authenticated'));

    if (user.role === 'ADMIN') return next();
    // Op Manager runs Accounts (reports, expenses) whatever the role table says; deleting stays with Admin/BDM
    if (user.role === 'OP_MANAGER' && required.every((p) => ['customers:read', 'customers:create', 'customers:update', 'users:read'].includes(p))) return next();
    // Sales Head can delete leads (single and bulk), limited to their own and their team's leads by the lead scope
    if (user.role === 'SALES_HEAD' && required.every((p) => p === 'leads:delete')) return next();

    const ok = required.every((perm) => {
      if (user.permissions.has(perm)) return true;
      const [mod] = perm.split(':');
      return user.permissions.has(`${mod}:*`);
    });

    if (!ok) {
      return next(
        new ForbiddenError(`Missing permission: ${required.join(', ')}`)
      );
    }
    next();
  };
}
