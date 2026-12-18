import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { users, companyProfiles, sessions } from '../../db/schema.ts';
import {
  companyRegisterSchema,
  customerRegisterSchema,
  loginSchema,
  firebaseAuthSchema,
} from '../validators/schemas.ts';
import {
  generateSessionToken,
  hashSessionToken,
} from '../crypto/cryptoService.ts';
import {
  AuthRequest,
  SESSION_TTL_MS,
  setSessionCookie,
  clearSessionCookie,
  resolveAuthUser,
} from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';

const router = Router();
const BCRYPT_ROUNDS = 10;

async function createSessionForUser(userId: string) {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    userId,
    tokenHash,
    expiresAt,
  });
  return rawToken;
}

router.post('/company/register', async (req, res, next) => {
  try {
    const input = companyRegisterSchema.parse(req.body);
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existing.length > 0) {
      throw new AppError('An account with this email already exists.', 409);
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          name: input.name || input.companyName,
          email: input.email,
          passwordHash,
          role: 'COMPANY',
        })
        .returning();

      const [company] = await tx
        .insert(companyProfiles)
        .values({
          userId: user.id,
          companyName: input.companyName,
          companyDescription: input.companyDescription || '',
        })
        .returning();

      return { user, company };
    });

    const rawToken = await createSessionForUser(created.user.id);
    setSessionCookie(req, res, rawToken);

    res.status(201).json({
      user: {
        id: created.user.id,
        name: created.user.name,
        email: created.user.email,
        role: created.user.role,
        companyProfile: {
          id: created.company.id,
          companyName: created.company.companyName,
          companyDescription: created.company.companyDescription,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/customer/register', async (req, res, next) => {
  try {
    const input = customerRegisterSchema.parse(req.body);
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existing.length > 0) {
      throw new AppError('An account with this email already exists.', 409);
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const [user] = await db
      .insert(users)
      .values({
        name: input.name,
        email: input.email,
        passwordHash,
        role: 'CUSTOMER',
      })
      .returning();

    const rawToken = await createSessionForUser(user.id);
    setSessionCookie(req, res, rawToken);

    res.status(201).json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        companyProfile: null,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        passwordHash: users.passwordHash,
        role: users.role,
        companyId: companyProfiles.id,
        companyName: companyProfiles.companyName,
        companyDescription: companyProfiles.companyDescription,
      })
      .from(users)
      .leftJoin(companyProfiles, eq(companyProfiles.userId, users.id))
      .where(eq(users.email, input.email))
      .limit(1);

    const user = rows[0];
    const storedHash = user?.passwordHash;
    if (!user || !storedHash) {
      throw new AppError('Invalid email address or password.', 401);
    }

    const valid = await bcrypt.compare(input.password, storedHash);
    if (!valid) {
      throw new AppError('Invalid email address or password.', 401);
    }

    if (input.expectedRole && user.role !== input.expectedRole) {
      throw new AppError(
        `This account is registered as a ${user.role.toLowerCase()} account. Please sign in through the ${user.role === 'COMPANY' ? 'Company' : 'Customer'} Portal.`,
        403
      );
    }

    const rawToken = await createSessionForUser(user.id);
    setSessionCookie(req, res, rawToken);

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        companyProfile: user.companyId
          ? {
              id: user.companyId,
              companyName: user.companyName!,
              companyDescription: user.companyDescription || '',
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/firebase', async (req, res, next) => {
  try {
    if (!adminAuth) {
      throw new AppError('Google Sign-In is not configured for this deployment.', 503);
    }
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new AppError('Missing Firebase ID token.', 401);
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email) {
      throw new AppError('Google account must include a verified email address.', 400);
    }
    const input = firebaseAuthSchema.parse(req.body);
    const normalizedEmail = decoded.email.toLowerCase();

    const existingRows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        firebaseUid: users.firebaseUid,
        companyId: companyProfiles.id,
        companyName: companyProfiles.companyName,
        companyDescription: companyProfiles.companyDescription,
      })
      .from(users)
      .leftJoin(companyProfiles, eq(companyProfiles.userId, users.id))
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    let userPayload;

    if (existingRows.length > 0) {
      const existing = existingRows[0];
      if (existing.role !== input.role) {
        throw new AppError(
          `This email is already registered as a ${existing.role.toLowerCase()} account.`,
          403
        );
      }
      if (!existing.firebaseUid) {
        await db
          .update(users)
          .set({ firebaseUid: decoded.uid, updatedAt: new Date() })
          .where(eq(users.id, existing.id));
      }
      userPayload = {
        id: existing.id,
        name: existing.name,
        email: existing.email,
        role: existing.role,
        companyProfile: existing.companyId
          ? {
              id: existing.companyId,
              companyName: existing.companyName!,
              companyDescription: existing.companyDescription || '',
            }
          : null,
      };
    } else {
      const displayName = decoded.name || normalizedEmail.split('@')[0];
      const created = await db.transaction(async (tx) => {
        const [newUser] = await tx
          .insert(users)
          .values({
            name: displayName,
            email: normalizedEmail,
            firebaseUid: decoded.uid,
            role: input.role,
          })
          .returning();

        let company = null;
        if (input.role === 'COMPANY') {
          const [c] = await tx
            .insert(companyProfiles)
            .values({
              userId: newUser.id,
              companyName: input.companyName || `${displayName} Manufacturing`,
              companyDescription: input.companyDescription || '',
            })
            .returning();
          company = c;
        }
        return { newUser, company };
      });

      userPayload = {
        id: created.newUser.id,
        name: created.newUser.name,
        email: created.newUser.email,
        role: created.newUser.role,
        companyProfile: created.company
          ? {
              id: created.company.id,
              companyName: created.company.companyName,
              companyDescription: created.company.companyDescription,
            }
          : null,
      };
    }

    const rawToken = await createSessionForUser(userPayload.id);
    setSessionCookie(req, res, rawToken);
    res.json({ user: userPayload });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', async (req: AuthRequest, res, next) => {
  try {
    await resolveAuthUser(req);
    if (req.sessionTokenHash) {
      await db.delete(sessions).where(eq(sessions.tokenHash, req.sessionTokenHash));
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get('/me', async (req: AuthRequest, res, next) => {
  try {
    const user = await resolveAuthUser(req);
    res.json({ user: user ?? null });
  } catch (error) {
    next(error);
  }
});

export default router;
