import crypto from 'node:crypto';
import { Router } from 'express';
import { eq, and, desc, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  companyProfiles,
  orderItems,
  orders,
  productListings,
  productUnits,
  pufCalibrationSettings,
  pufPoseTemplates,
  pufSeals,
  pufVerificationResults,
  pufVerificationSessions,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireCustomer, requireAction } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import {
  pufChallengeStartSchema,
  pufChallengeSubmitSchema,
} from '../validators/schemas.ts';
import {
  CHALLENGE_POSES_COUNT,
  DEFAULT_PUF_CALIBRATION,
  PUF_ALGORITHM_VERSION,
  PUF_POSE_DEFINITIONS,
  PUF_POSE_MAP,
} from '../puf/pufPoseCatalog.ts';
import {
  matchChallengeAgainstPoseTemplates,
  type PufCalibrationConfig,
  type PufFeatureBundle,
  type PufReferenceStats,
} from '../puf/pufVisionEngine.ts';
import { timingSafeEqualHex } from '../crypto/cryptoService.ts';
import type {
  PufPoseId,
  PufPoseScoreBreakdown,
  PufVerificationOutcome,
} from '../../types/index.ts';

const router = Router();
router.use(requireAuth, requireCustomer);

const CHALLENGE_TTL_MS = 10 * 60 * 1000;

function generatePufReference(): string {
  return `TMPUF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function selectRandomChallengePoses(): PufPoseId[] {
  const pool: PufPoseId[] = PUF_POSE_DEFINITIONS.map((p) => p.poseId);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, CHALLENGE_POSES_COUNT);
}

router.post('/challenge/start', requireAction('customer:verify:puf'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const input = pufChallengeStartSchema.parse(req.body);

    const rows = await db
      .select({
        orderItemId: orderItems.id,
        orderId: orders.id,
        orderCustomerId: orders.customerId,
        orderStatus: orders.status,
        productUnitId: orderItems.productUnitId,
        pufSealId: orderItems.pufSealId,
        pufTemplateCommitment: orderItems.pufTemplateCommitment,
        dualLayerStatus: orderItems.dualLayerStatus,
        verificationStatus: orderItems.verificationStatus,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(eq(orderItems.id, input.orderItemId))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('Order item not found.', 404);
    }

    const item = rows[0];
    if (item.orderCustomerId !== customerId) {
      throw new AppError('Access denied. You do not own this order.', 403);
    }
    if (!['DELIVERED', 'VERIFIED'].includes(item.orderStatus)) {
      throw new AppError('Confirm order delivery before starting optical PUF verification.', 400);
    }
    if (!item.pufSealId || !item.pufTemplateCommitment) {
      throw new AppError(
        'This unit is not bound to an enrolled optical PUF seal. Digital QR verification is sufficient.',
        400
      );
    }
    if (item.dualLayerStatus === 'PENDING') {
      throw new AppError(
        'Complete Layer 1 cryptographic QR identity verification before optical PUF challenge.',
        400
      );
    }
    if (
      item.verificationStatus === 'VERIFIED' &&
      item.dualLayerStatus === 'DUAL_LAYER_VERIFICATION_PASSED'
    ) {
      throw new AppError('Dual-layer verification has already passed for this order item.', 409);
    }

    const sealRows = await db
      .select()
      .from(pufSeals)
      .where(eq(pufSeals.id, item.pufSealId))
      .limit(1);

    if (sealRows.length === 0 || sealRows[0].enrollmentStatus !== 'ENROLLED') {
      throw new AppError(
        'The optical PUF seal on this unit is revoked or not enrolled.',
        422,
        'SEAL_NOT_ENROLLED'
      );
    }

    const seal = sealRows[0];
    if (!timingSafeEqualHex(seal.templateCommitment, item.pufTemplateCommitment)) {
      throw new AppError(
        'Template commitment mismatch detected between order item and manufacturer seal.',
        409,
        'TEMPLATE_COMMITMENT_MISMATCH'
      );
    }

    const selectedPoses = selectRandomChallengePoses();
    const sessionToken = crypto.randomBytes(24).toString('hex');
    const challengeNonce = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

    await db.insert(pufVerificationSessions).values({
      sessionToken,
      customerId,
      orderId: item.orderId,
      orderItemId: item.orderItemId,
      productUnitId: item.productUnitId,
      pufSealId: seal.id,
      challengeNonce,
      requestedPoses: JSON.stringify(selectedPoses),
      submittedImageHashes: '[]',
      consumed: 0,
      expiresAt,
    });

    res.status(201).json({
      challenge: {
        sessionToken,
        challengeNonce,
        requestedPoses: selectedPoses.map((poseId) => PUF_POSE_MAP[poseId]),
        expiresAt: expiresAt.toISOString(),
        sealCode: seal.sealCode,
        algorithmVersion: seal.algorithmVersion,
        templateCommitment: seal.templateCommitment,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/challenge/submit', requireAction('customer:verify:puf'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const input = pufChallengeSubmitSchema.parse(req.body);

    const outcome = await db.transaction(async (tx) => {
      const lockSession = await tx.execute(sql`
        SELECT id
        FROM puf_verification_sessions
        WHERE session_token = ${input.sessionToken}
        FOR UPDATE
      `);

      if (lockSession.rows.length === 0) {
        throw new AppError('Optical PUF challenge session not found.', 404);
      }

      const sessRows = await tx
        .select()
        .from(pufVerificationSessions)
        .where(eq(pufVerificationSessions.sessionToken, input.sessionToken))
        .limit(1);

      const session = sessRows[0];
      if (!session || session.customerId !== customerId) {
        throw new AppError('Access denied for this PUF challenge session.', 403);
      }

      if (session.challengeNonce !== input.challengeNonce) {
        throw new AppError('Invalid challenge nonce.', 400);
      }

      const orderItemRows = await tx
        .select({
          id: orderItems.id,
          orderId: orderItems.orderId,
          productUnitId: orderItems.productUnitId,
          pufSealId: orderItems.pufSealId,
          pufTemplateCommitment: orderItems.pufTemplateCommitment,
          dualLayerStatus: orderItems.dualLayerStatus,
        })
        .from(orderItems)
        .where(eq(orderItems.id, session.orderItemId))
        .limit(1);

      const orderItem = orderItemRows[0];
      if (!orderItem) {
        throw new AppError('Order item not found.', 404);
      }

      const saveTerminalResult = async (params: {
        physicalStatus: string;
        overallDualStatus: PufVerificationOutcome;
        overallScore: number;
        perPoseScores: PufPoseScoreBreakdown[];
        geometryStatus: string;
        imageQualityStatus: string;
        decisionReason: string;
        sealCode?: string | null;
        templateCommitment?: string | null;
      }) => {
        const ref = generatePufReference();
        const now = new Date();
        const [saved] = await tx
          .insert(pufVerificationResults)
          .values({
            sessionId: session.id,
            customerId,
            orderItemId: orderItem.id,
            pufSealId: session.pufSealId,
            digitalVerificationStatus: 'VERIFIED',
            physicalVerificationStatus: params.physicalStatus,
            overallDualStatus: params.overallDualStatus,
            overallScore: params.overallScore,
            perPoseScores: JSON.stringify(params.perPoseScores),
            geometryStatus: params.geometryStatus,
            imageQualityStatus: params.imageQualityStatus,
            algorithmVersion: PUF_ALGORITHM_VERSION,
            decisionReason: params.decisionReason,
            verificationReference: ref,
            verifiedAt: now,
          })
          .returning();

        return {
          id: saved.id,
          verificationReference: saved.verificationReference,
          orderItemId: saved.orderItemId,
          pufSealId: saved.pufSealId,
          sealCode: params.sealCode ?? null,
          digitalVerificationStatus: saved.digitalVerificationStatus,
          physicalVerificationStatus: saved.physicalVerificationStatus,
          overallDualStatus: saved.overallDualStatus as PufVerificationOutcome,
          overallScore: saved.overallScore,
          perPoseScores: params.perPoseScores,
          geometryStatus: saved.geometryStatus,
          imageQualityStatus: saved.imageQualityStatus,
          algorithmVersion: saved.algorithmVersion,
          decisionReason: saved.decisionReason,
          templateCommitment: params.templateCommitment ?? null,
          verifiedAt: saved.verifiedAt.toISOString(),
        };
      };

      // 1. Anti-replay check: session already consumed
      if (session.consumed === 1) {
        const report = await saveTerminalResult({
          physicalStatus: 'FAILED',
          overallDualStatus: 'REPLAY_SUSPECTED',
          overallScore: 0,
          perPoseScores: [],
          geometryStatus: 'UNCHECKED',
          imageQualityStatus: 'UNCHECKED',
          decisionReason:
            'Replay suspected: this single-use PUF challenge session token was already consumed.',
        });
        return { httpStatus: 409, report };
      }

      // 2. Expiry check
      if (new Date() > session.expiresAt) {
        await tx
          .update(pufVerificationSessions)
          .set({ consumed: 1 })
          .where(eq(pufVerificationSessions.id, session.id));

        const report = await saveTerminalResult({
          physicalStatus: 'FAILED',
          overallDualStatus: 'CHALLENGE_EXPIRED',
          overallScore: 0,
          perPoseScores: [],
          geometryStatus: 'UNCHECKED',
          imageQualityStatus: 'UNCHECKED',
          decisionReason:
            'PUF challenge session expired before completion. Please request a fresh 3-pose challenge.',
        });
        return { httpStatus: 410, report };
      }

      // 3. Exact 3 requested poses check
      const requestedPoses = JSON.parse(session.requestedPoses) as PufPoseId[];
      const submittedPoseSet = new Set(input.captures.map((c) => c.poseId));
      if (
        submittedPoseSet.size !== requestedPoses.length ||
        !requestedPoses.every((p) => submittedPoseSet.has(p))
      ) {
        throw new AppError(
          `Submitted captures must exactly match the 3 challenged orientations: ${requestedPoses.join(', ')}.`,
          400
        );
      }

      // 4. Verify seal status & SHA-256 template commitment binding
      const sealRows = session.pufSealId
        ? await tx
            .select()
            .from(pufSeals)
            .where(eq(pufSeals.id, session.pufSealId))
            .limit(1)
        : [];

      const seal = sealRows[0];
      if (!seal || seal.enrollmentStatus !== 'ENROLLED') {
        await tx
          .update(pufVerificationSessions)
          .set({ consumed: 1 })
          .where(eq(pufVerificationSessions.id, session.id));

        const report = await saveTerminalResult({
          physicalStatus: 'FAILED',
          overallDualStatus: 'SEAL_NOT_ENROLLED',
          overallScore: 0,
          perPoseScores: [],
          geometryStatus: 'UNCHECKED',
          imageQualityStatus: 'UNCHECKED',
          decisionReason:
            'The manufacturer PUF seal associated with this item has been revoked or is not enrolled.',
        });
        return { httpStatus: 200, report };
      }

      if (
        !orderItem.pufTemplateCommitment ||
        !timingSafeEqualHex(seal.templateCommitment, orderItem.pufTemplateCommitment)
      ) {
        await tx
          .update(pufVerificationSessions)
          .set({ consumed: 1 })
          .where(eq(pufVerificationSessions.id, session.id));

        const report = await saveTerminalResult({
          physicalStatus: 'FAILED',
          overallDualStatus: 'PHYSICAL_SEAL_MISMATCH',
          overallScore: 0,
          perPoseScores: [],
          geometryStatus: 'MISALIGNED',
          imageQualityStatus: 'UNCHECKED',
          decisionReason:
            'Security commitment mismatch: active seal template commitment differs from the template bound at order allocation.',
          sealCode: seal.sealCode,
          templateCommitment: seal.templateCommitment,
        });
        return { httpStatus: 200, report };
      }

      // 5. Load calibration & enrolled 10 pose templates
      const calibRows = await tx
        .select()
        .from(pufCalibrationSettings)
        .where(eq(pufCalibrationSettings.companyId, seal.manufacturerId))
        .orderBy(desc(pufCalibrationSettings.isDefault))
        .limit(1);

      const calibration: PufCalibrationConfig = calibRows[0]
        ? {
            weightGeometric: calibRows[0].weightGeometric,
            weightTexture: calibRows[0].weightTexture,
            weightStructural: calibRows[0].weightStructural,
            weightReflectance: calibRows[0].weightReflectance,
            passThreshold: calibRows[0].passThreshold,
            inconclusiveThreshold: calibRows[0].inconclusiveThreshold,
            minSharpnessScore: calibRows[0].minSharpnessScore,
            maxGlareRatio: calibRows[0].maxGlareRatio,
          }
        : DEFAULT_PUF_CALIBRATION;

      const templateRows = await tx
        .select()
        .from(pufPoseTemplates)
        .where(eq(pufPoseTemplates.sealId, seal.id));

      // Gather previous challenge frame hashes submitted for this orderItem to block replay across sessions
      const priorSessions = await tx
        .select({ submittedImageHashes: pufVerificationSessions.submittedImageHashes })
        .from(pufVerificationSessions)
        .where(eq(pufVerificationSessions.orderItemId, orderItem.id));

      const priorImageHashes = new Set<string>();
      for (const ps of priorSessions) {
        try {
          const parsed = JSON.parse(ps.submittedImageHashes) as string[];
          for (const h of parsed) priorImageHashes.add(h);
        } catch {
          // ignore malformed historical string
        }
      }

      // 6. Execute real CV quality check, replay hash check & feature matching on all 3 captures
      const perPoseScores: PufPoseScoreBreakdown[] = [];
      const currentHashes: string[] = [];
      const currentHashSet = new Set<string>();
      const qualityReasons: string[] = [];
      let duplicateFrameDetected = false;
      let anyPoseUnaligned = false;

      for (const poseId of requestedPoses) {
        const cap = input.captures.find((c) => c.poseId === poseId)!;
        const poseTemplates = templateRows
          .filter((t) => t.poseId === poseId)
          .map((t) => ({
            sampleIndex: t.sampleIndex,
            featureBundle: JSON.parse(t.featureDescriptors) as PufFeatureBundle,
            referenceStats: JSON.parse(t.referenceStatistics) as PufReferenceStats,
          }));

        if (poseTemplates.length === 0) {
          throw new AppError(`Missing enrolled templates for challenged pose ${poseId}.`, 500);
        }

        const matched = matchChallengeAgainstPoseTemplates({
          poseId,
          imageDataUrl: cap.imageDataUrl,
          poseTemplates,
          calibration,
        });

        if (
          currentHashSet.has(matched.imageSha256) ||
          priorImageHashes.has(matched.imageSha256)
        ) {
          duplicateFrameDetected = true;
        }
        currentHashSet.add(matched.imageSha256);
        currentHashes.push(matched.imageSha256);

        if (!matched.quality.passed) {
          qualityReasons.push(
            `${PUF_POSE_MAP[poseId].shortLabel}: ${matched.quality.reasons.join(' ')}`
          );
        }
        if (!matched.breakdown.poseAligned) {
          anyPoseUnaligned = true;
        }
        perPoseScores.push(matched.breakdown);
      }

      // Mark session consumed & persist submitted frame hashes
      await tx
        .update(pufVerificationSessions)
        .set({
          consumed: 1,
          submittedImageHashes: JSON.stringify(currentHashes),
        })
        .where(eq(pufVerificationSessions.id, session.id));

      const avgScore = Math.round(
        perPoseScores.reduce((acc, s) => acc + s.overallPoseScore, 0) /
          Math.max(1, perPoseScores.length)
      );
      const anyGeomMisaligned = perPoseScores.some((s) => s.geometryStatus === 'MISALIGNED');
      const geometryStatus = anyGeomMisaligned ? 'MISALIGNED' : 'ALIGNED';
      const imageQualityStatus = qualityReasons.length === 0 ? 'PASSED' : 'INSUFFICIENT';

      // 7. Determine dual-layer outcome
      if (duplicateFrameDetected) {
        const report = await saveTerminalResult({
          physicalStatus: 'FAILED',
          overallDualStatus: 'REPLAY_SUSPECTED',
          overallScore: avgScore,
          perPoseScores,
          geometryStatus,
          imageQualityStatus,
          decisionReason:
            'Replay suspected: identical raw image frame hash detected across challenge poses or prior session.',
          sealCode: seal.sealCode,
          templateCommitment: seal.templateCommitment,
        });
        return { httpStatus: 200, report };
      }

      if (qualityReasons.length > 0) {
        await tx
          .update(orderItems)
          .set({ dualLayerStatus: 'CAPTURE_QUALITY_INSUFFICIENT' })
          .where(eq(orderItems.id, orderItem.id));

        const report = await saveTerminalResult({
          physicalStatus: 'INCONCLUSIVE',
          overallDualStatus: 'CAPTURE_QUALITY_INSUFFICIENT',
          overallScore: avgScore,
          perPoseScores,
          geometryStatus,
          imageQualityStatus: 'INSUFFICIENT',
          decisionReason: `Capture quality check failed (${qualityReasons[0]}). Please start a new challenge and recapture.`,
          sealCode: seal.sealCode,
          templateCommitment: seal.templateCommitment,
        });
        return { httpStatus: 200, report };
      }

      if (anyPoseUnaligned) {
        await tx
          .update(orderItems)
          .set({ dualLayerStatus: 'POSE_ALIGNMENT_FAILED' })
          .where(eq(orderItems.id, orderItem.id));

        const report = await saveTerminalResult({
          physicalStatus: 'INCONCLUSIVE',
          overallDualStatus: 'POSE_ALIGNMENT_FAILED',
          overallScore: avgScore,
          perPoseScores,
          geometryStatus,
          imageQualityStatus,
          decisionReason:
            'Viewing orientation did not align with the challenged camera tilt angles. Please retry.',
          sealCode: seal.sealCode,
          templateCommitment: seal.templateCommitment,
        });
        return { httpStatus: 200, report };
      }

      if (avgScore >= calibration.passThreshold) {
        const now = new Date();
        await tx
          .update(orderItems)
          .set({
            verificationStatus: 'VERIFIED',
            dualLayerStatus: 'DUAL_LAYER_VERIFICATION_PASSED',
            verifiedAt: now,
          })
          .where(eq(orderItems.id, orderItem.id));

        await tx
          .update(productUnits)
          .set({ status: 'VERIFIED', verifiedAt: now })
          .where(eq(productUnits.id, orderItem.productUnitId));

        const siblingItems = await tx
          .select({
            id: orderItems.id,
            verificationStatus: orderItems.verificationStatus,
          })
          .from(orderItems)
          .where(eq(orderItems.orderId, orderItem.orderId));

        const allVerified = siblingItems.every(
          (s) => s.id === orderItem.id || s.verificationStatus === 'VERIFIED'
        );
        if (allVerified) {
          await tx
            .update(orders)
            .set({ status: 'VERIFIED', updatedAt: now })
            .where(eq(orders.id, orderItem.orderId));
        }

        const report = await saveTerminalResult({
          physicalStatus: 'VERIFIED',
          overallDualStatus: 'DUAL_LAYER_VERIFICATION_PASSED',
          overallScore: avgScore,
          perPoseScores,
          geometryStatus,
          imageQualityStatus,
          decisionReason: `Dual-layer authentication passed. QR identity validated and 3/3 optical PUF challenge poses scored ${avgScore}/1000 (threshold >= ${calibration.passThreshold}).`,
          sealCode: seal.sealCode,
          templateCommitment: seal.templateCommitment,
        });

        return { httpStatus: 200, report };
      }

      await tx
        .update(orderItems)
        .set({ dualLayerStatus: 'PHYSICAL_SEAL_MISMATCH' })
        .where(eq(orderItems.id, orderItem.id));

      const report = await saveTerminalResult({
        physicalStatus: 'FAILED',
        overallDualStatus: 'PHYSICAL_SEAL_MISMATCH',
        overallScore: avgScore,
        perPoseScores,
        geometryStatus,
        imageQualityStatus,
        decisionReason: `Physical optical seal mismatch. 3-pose CV similarity score ${avgScore}/1000 fell below calibration pass threshold (${calibration.passThreshold}).`,
        sealCode: seal.sealCode,
        templateCommitment: seal.templateCommitment,
      });

      return { httpStatus: 200, report };
    });

    res.status(outcome.httpStatus).json({ report: outcome.report });
  } catch (error) {
    if (error instanceof Error && /Image/i.test(error.message)) {
      next(new AppError(error.message, 400));
      return;
    }
    next(error);
  }
});

router.get('/results', requireAction('customer:verifications:read'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const rows = await db
      .select({
        id: pufVerificationResults.id,
        verificationReference: pufVerificationResults.verificationReference,
        orderItemId: pufVerificationResults.orderItemId,
        pufSealId: pufVerificationResults.pufSealId,
        sealCode: pufSeals.sealCode,
        digitalVerificationStatus: pufVerificationResults.digitalVerificationStatus,
        physicalVerificationStatus: pufVerificationResults.physicalVerificationStatus,
        overallDualStatus: pufVerificationResults.overallDualStatus,
        overallScore: pufVerificationResults.overallScore,
        perPoseScores: pufVerificationResults.perPoseScores,
        geometryStatus: pufVerificationResults.geometryStatus,
        imageQualityStatus: pufVerificationResults.imageQualityStatus,
        algorithmVersion: pufVerificationResults.algorithmVersion,
        decisionReason: pufVerificationResults.decisionReason,
        templateCommitment: pufSeals.templateCommitment,
        verifiedAt: pufVerificationResults.verifiedAt,
        orderNumber: orders.orderNumber,
        serialNumber: productUnits.serialNumber,
        productName: productListings.name,
        brand: productListings.brand,
        companyName: companyProfiles.companyName,
      })
      .from(pufVerificationResults)
      .innerJoin(orderItems, eq(pufVerificationResults.orderItemId, orderItems.id))
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
      .leftJoin(pufSeals, eq(pufVerificationResults.pufSealId, pufSeals.id))
      .where(eq(pufVerificationResults.customerId, customerId))
      .orderBy(desc(pufVerificationResults.verifiedAt));

    res.json({
      results: rows.map((r) => ({
        ...r,
        perPoseScores: JSON.parse(r.perPoseScores) as PufPoseScoreBreakdown[],
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/results/:id/report', requireAction('customer:verifications:read'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const id = String(req.params.id);

    const rows = await db
      .select({
        id: pufVerificationResults.id,
        customerId: pufVerificationResults.customerId,
        verificationReference: pufVerificationResults.verificationReference,
        digitalVerificationStatus: pufVerificationResults.digitalVerificationStatus,
        physicalVerificationStatus: pufVerificationResults.physicalVerificationStatus,
        overallDualStatus: pufVerificationResults.overallDualStatus,
        overallScore: pufVerificationResults.overallScore,
        perPoseScores: pufVerificationResults.perPoseScores,
        geometryStatus: pufVerificationResults.geometryStatus,
        imageQualityStatus: pufVerificationResults.imageQualityStatus,
        algorithmVersion: pufVerificationResults.algorithmVersion,
        decisionReason: pufVerificationResults.decisionReason,
        verifiedAt: pufVerificationResults.verifiedAt,
        sealCode: pufSeals.sealCode,
        templateCommitment: pufSeals.templateCommitment,
        orderNumber: orders.orderNumber,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        unitCode: productUnits.unitCode,
        productName: productListings.name,
        brand: productListings.brand,
        companyName: companyProfiles.companyName,
      })
      .from(pufVerificationResults)
      .innerJoin(orderItems, eq(pufVerificationResults.orderItemId, orderItems.id))
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
      .leftJoin(pufSeals, eq(pufVerificationResults.pufSealId, pufSeals.id))
      .where(eq(pufVerificationResults.id, id))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('Dual-layer verification report not found.', 404);
    }
    const r = rows[0];
    if (r.customerId !== customerId) {
      throw new AppError('Access denied.', 403);
    }

    const perPose = JSON.parse(r.perPoseScores) as PufPoseScoreBreakdown[];
    const lines = [
      '====================================================================',
      '        TRUSTMART DUAL-LAYER CRYPTOGRAPHIC + OPTICAL PUF REPORT     ',
      '====================================================================',
      `Dual-Layer Verdict:     ${r.overallDualStatus}`,
      `Verification Reference: ${r.verificationReference}`,
      `Timestamp (UTC):        ${r.verifiedAt.toISOString()}`,
      `Order Number:           ${r.orderNumber}`,
      `Product / Brand:        ${r.productName} (${r.brand} / ${r.companyName})`,
      `Serial / Unit Code:     ${r.serialNumber} / ${r.unitCode}`,
      `PUF Seal Code:          ${r.sealCode || 'N/A'}`,
      `Template Commitment:    ${r.templateCommitment || 'N/A'}`,
      `Digital QR Layer:       ${r.digitalVerificationStatus}`,
      `Physical Optical Layer: ${r.physicalVerificationStatus}`,
      `Overall CV Score:       ${r.overallScore} / 1000`,
      `Geometry / Quality:     ${r.geometryStatus} / ${r.imageQualityStatus}`,
      `Algorithm Version:      ${r.algorithmVersion}`,
      '--------------------------------------------------------------------',
      'Challenged Pose Breakdown:',
      ...perPose.map(
        (p) =>
          `  - ${p.poseId} (tpl #${p.sampleIndexMatched}): score=${p.overallPoseScore}/1000 [geo=${p.geometricScore}, tex=${p.textureScore}, str=${p.structuralScore}, refl=${p.reflectanceScore}] geom=${p.geometryStatus}`
      ),
      '--------------------------------------------------------------------',
      `Decision Reason: ${r.decisionReason}`,
      '====================================================================',
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="TrustMart-DualLayer-${r.verificationReference}.txt"`
    );
    res.send(lines);
  } catch (error) {
    next(error);
  }
});

export default router;
