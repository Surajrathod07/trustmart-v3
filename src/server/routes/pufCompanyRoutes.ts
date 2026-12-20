import crypto from 'node:crypto';
import { Router } from 'express';
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  productListings,
  productUnits,
  pufCalibrationSettings,
  pufPoseTemplates,
  pufSeals,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireCompany, requireAction } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import {
  pufCalibrationUpdateSchema,
  pufEnrollUnitSchema,
  pufQualityCheckSchema,
} from '../validators/schemas.ts';
import {
  DEFAULT_PUF_CALIBRATION,
  PUF_ALGORITHM_VERSION,
  PUF_POSE_DEFINITIONS,
  PUF_POSE_MAP,
  PUF_TEMPLATE_VERSION,
} from '../puf/pufPoseCatalog.ts';
import {
  analyzeImageQuality,
  computePufTemplateCommitment,
  decodeImageDataUrl,
  extractPufFeatures,
  type PufCalibrationConfig,
} from '../puf/pufVisionEngine.ts';
import type { PufPoseId } from '../../types/index.ts';

const router = Router();
router.use(requireAuth, requireCompany);

async function getCompanyCalibration(companyId: string) {
  const rows = await db
    .select()
    .from(pufCalibrationSettings)
    .where(eq(pufCalibrationSettings.companyId, companyId))
    .orderBy(desc(pufCalibrationSettings.isDefault))
    .limit(1);

  if (rows.length > 0) {
    return rows[0];
  }

  const [created] = await db
    .insert(pufCalibrationSettings)
    .values({
      companyId,
      ...DEFAULT_PUF_CALIBRATION,
      isDefault: 1,
    })
    .returning();

  return created;
}

function toCalibrationConfig(row: typeof pufCalibrationSettings.$inferSelect): PufCalibrationConfig {
  return {
    weightGeometric: row.weightGeometric,
    weightTexture: row.weightTexture,
    weightStructural: row.weightStructural,
    weightReflectance: row.weightReflectance,
    passThreshold: row.passThreshold,
    inconclusiveThreshold: row.inconclusiveThreshold,
    minSharpnessScore: row.minSharpnessScore,
    maxGlareRatio: row.maxGlareRatio,
  };
}

function generateSealCode(): string {
  return `PUF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

router.get('/poses', requireAction('checkpoint:puf:poses:read'), (_req, res) => {
  res.json({
    poses: PUF_POSE_DEFINITIONS,
    samplesPerPose: 2,
    totalRequiredImages: 10,
    algorithmVersion: PUF_ALGORITHM_VERSION,
    templateVersion: PUF_TEMPLATE_VERSION,
  });
});

router.get('/calibration', requireAction('cp1:puf:calibration:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const row = await getCompanyCalibration(companyId);
    res.json({ calibration: row });
  } catch (error) {
    next(error);
  }
});

router.patch('/calibration', requireAction('cp1:puf:calibration:write'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const input = pufCalibrationUpdateSchema.parse(req.body);
    const existing = await getCompanyCalibration(companyId);

    const [updated] = await db
      .update(pufCalibrationSettings)
      .set({
        calibrationName: input.calibrationName,
        weightGeometric: input.weightGeometric,
        weightTexture: input.weightTexture,
        weightStructural: input.weightStructural,
        weightReflectance: input.weightReflectance,
        passThreshold: input.passThreshold,
        inconclusiveThreshold: input.inconclusiveThreshold,
        minSharpnessScore: input.minSharpnessScore,
        maxGlareRatio: input.maxGlareRatio,
        updatedAt: new Date(),
      })
      .where(eq(pufCalibrationSettings.id, existing.id))
      .returning();

    res.json({ calibration: updated });
  } catch (error) {
    next(error);
  }
});

router.post('/quality-check', requireAction('cp1:puf:quality_check'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const input = pufQualityCheckSchema.parse(req.body);
    const calibRow = await getCompanyCalibration(companyId);
    const decoded = decodeImageDataUrl(input.imageDataUrl);
    const quality = analyzeImageQuality(
      decoded.roi128,
      input.poseId,
      toCalibrationConfig(calibRow)
    );
    res.json({ quality });
  } catch (error) {
    if (error instanceof Error && /Image/i.test(error.message)) {
      next(new AppError(error.message, 400));
      return;
    }
    next(error);
  }
});

router.get('/seals', requireAction('cp1:puf:seals:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const rows = await db
      .select({
        id: pufSeals.id,
        sealCode: pufSeals.sealCode,
        productUnitId: pufSeals.productUnitId,
        unitCode: productUnits.unitCode,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        productName: productListings.name,
        brand: productListings.brand,
        enrollmentStatus: pufSeals.enrollmentStatus,
        enrollmentMode: pufSeals.enrollmentMode,
        templateVersion: pufSeals.templateVersion,
        algorithmVersion: pufSeals.algorithmVersion,
        templateCommitment: pufSeals.templateCommitment,
        calibrationStatus: pufSeals.calibrationStatus,
        sealDescription: pufSeals.sealDescription,
        referenceImageCount: pufSeals.referenceImageCount,
        enrolledAt: pufSeals.enrolledAt,
        revokedAt: pufSeals.revokedAt,
        createdAt: pufSeals.createdAt,
      })
      .from(pufSeals)
      .innerJoin(productUnits, eq(pufSeals.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .where(eq(pufSeals.manufacturerId, companyId))
      .orderBy(desc(pufSeals.createdAt));

    res.json({ seals: rows });
  } catch (error) {
    next(error);
  }
});

router.get('/units/:unitId', requireAction('checkpoint:puf:unit:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const unitId = String(req.params.unitId);

    const unitRows = await db
      .select({
        id: productUnits.id,
        unitCode: productUnits.unitCode,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        status: productUnits.status,
        hasPufSeal: productUnits.hasPufSeal,
        pufSealId: productUnits.pufSealId,
        companyId: productListings.companyId,
        productName: productListings.name,
        brand: productListings.brand,
        category: productListings.category,
      })
      .from(productUnits)
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .where(eq(productUnits.id, unitId))
      .limit(1);

    if (unitRows.length === 0) {
      throw new AppError('Product unit not found.', 404);
    }
    if (unitRows[0].companyId !== companyId) {
      throw new AppError('Access denied. You do not own this product unit.', 403);
    }

    const sealRows = await db
      .select()
      .from(pufSeals)
      .where(eq(pufSeals.productUnitId, unitId))
      .limit(1);

    const seal = sealRows[0] || null;
    const templates = seal
      ? await db
          .select({
            id: pufPoseTemplates.id,
            poseId: pufPoseTemplates.poseId,
            sampleIndex: pufPoseTemplates.sampleIndex,
            targetAnglePitch: pufPoseTemplates.targetAnglePitch,
            targetAngleYaw: pufPoseTemplates.targetAngleYaw,
            estimatedOrientation: pufPoseTemplates.estimatedOrientation,
            qualityScore: pufPoseTemplates.qualityScore,
            imageSha256: pufPoseTemplates.imageSha256,
            cropPreviewDataUrl: pufPoseTemplates.cropPreviewDataUrl,
            qualityMetrics: pufPoseTemplates.qualityMetrics,
            createdAt: pufPoseTemplates.createdAt,
          })
          .from(pufPoseTemplates)
          .where(eq(pufPoseTemplates.sealId, seal.id))
      : [];

    res.json({
      unit: unitRows[0],
      seal: seal
        ? {
            ...seal,
            templates,
          }
        : null,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/units/:unitId/enroll', requireAction('cp1:puf:enroll'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const unitId = String(req.params.unitId);
    const input = pufEnrollUnitSchema.parse(req.body);

    // 1. Validate exact coverage of all 5 poses x 2 samples = 10 distinct slots
    const expectedSlots = new Set<string>();
    for (const def of PUF_POSE_DEFINITIONS) {
      expectedSlots.add(`${def.poseId}#1`);
      expectedSlots.add(`${def.poseId}#2`);
    }

    const seenSlots = new Set<string>();
    for (const cap of input.captures) {
      const key = `${cap.poseId}#${cap.sampleIndex}`;
      if (seenSlots.has(key)) {
        throw new AppError(`Duplicate capture provided for ${key}.`, 400);
      }
      seenSlots.add(key);
    }
    for (const reqKey of expectedSlots) {
      if (!seenSlots.has(reqKey)) {
        throw new AppError(
          `Missing reference capture for ${reqKey}. All 5 orientations x 2 captures (10 images) are required.`,
          400
        );
      }
    }

    // 2. Verify unit ownership and state
    const unitRows = await db
      .select({
        id: productUnits.id,
        unitCode: productUnits.unitCode,
        serialNumber: productUnits.serialNumber,
        status: productUnits.status,
        companyId: productListings.companyId,
        productName: productListings.name,
        brand: productListings.brand,
      })
      .from(productUnits)
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .where(eq(productUnits.id, unitId))
      .limit(1);

    if (unitRows.length === 0) {
      throw new AppError('Product unit not found.', 404);
    }
    const unit = unitRows[0];
    if (unit.companyId !== companyId) {
      throw new AppError('Access denied. You do not own this product unit.', 403);
    }
    if (unit.status === 'REVOKED') {
      throw new AppError('Cannot enroll an optical PUF seal on a revoked unit.', 400);
    }
    if (unit.status !== 'AVAILABLE') {
      throw new AppError(
        `Cannot enroll or re-enroll PUF seal once unit status is ${unit.status}. Enroll before order allocation.`,
        409
      );
    }

    const calibRow = await getCompanyCalibration(companyId);
    const calibConfig = toCalibrationConfig(calibRow);

    // 3. Decode, inspect quality, and extract real CV features for all 10 captures
    const processedTemplates: Array<{
      poseId: PufPoseId;
      sampleIndex: 1 | 2;
      targetAnglePitch: number;
      targetAngleYaw: number;
      estimatedOrientation: string;
      featureDescriptorsJson: string;
      referenceStatisticsJson: string;
      qualityMetricsJson: string;
      qualityScore: number;
      imageSha256: string;
      cropPreviewDataUrl: string;
    }> = [];

    const qualityFailures: string[] = [];

    for (const cap of input.captures) {
      let decoded;
      try {
        decoded = decodeImageDataUrl(cap.imageDataUrl);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid image capture';
        throw new AppError(`${cap.poseId} (#${cap.sampleIndex}): ${msg}`, 400);
      }

      const quality = analyzeImageQuality(decoded.roi128, cap.poseId, calibConfig);
      if (!quality.passed) {
        qualityFailures.push(
          `${PUF_POSE_MAP[cap.poseId].shortLabel} Capture #${cap.sampleIndex}: ${quality.reasons.join(' ')}`
        );
        continue;
      }

      const features = extractPufFeatures(decoded.roi128);
      const poseDef = PUF_POSE_MAP[cap.poseId];

      const referenceStats = {
        sharpnessScore: quality.sharpnessScore,
        glareRatio: quality.glareRatio,
        meanBrightness: quality.meanBrightness,
        contrastStd: quality.contrastStd,
        estimatedPitchDeg: quality.estimatedPitchDeg,
        estimatedYawDeg: quality.estimatedYawDeg,
        poseConsistencyScore: quality.poseConsistencyScore,
        qualityScore: quality.qualityScore,
      };

      processedTemplates.push({
        poseId: cap.poseId,
        sampleIndex: cap.sampleIndex,
        targetAnglePitch: poseDef.targetPitch,
        targetAngleYaw: poseDef.targetYaw,
        estimatedOrientation: quality.orientationLabel,
        featureDescriptorsJson: JSON.stringify(features),
        referenceStatisticsJson: JSON.stringify(referenceStats),
        qualityMetricsJson: JSON.stringify(quality),
        qualityScore: quality.qualityScore,
        imageSha256: decoded.imageSha256,
        cropPreviewDataUrl: decoded.cropPreviewDataUrl,
      });
    }

    if (qualityFailures.length > 0) {
      throw new AppError(
        `Quality validation failed for ${qualityFailures.length} capture(s). Please recapture: ${qualityFailures[0]}`,
        422,
        'CAPTURE_QUALITY_INSUFFICIENT'
      );
    }

    const sealCode = input.sealCode || generateSealCode();
    const templateCommitment = computePufTemplateCommitment({
      sealCode,
      productUnitId: unitId,
      algorithmVersion: PUF_ALGORITHM_VERSION,
      templates: processedTemplates,
    });

    const enrolledSeal = await db.transaction(async (tx) => {
      const existingSeal = await tx
        .select()
        .from(pufSeals)
        .where(eq(pufSeals.productUnitId, unitId))
        .limit(1);

      const now = new Date();
      let sealRecord;

      if (existingSeal.length > 0) {
        const finalCode = input.sealCode || existingSeal[0].sealCode;
        const recomputedCommitment = computePufTemplateCommitment({
          sealCode: finalCode,
          productUnitId: unitId,
          algorithmVersion: PUF_ALGORITHM_VERSION,
          templates: processedTemplates,
        });

        await tx.delete(pufPoseTemplates).where(eq(pufPoseTemplates.sealId, existingSeal[0].id));

        const [updatedSeal] = await tx
          .update(pufSeals)
          .set({
            sealCode: finalCode,
            enrollmentStatus: 'ENROLLED',
            enrollmentMode: input.enrollmentMode,
            templateVersion: PUF_TEMPLATE_VERSION,
            algorithmVersion: PUF_ALGORITHM_VERSION,
            templateCommitment: recomputedCommitment,
            calibrationStatus: 'EXPERIMENTAL_CALIBRATED',
            sealDescription: input.sealDescription || '',
            referenceImageCount: 10,
            enrolledAt: now,
            revokedAt: null,
            updatedAt: now,
          })
          .where(eq(pufSeals.id, existingSeal[0].id))
          .returning();
        sealRecord = updatedSeal;
      } else {
        const [insertedSeal] = await tx
          .insert(pufSeals)
          .values({
            sealCode,
            manufacturerId: companyId,
            productUnitId: unitId,
            enrollmentStatus: 'ENROLLED',
            enrollmentMode: input.enrollmentMode,
            templateVersion: PUF_TEMPLATE_VERSION,
            algorithmVersion: PUF_ALGORITHM_VERSION,
            templateCommitment,
            calibrationStatus: 'EXPERIMENTAL_CALIBRATED',
            sealDescription: input.sealDescription || '',
            referenceImageCount: 10,
            enrolledAt: now,
          })
          .returning();
        sealRecord = insertedSeal;
      }

      const insertedTemplates = await tx
        .insert(pufPoseTemplates)
        .values(
          processedTemplates.map((t) => ({
            sealId: sealRecord.id,
            poseId: t.poseId,
            sampleIndex: t.sampleIndex,
            targetAnglePitch: t.targetAnglePitch,
            targetAngleYaw: t.targetAngleYaw,
            estimatedOrientation: t.estimatedOrientation,
            featureDescriptors: t.featureDescriptorsJson,
            referenceStatistics: t.referenceStatisticsJson,
            qualityMetrics: t.qualityMetricsJson,
            qualityScore: t.qualityScore,
            imageSha256: t.imageSha256,
            cropPreviewDataUrl: t.cropPreviewDataUrl,
          }))
        )
        .returning({
          id: pufPoseTemplates.id,
          poseId: pufPoseTemplates.poseId,
          sampleIndex: pufPoseTemplates.sampleIndex,
          targetAnglePitch: pufPoseTemplates.targetAnglePitch,
          targetAngleYaw: pufPoseTemplates.targetAngleYaw,
          estimatedOrientation: pufPoseTemplates.estimatedOrientation,
          qualityScore: pufPoseTemplates.qualityScore,
          imageSha256: pufPoseTemplates.imageSha256,
          cropPreviewDataUrl: pufPoseTemplates.cropPreviewDataUrl,
          createdAt: pufPoseTemplates.createdAt,
        });

      await tx
        .update(productUnits)
        .set({
          hasPufSeal: 1,
          pufSealId: sealRecord.id,
        })
        .where(eq(productUnits.id, unitId));

      return {
        ...sealRecord,
        templates: insertedTemplates,
      };
    });

    res.status(201).json({ seal: enrolledSeal });
  } catch (error) {
    next(error);
  }
});

router.patch('/seals/:sealId/revoke', requireAction('cp1:puf:seals:revoke'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const sealId = String(req.params.sealId);

    const rows = await db
      .select()
      .from(pufSeals)
      .where(and(eq(pufSeals.id, sealId), eq(pufSeals.manufacturerId, companyId)))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('PUF seal not found or unauthorized.', 404);
    }

    const now = new Date();
    const [updated] = await db
      .update(pufSeals)
      .set({
        enrollmentStatus: 'REVOKED',
        revokedAt: now,
        updatedAt: now,
      })
      .where(eq(pufSeals.id, sealId))
      .returning();

    res.json({ seal: updated });
  } catch (error) {
    next(error);
  }
});

export default router;
