import { Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { prisma } from '../../config/database.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.js';

// PATCH /api/users/:id/password  { password }
// Admin (or CEO) sets a new password for a user. Passwords are stored as bcrypt hashes,
// so old passwords can never be shown; the admin sets a new one and shares it.
export async function setUserPassword(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const actor = req.user!;
    if (!['ADMIN', 'CEO'].includes(actor.role)) throw new ForbiddenError('Only Admin can set passwords');

    const password = req.body?.password;
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      throw new ValidationError('Password must be 8 to 128 characters');
    }

    const target = await prisma.user.findUnique({ where: { id: req.params.id }, include: { role: true } });
    if (!target || target.organizationId !== actor.organizationId) throw new NotFoundError('User not found');
    if (target.id === actor.id) throw new ForbiddenError('Change your own password from your profile');
    if (actor.role === 'CEO' && ['ADMIN', 'CEO'].includes(target.role.name)) {
      throw new ForbiddenError('CEO cannot set passwords for Admin or CEO accounts');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: target.id },
        data: { passwordHash, passwordChangedAt: new Date(), failedLoginAttempts: 0, lockedUntil: null },
      }),
      // Log the user out everywhere so the old password stops working at once
      prisma.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } }),
      prisma.auditLog.create({
        data: {
          userId: actor.id,
          action: 'user.password_set',
          entityType: 'User',
          entityId: target.id,
          metadata: { targetName: target.name },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      }),
    ]);

    res.json({ data: { ok: true } });
  } catch (e) { next(e); }
}
