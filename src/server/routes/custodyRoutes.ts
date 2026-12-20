import { Router, type NextFunction, type Response } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  companyMemberships,
  custodyDiscrepancies,
  custodyHandoverEvents,
  facilities,
  orderItems,
  orders,
  productListings,
  productUnits,
  unitCustodyState,
  users,
} from '../../db/schema.ts';
import {
  type AuthRequest,
  requireAction,
  requireAuth,
  requireCompany,
} from '../middleware/auth.ts';
import { recordAccessAuditEvent } from '../auth/auditService.ts';
import { isSchemaMissingError } from '../auth/schemaError.ts';
import {
  hashProductToken,
  parseQrPayload,
  timingSafeEqualHex,
} from '../crypto/cryptoService.ts';
import {
  type CustodyEventType,
  type CustodyStage,
  GENESIS_CUSTODY_HASH,
  STAGE_LABELS,
  type SealCheckStatus,
  computeCustodyEventHash,
  evaluateCustodyTransition,
  verifyCustodyChain,
} from '../custody/custodyEngine.ts';
import type { V4Role } from '../../shared/authRoles.ts';

const router = Router();
router.use(requireAuth, requireCompany);

const handoverEventEnum = z.enum([
  'FACTORY_BOUND',
  'FACTORY_RELEASED',
  'INVENTORY_RECEIVED',
  'INVENTORY_HELD',
  'INVENTORY_RELEASED',
  'DISPATCH_RECEIVED',
  'COURIER_ASSIGNED',
  'DISPATCH_RELEASED',
  'DELIVERY_PICKED_UP',
  'DELIVERY_HANDOVER_VERIFIED',
  'DISCREPANCY_FLAGGED',
]);

const sealCheckEnum = z.enum([
  'NOT_CHECKED',
  'PASSED',
  'MISMATCH',
  'QUALITY_INSUFFICIENT',
  'TAMPERED',
]);

const handoverSchema = z.object({
  productUnitId: z.string().uuid(),
  eventType: handoverEventEnum,
  orderId: z.string().uuid().nullable().optional(),
  toFacilityId: z.string().uuid().nullable().optional(),
  assignedCourierUserId: z.string().uuid().nullable().optional(),
  qrPayload: z.string().trim().max(256).nullable().optional(),
  sealCheckStatus: sealCheckEnum.default('NOT_CHECKED'),
  sealScore: z.number().int().min(0).max(1000).nullable().optional(),
  notes: z.string().trim().max(500).optional().default(''),
});

const resolveDiscrepancySchema = z.object({
  resolution: z.enum(['CLEARED', 'QUARANTINED']),
  resolutionNote: z.string().trim().min(5).max(500),
});

function handleCustodyError(err: unknown, res: Response, next: NextFunction): void {
  if (isSchemaMissingError(err)) {
    res.status(503).json({
      error:
        'Custody ledger schema migration (drizzle/0003_trustmart_v4_custody.sql) has not been applied to this database yet.',
      code: 'V4_CUSTODY_MIGRATION_REQUIRED',
    });
    return;
  }
  next(err);
}

/**
 * Reconstructs strict parent->child chain order starting from GENESIS_CUSTODY_HASH
 * when timestamps are identical, falling back to DB creation order if broken.
 */
function sortEventsByChain<
  T extends { prevEventHash: string; eventHash: string; createdAt: Date },
>(rows: T[]): T[] {
  if (rows.length <= 1) return rows;
  const byPrev = new Map<string, T[]>();
  for (const row of rows) {
    const bucket = byPrev.get(row.prevEventHash) ?? [];
    bucket.push(row);
    byPrev.set(row.prevEventHash, bucket);
  }
  const ordered: T[] = [];
  const visited = new Set<T>();
  let cursorHash = GENESIS_CUSTODY_HASH;

  while (ordered.length < rows.length) {
    const nextCandidates = byPrev.get(cursorHash);
    const next = nextCandidates?.find((item) => !visited.has(item));
    if (!next) break;
    visited.add(next);
    ordered.push(next);
    cursorHash = next.eventHash;
  }

  for (const row of rows) {
    if (!visited.has(row)) {
      ordered.push(row);
    }
  }
  return ordered;
}

router.get('/units', requireAction('custody:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.activeCompanyId!;
    const activeRole = req.authUser!.activeRole!;
    const actorId = req.authUser!.id;

    const conditions = [eq(productListings.companyId, companyId)];
    if (activeRole === 'CP4') {
      conditions.push(eq(unitCustodyState.assignedCourierUserId, actorId));
    }

    const rows = await db
      .select({
        productUnitId: productUnits.id,
        unitCode: productUnits.unitCode,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        unitStatus: productUnits.status,
        hasPufSeal: productUnits.hasPufSeal,
        productName: productListings.name,
        productBrand: productListings.brand,
        productCategory: productListings.category,
        custodyStateId: unitCustodyState.id,
        stage: unitCustodyState.stage,
        holdFlag: unitCustodyState.holdFlag,
        lastSealCheckStatus: unitCustodyState.lastSealCheckStatus,
        lastEventHash: unitCustodyState.lastEventHash,
        version: unitCustodyState.version,
        currentFacilityId: unitCustodyState.currentFacilityId,
        currentFacilityCode: facilities.code,
        currentFacilityName: facilities.name,
        assignedCourierUserId: unitCustodyState.assignedCourierUserId,
        updatedAt: unitCustodyState.updatedAt,
        orderItemId: orderItems.id,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        orderStatus: orders.status,
      })
      .from(productUnits)
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .leftJoin(unitCustodyState, eq(unitCustodyState.productUnitId, productUnits.id))
      .leftJoin(facilities, eq(unitCustodyState.currentFacilityId, facilities.id))
      .leftJoin(orderItems, eq(orderItems.productUnitId, productUnits.id))
      .leftJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(...conditions))
      .orderBy(desc(productUnits.createdAt));

    const courierIds = Array.from(
      new Set(rows.map((r) => r.assignedCourierUserId).filter((v): v is string => Boolean(v)))
    );
    const courierMap = new Map<string, { name: string; email: string }>();
    if (courierIds.length > 0) {
      const couriers = await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(inArray(users.id, courierIds));
      for (const c of couriers) {
        courierMap.set(c.id, { name: c.name, email: c.email });
      }
    }

    const units = rows.map((row) => {
      const stage: CustodyStage = row.stage ?? 'AT_FACTORY';
      const courier = row.assignedCourierUserId
        ? courierMap.get(row.assignedCourierUserId) ?? null
        : null;
      return {
        productUnitId: row.productUnitId,
        unitCode: row.unitCode,
        serialNumber: row.serialNumber,
        batchNumber: row.batchNumber,
        unitStatus: row.unitStatus,
        hasPufSeal: row.hasPufSeal === 1,
        productName: row.productName,
        productBrand: row.productBrand,
        productCategory: row.productCategory,
        stage,
        stageLabel: STAGE_LABELS[stage],
        holdFlag: row.holdFlag === 1,
        lastSealCheckStatus: row.lastSealCheckStatus ?? 'NOT_CHECKED',
        lastEventHash: row.lastEventHash ?? null,
        version: row.version ?? 0,
        currentFacilityId: row.currentFacilityId ?? null,
        currentFacilityCode: row.currentFacilityCode ?? null,
        currentFacilityName: row.currentFacilityName ?? null,
        assignedCourierUserId: row.assignedCourierUserId ?? null,
        assignedCourierName: courier?.name ?? null,
        assignedCourierEmail: courier?.email ?? null,
        orderId: row.orderId ?? null,
        orderItemId: row.orderItemId ?? null,
        orderNumber: row.orderNumber ?? null,
        orderStatus: row.orderStatus ?? null,
        updatedAt: row.updatedAt ?? null,
      };
    });

    res.json({ units });
  } catch (err) {
    handleCustodyError(err, res, next);
  }
});

router.get(
  '/units/:unitId/ledger',
  requireAction('custody:read'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const activeRole = req.authUser!.activeRole!;
      const actorId = req.authUser!.id;
      const unitId = String(req.params.unitId);

      const unitRows = await db
        .select({
          id: productUnits.id,
          unitCode: productUnits.unitCode,
          serialNumber: productUnits.serialNumber,
          productName: productListings.name,
          assignedCourierUserId: unitCustodyState.assignedCourierUserId,
          stage: unitCustodyState.stage,
          holdFlag: unitCustodyState.holdFlag,
        })
        .from(productUnits)
        .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
        .leftJoin(unitCustodyState, eq(unitCustodyState.productUnitId, productUnits.id))
        .where(and(eq(productUnits.id, unitId), eq(productListings.companyId, companyId)))
        .limit(1);

      if (unitRows.length === 0) {
        res.status(404).json({ error: 'Product unit not found in this company.' });
        return;
      }

      const unit = unitRows[0];
      if (activeRole === 'CP4' && unit.assignedCourierUserId !== actorId) {
        res.status(403).json({
          error: 'Delivery staff can only inspect custody ledgers for assigned parcels.',
          code: 'NOT_ASSIGNED',
        });
        return;
      }

      const rawEvents = await db
        .select({
          id: custodyHandoverEvents.id,
          companyId: custodyHandoverEvents.companyId,
          productUnitId: custodyHandoverEvents.productUnitId,
          orderId: custodyHandoverEvents.orderId,
          eventType: custodyHandoverEvents.eventType,
          fromStage: custodyHandoverEvents.fromStage,
          toStage: custodyHandoverEvents.toStage,
          actorUserId: custodyHandoverEvents.actorUserId,
          actorName: users.name,
          actorEmail: users.email,
          actorRole: custodyHandoverEvents.actorRole,
          fromFacilityId: custodyHandoverEvents.fromFacilityId,
          toFacilityId: custodyHandoverEvents.toFacilityId,
          assignedCourierUserId: custodyHandoverEvents.assignedCourierUserId,
          qrCheckPassed: custodyHandoverEvents.qrCheckPassed,
          sealCheckStatus: custodyHandoverEvents.sealCheckStatus,
          sealScore: custodyHandoverEvents.sealScore,
          notes: custodyHandoverEvents.notes,
          prevEventHash: custodyHandoverEvents.prevEventHash,
          eventHash: custodyHandoverEvents.eventHash,
          createdAt: custodyHandoverEvents.createdAt,
        })
        .from(custodyHandoverEvents)
        .innerJoin(users, eq(custodyHandoverEvents.actorUserId, users.id))
        .where(
          and(
            eq(custodyHandoverEvents.companyId, companyId),
            eq(custodyHandoverEvents.productUnitId, unitId)
          )
        )
        .orderBy(asc(custodyHandoverEvents.createdAt), asc(custodyHandoverEvents.id));

      const orderedEvents = sortEventsByChain(rawEvents);
      const chainIntegrity = verifyCustodyChain(
        orderedEvents.map((ev) => ({
          prevEventHash: ev.prevEventHash,
          companyId: ev.companyId,
          productUnitId: ev.productUnitId,
          orderId: ev.orderId,
          eventType: ev.eventType as CustodyEventType,
          fromStage: (ev.fromStage ?? null) as CustodyStage | null,
          toStage: ev.toStage as CustodyStage,
          actorUserId: ev.actorUserId,
          actorRole: ev.actorRole as V4Role,
          qrCheckPassed: ev.qrCheckPassed === 1,
          sealCheckStatus: ev.sealCheckStatus as SealCheckStatus,
          createdAtIso: ev.createdAt.toISOString(),
          eventHash: ev.eventHash,
        }))
      );

      res.json({
        unit: {
          productUnitId: unit.id,
          unitCode: unit.unitCode,
          serialNumber: unit.serialNumber,
          productName: unit.productName,
          stage: (unit.stage ?? 'AT_FACTORY') as CustodyStage,
          stageLabel: STAGE_LABELS[(unit.stage ?? 'AT_FACTORY') as CustodyStage],
          holdFlag: unit.holdFlag === 1,
        },
        events: orderedEvents.map((ev) => ({
          ...ev,
          qrCheckPassed: ev.qrCheckPassed === 1,
          createdAt: ev.createdAt.toISOString(),
        })),
        chainIntegrity,
      });
    } catch (err) {
      handleCustodyError(err, res, next);
    }
  }
);

router.get(
  '/couriers',
  requireAction('custody:couriers:read'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const rows = await db
        .select({
          userId: users.id,
          name: users.name,
          email: users.email,
          facilityId: companyMemberships.facilityId,
          facilityCode: facilities.code,
          facilityName: facilities.name,
        })
        .from(companyMemberships)
        .innerJoin(users, eq(companyMemberships.userId, users.id))
        .leftJoin(facilities, eq(companyMemberships.facilityId, facilities.id))
        .where(
          and(
            eq(companyMemberships.companyId, companyId),
            eq(companyMemberships.role, 'CP4'),
            eq(companyMemberships.status, 'ACTIVE'),
            eq(users.status, 'ACTIVE')
          )
        )
        .orderBy(asc(users.name));

      res.json({ couriers: rows });
    } catch (err) {
      handleCustodyError(err, res, next);
    }
  }
);

router.post(
  '/handover',
  requireAction('custody:handover'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = handoverSchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const actorRole = req.authUser!.activeRole!;
      const actorFacilityId = req.authUser!.activeFacilityId ?? null;

      if (parsed.toFacilityId) {
        const facRows = await db
          .select({ id: facilities.id })
          .from(facilities)
          .where(and(eq(facilities.id, parsed.toFacilityId), eq(facilities.companyId, companyId)))
          .limit(1);
        if (facRows.length === 0) {
          res.status(403).json({
            error: 'Target facility does not belong to this company.',
            code: 'OUT_OF_SCOPE_FACILITY',
          });
          return;
        }
      }

      if (parsed.assignedCourierUserId) {
        const courierRows = await db
          .select({ id: companyMemberships.id })
          .from(companyMemberships)
          .innerJoin(users, eq(companyMemberships.userId, users.id))
          .where(
            and(
              eq(companyMemberships.companyId, companyId),
              eq(companyMemberships.userId, parsed.assignedCourierUserId),
              eq(companyMemberships.role, 'CP4'),
              eq(companyMemberships.status, 'ACTIVE'),
              eq(users.status, 'ACTIVE')
            )
          )
          .limit(1);
        if (courierRows.length === 0) {
          res.status(400).json({
            error: 'Selected courier does not hold an active CP4 membership in this company.',
            code: 'INVALID_COURIER',
          });
          return;
        }
      }

      const now = new Date();
      const createdAtIso = now.toISOString();

      const txResult = await db.transaction(async (tx) => {
        const unitRows = await tx
          .select({
            id: productUnits.id,
            unitCode: productUnits.unitCode,
            verificationHash: productUnits.verificationHash,
            orderItemId: orderItems.id,
            linkedOrderId: orderItems.orderId,
            linkedOrderStatus: orders.status,
          })
          .from(productUnits)
          .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
          .leftJoin(orderItems, eq(orderItems.productUnitId, productUnits.id))
          .leftJoin(orders, eq(orderItems.orderId, orders.id))
          .where(
            and(
              eq(productUnits.id, parsed.productUnitId),
              eq(productListings.companyId, companyId)
            )
          )
          .limit(1);

        if (unitRows.length === 0) {
          return {
            ok: false as const,
            statusCode: 404,
            code: 'UNIT_NOT_FOUND',
            error: 'Product unit not found in this company.',
          };
        }

        const unit = unitRows[0];

        // Server-side cryptographic QR check (never trust client-supplied booleans)
        let qrCheckPassed = false;
        if (parsed.qrPayload) {
          const parsedQr = parseQrPayload(parsed.qrPayload);
          if (parsedQr.valid && parsedQr.token) {
            const candidateHash = hashProductToken(parsedQr.token);
            qrCheckPassed = timingSafeEqualHex(candidateHash, unit.verificationHash);
          }
        }

        const stateRows = await tx
          .select()
          .from(unitCustodyState)
          .where(eq(unitCustodyState.productUnitId, unit.id))
          .limit(1);

        const existingState = stateRows[0] ?? null;
        const currentStage: CustodyStage = (existingState?.stage ?? 'AT_FACTORY') as CustodyStage;
        const currentHoldFlag = existingState ? existingState.holdFlag === 1 : false;
        const currentCourierId = existingState?.assignedCourierUserId ?? null;
        const currentFacilityId = existingState?.currentFacilityId ?? null;
        const resolvedOrderId = parsed.orderId ?? unit.linkedOrderId ?? existingState?.orderId ?? null;
        const resolvedOrderItemId = unit.orderItemId ?? existingState?.orderItemId ?? null;

        const decision = evaluateCustodyTransition({
          currentStage,
          holdFlag: currentHoldFlag,
          eventType: parsed.eventType as CustodyEventType,
          actorUserId: actorId,
          actorRole,
          assignedCourierUserId: currentCourierId,
          targetCourierUserId: parsed.assignedCourierUserId ?? null,
          qrCheckPassed,
          sealCheckStatus: parsed.sealCheckStatus as SealCheckStatus,
        });

        if (!decision.allowed || !decision.toStage) {
          return {
            ok: false as const,
            statusCode: decision.statusCode,
            code: decision.code,
            error: decision.reason,
          };
        }

        const nextStage = decision.toStage;
        const nextHoldFlag = nextStage === 'DISCREPANCY_HOLD' || Boolean(decision.forcedHold);
        const nextCourierId = parsed.assignedCourierUserId ?? currentCourierId;
        const nextFacilityId = parsed.toFacilityId ?? actorFacilityId ?? currentFacilityId;

        const latestEventRows = await tx
          .select({ eventHash: custodyHandoverEvents.eventHash })
          .from(custodyHandoverEvents)
          .where(eq(custodyHandoverEvents.productUnitId, unit.id))
          .orderBy(desc(custodyHandoverEvents.createdAt), desc(custodyHandoverEvents.id))
          .limit(1);

        const prevEventHash =
          existingState?.lastEventHash ??
          latestEventRows[0]?.eventHash ??
          GENESIS_CUSTODY_HASH;

        const eventHash = computeCustodyEventHash({
          prevEventHash,
          companyId,
          productUnitId: unit.id,
          orderId: resolvedOrderId,
          eventType: parsed.eventType as CustodyEventType,
          fromStage: existingState ? currentStage : null,
          toStage: nextStage,
          actorUserId: actorId,
          actorRole,
          qrCheckPassed,
          sealCheckStatus: parsed.sealCheckStatus as SealCheckStatus,
          createdAtIso,
        });

        const [insertedEvent] = await tx
          .insert(custodyHandoverEvents)
          .values({
            companyId,
            productUnitId: unit.id,
            orderId: resolvedOrderId,
            orderItemId: resolvedOrderItemId,
            eventType: parsed.eventType,
            fromStage: existingState ? currentStage : null,
            toStage: nextStage,
            actorUserId: actorId,
            actorRole,
            fromFacilityId: currentFacilityId,
            toFacilityId: nextFacilityId,
            assignedCourierUserId: nextCourierId,
            qrCheckPassed: qrCheckPassed ? 1 : 0,
            sealCheckStatus: parsed.sealCheckStatus,
            sealScore: parsed.sealScore ?? null,
            notes: parsed.notes,
            prevEventHash,
            eventHash,
            createdAt: now,
          })
          .returning();

        if (existingState) {
          const updatedStateRows = await tx
            .update(unitCustodyState)
            .set({
              orderId: resolvedOrderId,
              orderItemId: resolvedOrderItemId,
              stage: nextStage,
              currentFacilityId: nextFacilityId,
              assignedCourierUserId: nextCourierId,
              lastSealCheckStatus: parsed.sealCheckStatus,
              lastEventId: insertedEvent.id,
              lastEventHash: eventHash,
              holdFlag: nextHoldFlag ? 1 : 0,
              version: existingState.version + 1,
              updatedAt: now,
            })
            .where(
              and(
                eq(unitCustodyState.id, existingState.id),
                eq(unitCustodyState.version, existingState.version)
              )
            )
            .returning();

          if (updatedStateRows.length === 0) {
            throw new Error('CONCURRENT_MODIFICATION');
          }
        } else {
          await tx.insert(unitCustodyState).values({
            productUnitId: unit.id,
            companyId,
            orderId: resolvedOrderId,
            orderItemId: resolvedOrderItemId,
            stage: nextStage,
            currentFacilityId: nextFacilityId,
            assignedCourierUserId: nextCourierId,
            lastSealCheckStatus: parsed.sealCheckStatus,
            lastEventId: insertedEvent.id,
            lastEventHash: eventHash,
            holdFlag: nextHoldFlag ? 1 : 0,
            version: 1,
            createdAt: now,
            updatedAt: now,
          });
        }

        let createdDiscrepancyId: string | null = null;
        if (nextHoldFlag) {
          const [disc] = await tx
            .insert(custodyDiscrepancies)
            .values({
              companyId,
              productUnitId: unit.id,
              orderId: resolvedOrderId,
              triggerEventId: insertedEvent.id,
              reportedByUserId: actorId,
              reportedByRole: actorRole,
              severity: parsed.sealCheckStatus === 'TAMPERED' ? 'CRITICAL' : 'HIGH',
              reason: decision.forcedHold
                ? decision.reason
                : parsed.notes || `Discrepancy flagged via ${parsed.eventType}.`,
              status: 'OPEN',
              createdAt: now,
            })
            .returning({ id: custodyDiscrepancies.id });
          createdDiscrepancyId = disc.id;
        }

        // Synchronize orders.status as single source of truth in the same transaction
        let syncedOrderStatus: string | null = null;
        if (decision.orderStatusSync && resolvedOrderId) {
          if (decision.orderStatusSync === 'PROCESSING') {
            const updatedOrders = await tx
              .update(orders)
              .set({ status: 'PROCESSING', updatedAt: now })
              .where(and(eq(orders.id, resolvedOrderId), eq(orders.status, 'PLACED')))
              .returning({ status: orders.status });
            syncedOrderStatus = updatedOrders[0]?.status ?? null;
          } else if (decision.orderStatusSync === 'SHIPPED') {
            const updatedOrders = await tx
              .update(orders)
              .set({ status: 'SHIPPED', shippedAt: now, updatedAt: now })
              .where(
                and(
                  eq(orders.id, resolvedOrderId),
                  inArray(orders.status, ['PLACED', 'PROCESSING'])
                )
              )
              .returning({ status: orders.status });
            syncedOrderStatus = updatedOrders[0]?.status ?? null;
          } else if (decision.orderStatusSync === 'DELIVERED') {
            const updatedOrders = await tx
              .update(orders)
              .set({ status: 'DELIVERED', deliveredAt: now, updatedAt: now })
              .where(and(eq(orders.id, resolvedOrderId), ne(orders.status, 'VERIFIED')))
              .returning({ status: orders.status });
            syncedOrderStatus = updatedOrders[0]?.status ?? null;
          }
        }

        return {
          ok: true as const,
          event: {
            ...insertedEvent,
            qrCheckPassed: insertedEvent.qrCheckPassed === 1,
            createdAt: insertedEvent.createdAt.toISOString(),
          },
          stage: nextStage,
          stageLabel: STAGE_LABELS[nextStage],
          holdFlag: nextHoldFlag,
          forcedHold: Boolean(decision.forcedHold),
          code: decision.code,
          message: decision.reason,
          discrepancyId: createdDiscrepancyId,
          syncedOrderStatus,
        };
      });

      if (!txResult.ok) {
        res.status(txResult.statusCode).json({
          error: txResult.error,
          code: txResult.code,
        });
        return;
      }

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        action: `CUSTODY_${parsed.eventType}`,
        outcome: 'ALLOWED',
        role: actorRole,
        facilityId: nextFacilityIdForAudit(parsed.toFacilityId, actorFacilityId),
        metadata: {
          productUnitId: parsed.productUnitId,
          toStage: txResult.stage,
          forcedHold: txResult.forcedHold,
          syncedOrderStatus: txResult.syncedOrderStatus ?? 'NONE',
        },
      });

      res.status(201).json(txResult);
    } catch (err) {
      if (err instanceof Error && err.message === 'CONCURRENT_MODIFICATION') {
        res.status(409).json({
          error: 'Another operator updated this unit simultaneously. Refresh and retry.',
          code: 'CONCURRENT_MODIFICATION',
        });
        return;
      }
      handleCustodyError(err, res, next);
    }
  }
);

function nextFacilityIdForAudit(
  requestedFacilityId: string | null | undefined,
  actorFacilityId: string | null
): string | null {
  return requestedFacilityId ?? actorFacilityId ?? null;
}

router.get(
  '/discrepancies',
  requireAction('custody:read'),
  async (req: AuthRequest, res, next) => {
    try {
      const companyId = req.authUser!.activeCompanyId!;
      const activeRole = req.authUser!.activeRole!;
      const actorId = req.authUser!.id;

      const conditions = [eq(custodyDiscrepancies.companyId, companyId)];
      if (activeRole === 'CP4') {
        conditions.push(eq(custodyDiscrepancies.reportedByUserId, actorId));
      }

      const rows = await db
        .select({
          id: custodyDiscrepancies.id,
          productUnitId: custodyDiscrepancies.productUnitId,
          unitCode: productUnits.unitCode,
          serialNumber: productUnits.serialNumber,
          productName: productListings.name,
          orderId: custodyDiscrepancies.orderId,
          reportedByUserId: custodyDiscrepancies.reportedByUserId,
          reportedByName: users.name,
          reportedByRole: custodyDiscrepancies.reportedByRole,
          severity: custodyDiscrepancies.severity,
          reason: custodyDiscrepancies.reason,
          status: custodyDiscrepancies.status,
          resolvedByUserId: custodyDiscrepancies.resolvedByUserId,
          resolutionNote: custodyDiscrepancies.resolutionNote,
          resolvedAt: custodyDiscrepancies.resolvedAt,
          createdAt: custodyDiscrepancies.createdAt,
        })
        .from(custodyDiscrepancies)
        .innerJoin(productUnits, eq(custodyDiscrepancies.productUnitId, productUnits.id))
        .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
        .innerJoin(users, eq(custodyDiscrepancies.reportedByUserId, users.id))
        .where(and(...conditions))
        .orderBy(desc(custodyDiscrepancies.createdAt));

      res.json({ discrepancies: rows });
    } catch (err) {
      handleCustodyError(err, res, next);
    }
  }
);

router.post(
  '/discrepancies/:id/resolve',
  requireAction('custody:discrepancy:resolve'),
  async (req: AuthRequest, res, next) => {
    try {
      const parsed = resolveDiscrepancySchema.parse(req.body);
      const companyId = req.authUser!.activeCompanyId!;
      const actorId = req.authUser!.id;
      const actorRole = req.authUser!.activeRole!;
      const discrepancyId = String(req.params.id);
      const now = new Date();
      const createdAtIso = now.toISOString();

      const txResult = await db.transaction(async (tx) => {
        const discRows = await tx
          .select()
          .from(custodyDiscrepancies)
          .where(
            and(
              eq(custodyDiscrepancies.id, discrepancyId),
              eq(custodyDiscrepancies.companyId, companyId)
            )
          )
          .limit(1);

        if (discRows.length === 0) {
          return {
            ok: false as const,
            statusCode: 404,
            code: 'DISCREPANCY_NOT_FOUND',
            error: 'Discrepancy record not found in this company.',
          };
        }

        const discrepancy = discRows[0];
        if (discrepancy.status !== 'OPEN' && discrepancy.status !== 'UNDER_REVIEW') {
          return {
            ok: false as const,
            statusCode: 409,
            code: 'DISCREPANCY_ALREADY_RESOLVED',
            error: 'This discrepancy has already been resolved.',
          };
        }

        const stateRows = await tx
          .select()
          .from(unitCustodyState)
          .where(eq(unitCustodyState.productUnitId, discrepancy.productUnitId))
          .limit(1);

        const currentState = stateRows[0] ?? null;
        const currentStage: CustodyStage = (currentState?.stage ?? 'DISCREPANCY_HOLD') as CustodyStage;

        const decision = evaluateCustodyTransition({
          currentStage,
          holdFlag: currentState ? currentState.holdFlag === 1 : true,
          eventType: 'DISCREPANCY_RESOLVED',
          actorUserId: actorId,
          actorRole,
          assignedCourierUserId: currentState?.assignedCourierUserId ?? null,
          qrCheckPassed: false,
          sealCheckStatus: 'NOT_CHECKED',
          discrepancyReporterUserId: discrepancy.reportedByUserId,
        });

        if (!decision.allowed) {
          return {
            ok: false as const,
            statusCode: decision.statusCode,
            code: decision.code,
            error: decision.reason,
          };
        }

        const nextStage: CustodyStage =
          parsed.resolution === 'CLEARED' ? 'AT_INVENTORY' : 'DISCREPANCY_HOLD';
        const nextHoldFlag = parsed.resolution === 'QUARANTINED';
        const nextDiscStatus =
          parsed.resolution === 'CLEARED' ? 'RESOLVED_CLEARED' : 'RESOLVED_QUARANTINED';

        const prevEventHash = currentState?.lastEventHash ?? GENESIS_CUSTODY_HASH;
        const eventHash = computeCustodyEventHash({
          prevEventHash,
          companyId,
          productUnitId: discrepancy.productUnitId,
          orderId: discrepancy.orderId,
          eventType: 'DISCREPANCY_RESOLVED',
          fromStage: currentStage,
          toStage: nextStage,
          actorUserId: actorId,
          actorRole,
          qrCheckPassed: false,
          sealCheckStatus: 'NOT_CHECKED',
          createdAtIso,
        });

        const [event] = await tx
          .insert(custodyHandoverEvents)
          .values({
            companyId,
            productUnitId: discrepancy.productUnitId,
            orderId: discrepancy.orderId,
            orderItemId: currentState?.orderItemId ?? null,
            eventType: 'DISCREPANCY_RESOLVED',
            fromStage: currentStage,
            toStage: nextStage,
            actorUserId: actorId,
            actorRole,
            fromFacilityId: currentState?.currentFacilityId ?? null,
            toFacilityId: currentState?.currentFacilityId ?? null,
            assignedCourierUserId: currentState?.assignedCourierUserId ?? null,
            qrCheckPassed: 0,
            sealCheckStatus: 'NOT_CHECKED',
            notes: `[${parsed.resolution}] ${parsed.resolutionNote}`,
            prevEventHash,
            eventHash,
            createdAt: now,
          })
          .returning();

        if (currentState) {
          await tx
            .update(unitCustodyState)
            .set({
              stage: nextStage,
              holdFlag: nextHoldFlag ? 1 : 0,
              lastEventId: event.id,
              lastEventHash: eventHash,
              version: currentState.version + 1,
              updatedAt: now,
            })
            .where(eq(unitCustodyState.id, currentState.id));
        }

        const [updatedDiscrepancy] = await tx
          .update(custodyDiscrepancies)
          .set({
            status: nextDiscStatus,
            resolvedByUserId: actorId,
            resolutionNote: parsed.resolutionNote,
            resolvedAt: now,
          })
          .where(eq(custodyDiscrepancies.id, discrepancy.id))
          .returning();

        return {
          ok: true as const,
          discrepancy: updatedDiscrepancy,
          nextStage,
          nextStageLabel: STAGE_LABELS[nextStage],
          holdFlag: nextHoldFlag,
        };
      });

      if (!txResult.ok) {
        res.status(txResult.statusCode).json({
          error: txResult.error,
          code: txResult.code,
        });
        return;
      }

      await recordAccessAuditEvent({
        actorUserId: actorId,
        companyId,
        action: 'CUSTODY_DISCREPANCY_RESOLVED',
        outcome: 'ALLOWED',
        role: actorRole,
        metadata: {
          discrepancyId,
          resolution: parsed.resolution,
          nextStage: txResult.nextStage,
        },
      });

      res.json(txResult);
    } catch (err) {
      handleCustodyError(err, res, next);
    }
  }
);

export default router;
