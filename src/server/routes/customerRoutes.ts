import { Router } from 'express';
import { eq, and, desc, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  companyProfiles,
  productListings,
  productUnits,
  orders,
  orderItems,
  verificationLogs,
  pufSeals,
  pufVerificationResults,
  unitCustodyState,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireCustomer, requireAction } from '../middleware/auth.ts';
import { isSchemaMissingError } from '../auth/schemaError.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { placeOrderSchema, verifyProductSchema } from '../validators/schemas.ts';
import {
  hashProductToken,
  timingSafeEqualHex,
  parseQrPayload,
  maskVerificationHash,
  generateVerificationReference,
  generateOrderNumber,
} from '../crypto/cryptoService.ts';
import {
  canCustomerConfirmDelivery,
  isOrderEligibleForVerification,
  OrderStatus,
} from '../services/orderLifecycle.ts';

const router = Router();

// Public marketplace product endpoints (available to landing/explore, never expose tokens or hashes)
export const publicProductRouter = Router();

publicProductRouter.get('/', async (req, res, next) => {
  try {
    const category = req.query.category ? String(req.query.category) : null;
    const search = req.query.q ? String(req.query.q).trim().toLowerCase() : null;

    const listings = await db
      .select({
        id: productListings.id,
        name: productListings.name,
        brand: productListings.brand,
        category: productListings.category,
        description: productListings.description,
        modelNumber: productListings.modelNumber,
        manufacturingDetails: productListings.manufacturingDetails,
        price: productListings.price,
        imageUrl: productListings.imageUrl,
        createdAt: productListings.createdAt,
        companyName: companyProfiles.companyName,
      })
      .from(productListings)
      .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
      .orderBy(desc(productListings.createdAt));

    const listingIds = listings.map((l) => l.id);
    const availableUnits =
      listingIds.length > 0
        ? await db
            .select({
              productListingId: productUnits.productListingId,
            })
            .from(productUnits)
            .where(
              and(
                inArray(productUnits.productListingId, listingIds),
                eq(productUnits.status, 'AVAILABLE')
              )
            )
        : [];

    const stockCountMap = new Map<string, number>();
    for (const u of availableUnits) {
      stockCountMap.set(u.productListingId, (stockCountMap.get(u.productListingId) || 0) + 1);
    }

    let products = listings.map((l) => ({
      ...l,
      availableStock: stockCountMap.get(l.id) || 0,
    }));

    if (category && category !== 'All') {
      products = products.filter((p) => p.category === category);
    }
    if (search) {
      products = products.filter(
        (p) =>
          p.name.toLowerCase().includes(search) ||
          p.brand.toLowerCase().includes(search) ||
          p.companyName.toLowerCase().includes(search) ||
          p.description.toLowerCase().includes(search)
      );
    }

    res.json({ products });
  } catch (error) {
    next(error);
  }
});

publicProductRouter.get('/:id', async (req, res, next) => {
  try {
    const productId = String(req.params.id);
    const rows = await db
      .select({
        id: productListings.id,
        name: productListings.name,
        brand: productListings.brand,
        category: productListings.category,
        description: productListings.description,
        modelNumber: productListings.modelNumber,
        manufacturingDetails: productListings.manufacturingDetails,
        price: productListings.price,
        imageUrl: productListings.imageUrl,
        createdAt: productListings.createdAt,
        companyName: companyProfiles.companyName,
        companyDescription: companyProfiles.companyDescription,
      })
      .from(productListings)
      .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
      .where(eq(productListings.id, productId))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('Product not found.', 404);
    }

    const availableUnits = await db
      .select({ id: productUnits.id })
      .from(productUnits)
      .where(and(eq(productUnits.productListingId, productId), eq(productUnits.status, 'AVAILABLE')));

    res.json({
      product: {
        ...rows[0],
        availableStock: availableUnits.length,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Authenticated customer-only routes
router.use(requireAuth, requireCustomer);

router.get('/dashboard', requireAction('customer:dashboard:read'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const customerOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.customerId, customerId))
      .orderBy(desc(orders.createdAt));

    const orderIds = customerOrders.map((o) => o.id);
    const items =
      orderIds.length > 0
        ? await db
            .select({
              id: orderItems.id,
              orderId: orderItems.orderId,
              verificationStatus: orderItems.verificationStatus,
              verifiedAt: orderItems.verifiedAt,
              unitPrice: orderItems.unitPrice,
              serialNumber: productUnits.serialNumber,
              unitCode: productUnits.unitCode,
              productName: productListings.name,
              brand: productListings.brand,
              imageUrl: productListings.imageUrl,
              companyName: companyProfiles.companyName,
            })
            .from(orderItems)
            .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
            .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
            .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
            .where(inArray(orderItems.orderId, orderIds))
        : [];

    const totalOrders = customerOrders.length;
    const awaitingVerification = items.filter((i) => i.verificationStatus !== 'VERIFIED').length;
    const verifiedProducts = items.filter((i) => i.verificationStatus === 'VERIFIED').length;

    const recentOrders = customerOrders.slice(0, 5).map((o) => ({
      ...o,
      items: items.filter((i) => i.orderId === o.id),
    }));

    res.json({
      stats: {
        totalOrders,
        awaitingVerification,
        verifiedProducts,
      },
      recentOrders,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/orders', requireAction('customer:orders:create'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const parsed = placeOrderSchema.parse(req.body);
    const requestedItems =
      'items' in parsed
        ? parsed.items
        : [{ productListingId: parsed.productListingId, quantity: parsed.quantity }];

    const createdOrder = await db.transaction(async (tx) => {
      let totalAmount = 0;
      const allocatedItems: Array<{
        productUnitId: string;
        expectedVerificationHash: string;
        unitPrice: number;
        serialNumber: string;
        productName: string;
        pufSealId: string | null;
        pufTemplateVersion: string | null;
        pufTemplateCommitment: string | null;
      }> = [];

      for (const reqItem of requestedItems) {
        const listingRows = await tx
          .select()
          .from(productListings)
          .where(eq(productListings.id, reqItem.productListingId))
          .limit(1);

        if (listingRows.length === 0) {
          throw new AppError('Product listing not found.', 404);
        }
        const listing = listingRows[0];

        // Atomic row-level lock with SKIP LOCKED prevents concurrent double allocation
        const lockedResult = await tx.execute(sql`
          SELECT id, serial_number, verification_hash, has_puf_seal, puf_seal_id
          FROM product_units
          WHERE product_listing_id = ${listing.id}
            AND status = 'AVAILABLE'
          ORDER BY created_at ASC
          FOR UPDATE SKIP LOCKED
          LIMIT ${reqItem.quantity}
        `);

        const lockedUnits = lockedResult.rows as Array<{
          id: string;
          serial_number: string;
          verification_hash: string;
          has_puf_seal: number;
          puf_seal_id: string | null;
        }>;

        if (lockedUnits.length < reqItem.quantity) {
          throw new AppError(
            `Insufficient stock for ${listing.name}. Available units: ${lockedUnits.length}.`,
            409
          );
        }

        const lockedIds = lockedUnits.map((u) => u.id);
        await tx
          .update(productUnits)
          .set({ status: 'ASSIGNED' })
          .where(inArray(productUnits.id, lockedIds));

        const pufSealIds = lockedUnits
          .filter((u) => u.has_puf_seal === 1 && u.puf_seal_id)
          .map((u) => u.puf_seal_id!);

        const enrolledSealMap = new Map<
          string,
          { id: string; templateVersion: string; templateCommitment: string }
        >();
        if (pufSealIds.length > 0) {
          const sealRows = await tx
            .select({
              id: pufSeals.id,
              enrollmentStatus: pufSeals.enrollmentStatus,
              templateVersion: pufSeals.templateVersion,
              templateCommitment: pufSeals.templateCommitment,
            })
            .from(pufSeals)
            .where(inArray(pufSeals.id, pufSealIds));
          for (const s of sealRows) {
            if (s.enrollmentStatus === 'ENROLLED') {
              enrolledSealMap.set(s.id, {
                id: s.id,
                templateVersion: s.templateVersion,
                templateCommitment: s.templateCommitment,
              });
            }
          }
        }

        for (const unit of lockedUnits) {
          totalAmount += listing.price;
          const boundSeal = unit.puf_seal_id ? enrolledSealMap.get(unit.puf_seal_id) : undefined;
          allocatedItems.push({
            productUnitId: unit.id,
            expectedVerificationHash: unit.verification_hash,
            unitPrice: listing.price,
            serialNumber: unit.serial_number,
            productName: listing.name,
            pufSealId: boundSeal?.id ?? null,
            pufTemplateVersion: boundSeal?.templateVersion ?? null,
            pufTemplateCommitment: boundSeal?.templateCommitment ?? null,
          });
        }
      }

      const [order] = await tx
        .insert(orders)
        .values({
          orderNumber: generateOrderNumber(),
          customerId,
          status: 'PLACED',
          totalAmount,
        })
        .returning();

      const insertedItems = [];
      for (const alloc of allocatedItems) {
        const [item] = await tx
          .insert(orderItems)
          .values({
            orderId: order.id,
            productUnitId: alloc.productUnitId,
            expectedVerificationHash: alloc.expectedVerificationHash,
            unitPrice: alloc.unitPrice,
            verificationStatus: 'PENDING',
            pufSealId: alloc.pufSealId,
            pufTemplateVersion: alloc.pufTemplateVersion,
            pufTemplateCommitment: alloc.pufTemplateCommitment,
            dualLayerStatus: 'PENDING',
          })
          .returning();

        insertedItems.push({
          id: item.id,
          orderId: item.orderId,
          productUnitId: item.productUnitId,
          serialNumber: alloc.serialNumber,
          productName: alloc.productName,
          unitPrice: item.unitPrice,
          verificationStatus: item.verificationStatus,
          maskedExpectedHash: maskVerificationHash(item.expectedVerificationHash),
          hasPufSeal: Boolean(item.pufSealId),
          pufSealId: item.pufSealId,
          pufTemplateVersion: item.pufTemplateVersion,
          pufTemplateCommitment: item.pufTemplateCommitment,
          dualLayerStatus: item.dualLayerStatus,
        });
      }

      return { order, items: insertedItems };
    });

    res.status(201).json({
      order: {
        ...createdOrder.order,
        items: createdOrder.items,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/orders', requireAction('customer:orders:read'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const customerOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.customerId, customerId))
      .orderBy(desc(orders.createdAt));

    const orderIds = customerOrders.map((o) => o.id);
    const items =
      orderIds.length > 0
        ? await db
            .select({
              id: orderItems.id,
              orderId: orderItems.orderId,
              productUnitId: orderItems.productUnitId,
              expectedVerificationHash: orderItems.expectedVerificationHash,
              unitPrice: orderItems.unitPrice,
              verificationStatus: orderItems.verificationStatus,
              verifiedAt: orderItems.verifiedAt,
              pufSealId: orderItems.pufSealId,
              pufTemplateVersion: orderItems.pufTemplateVersion,
              pufTemplateCommitment: orderItems.pufTemplateCommitment,
              dualLayerStatus: orderItems.dualLayerStatus,
              pufSealCode: pufSeals.sealCode,
              serialNumber: productUnits.serialNumber,
              batchNumber: productUnits.batchNumber,
              manufacturingDate: productUnits.manufacturingDate,
              unitCode: productUnits.unitCode,
              productListingId: productListings.id,
              productName: productListings.name,
              brand: productListings.brand,
              category: productListings.category,
              imageUrl: productListings.imageUrl,
              companyName: companyProfiles.companyName,
            })
            .from(orderItems)
            .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
            .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
            .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
            .leftJoin(pufSeals, eq(orderItems.pufSealId, pufSeals.id))
            .where(inArray(orderItems.orderId, orderIds))
        : [];

    res.json({
      orders: customerOrders.map((o) => ({
        ...o,
        items: items
          .filter((i) => i.orderId === o.id)
          .map((i) => ({
            id: i.id,
            orderId: i.orderId,
            productUnitId: i.productUnitId,
            unitPrice: i.unitPrice,
            verificationStatus: i.verificationStatus,
            verifiedAt: i.verifiedAt,
            serialNumber: i.serialNumber,
            batchNumber: i.batchNumber,
            manufacturingDate: i.manufacturingDate,
            unitCode: i.unitCode,
            productListingId: i.productListingId,
            productName: i.productName,
            brand: i.brand,
            category: i.category,
            imageUrl: i.imageUrl,
            companyName: i.companyName,
            maskedExpectedHash: maskVerificationHash(i.expectedVerificationHash),
            hasPufSeal: Boolean(i.pufSealId && i.pufTemplateCommitment),
            pufSealId: i.pufSealId,
            pufSealCode: i.pufSealCode ?? null,
            pufTemplateVersion: i.pufTemplateVersion,
            pufTemplateCommitment: i.pufTemplateCommitment,
            dualLayerStatus: i.dualLayerStatus,
          })),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/orders/:id', requireAction('customer:orders:read'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const orderId = String(req.params.id);

    const orderRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    if (orderRows.length === 0) {
      throw new AppError('Order not found.', 404);
    }
    if (orderRows[0].customerId !== customerId) {
      throw new AppError('Access denied. You do not own this order.', 403);
    }

    const items = await db
      .select({
        id: orderItems.id,
        orderId: orderItems.orderId,
        productUnitId: orderItems.productUnitId,
        expectedVerificationHash: orderItems.expectedVerificationHash,
        unitPrice: orderItems.unitPrice,
        verificationStatus: orderItems.verificationStatus,
        verifiedAt: orderItems.verifiedAt,
        pufSealId: orderItems.pufSealId,
        pufTemplateVersion: orderItems.pufTemplateVersion,
        pufTemplateCommitment: orderItems.pufTemplateCommitment,
        dualLayerStatus: orderItems.dualLayerStatus,
        pufSealCode: pufSeals.sealCode,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        unitCode: productUnits.unitCode,
        productListingId: productListings.id,
        productName: productListings.name,
        brand: productListings.brand,
        category: productListings.category,
        imageUrl: productListings.imageUrl,
        companyName: companyProfiles.companyName,
      })
      .from(orderItems)
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
      .leftJoin(pufSeals, eq(orderItems.pufSealId, pufSeals.id))
      .where(eq(orderItems.orderId, orderId));

    res.json({
      order: {
        ...orderRows[0],
        items: items.map((i) => ({
          id: i.id,
          orderId: i.orderId,
          productUnitId: i.productUnitId,
          unitPrice: i.unitPrice,
          verificationStatus: i.verificationStatus,
          verifiedAt: i.verifiedAt,
          serialNumber: i.serialNumber,
          batchNumber: i.batchNumber,
          manufacturingDate: i.manufacturingDate,
          unitCode: i.unitCode,
          productListingId: i.productListingId,
          productName: i.productName,
          brand: i.brand,
          category: i.category,
          imageUrl: i.imageUrl,
          companyName: i.companyName,
          maskedExpectedHash: maskVerificationHash(i.expectedVerificationHash),
          hasPufSeal: Boolean(i.pufSealId && i.pufTemplateCommitment),
          pufSealId: i.pufSealId,
          pufSealCode: i.pufSealCode ?? null,
          pufTemplateVersion: i.pufTemplateVersion,
          pufTemplateCommitment: i.pufTemplateCommitment,
          dualLayerStatus: i.dualLayerStatus,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/orders/:id/confirm-delivery', requireAction('customer:orders:confirm_delivery'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const orderId = String(req.params.id);

    const orderRows = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    if (orderRows.length === 0) {
      throw new AppError('Order not found.', 404);
    }
    if (orderRows[0].customerId !== customerId) {
      throw new AppError('Access denied. You do not own this order.', 403);
    }

    const currentStatus = orderRows[0].status as OrderStatus;
    if (!canCustomerConfirmDelivery(currentStatus)) {
      throw new AppError(
        `Cannot confirm delivery when order status is ${currentStatus}. Order must be SHIPPED first.`,
        400
      );
    }

    try {
      const heldRows = await db
        .select({ id: unitCustodyState.id })
        .from(unitCustodyState)
        .where(
          and(
            eq(unitCustodyState.orderId, orderId),
            eq(unitCustodyState.holdFlag, 1)
          )
        )
        .limit(1);
      if (heldRows.length > 0) {
        throw new AppError(
          'This order has a unit on custody discrepancy hold and cannot be marked delivered until resolved.',
          409,
          'UNIT_ON_HOLD'
        );
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (!isSchemaMissingError(err)) throw err;
    }

    const now = new Date();
    const [updated] = await db
      .update(orders)
      .set({ status: 'DELIVERED', deliveredAt: now, updatedAt: now })
      .where(eq(orders.id, orderId))
      .returning();

    res.json({ order: updated });
  } catch (error) {
    next(error);
  }
});

router.post('/verify', requireAction('customer:verify:qr'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const input = verifyProductSchema.parse(req.body);

    const verificationOutcome = await db.transaction(async (tx) => {
      // Lock the order_items row to prevent concurrent duplicate successful verifications
      const lockResult = await tx.execute(sql`
        SELECT id
        FROM order_items
        WHERE id = ${input.orderItemId}
        FOR UPDATE
      `);

      if (lockResult.rows.length === 0) {
        throw new AppError('Order item not found.', 404);
      }

      const itemRows = await tx
        .select({
          orderItemId: orderItems.id,
          orderId: orders.id,
          orderNumber: orders.orderNumber,
          orderStatus: orders.status,
          orderCustomerId: orders.customerId,
          expectedVerificationHash: orderItems.expectedVerificationHash,
          verificationStatus: orderItems.verificationStatus,
          itemVerifiedAt: orderItems.verifiedAt,
          itemPufSealId: orderItems.pufSealId,
          itemPufTemplateCommitment: orderItems.pufTemplateCommitment,
          itemDualLayerStatus: orderItems.dualLayerStatus,
          pufSealCode: pufSeals.sealCode,
          assignedUnitId: productUnits.id,
          assignedUnitCode: productUnits.unitCode,
          assignedSerialNumber: productUnits.serialNumber,
          assignedBatchNumber: productUnits.batchNumber,
          assignedManufacturingDate: productUnits.manufacturingDate,
          assignedUnitHash: productUnits.verificationHash,
          assignedUnitStatus: productUnits.status,
          itemProductListingId: productListings.id,
          productName: productListings.name,
          brand: productListings.brand,
          imageUrl: productListings.imageUrl,
          companyName: companyProfiles.companyName,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
        .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
        .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
        .leftJoin(pufSeals, eq(orderItems.pufSealId, pufSeals.id))
        .where(eq(orderItems.id, input.orderItemId))
        .limit(1);

      const item = itemRows[0];
      if (!item) {
        throw new AppError('Order item not found.', 404);
      }

      if (item.orderCustomerId !== customerId) {
        throw new AppError('Access denied. You do not own this order.', 403);
      }

      if (!isOrderEligibleForVerification(item.orderStatus as OrderStatus)) {
        return {
          httpStatus: 400,
          body: {
            verified: false,
            result: 'FAILED' as const,
            reasonCode: 'ORDER_NOT_ELIGIBLE',
            reason: 'Order is not eligible for verification. Please confirm delivery first.',
            orderNumber: item.orderNumber,
            orderId: item.orderId,
          },
        };
      }

      const parsedPayload = parseQrPayload(input.qrPayload);
      if (!parsedPayload.valid || !parsedPayload.token) {
        const ref = generateVerificationReference();
        await tx.insert(verificationLogs).values({
          orderItemId: item.orderItemId,
          customerId,
          scannedProductUnitId: null,
          result: 'FAILED',
          reason: parsedPayload.reason || 'Invalid QR code',
          verificationReference: ref,
        });
        return {
          httpStatus: 200,
          body: {
            verified: false,
            result: 'FAILED' as const,
            reasonCode: 'INVALID_QR',
            reason: parsedPayload.reason || 'Invalid QR code.',
            verificationReference: ref,
            timestamp: new Date().toISOString(),
            orderId: item.orderId,
            orderNumber: item.orderNumber,
          },
        };
      }

      const scannedHash = hashProductToken(parsedPayload.token);

      const scannedUnitRows = await tx
        .select({
          id: productUnits.id,
          productListingId: productUnits.productListingId,
          verificationHash: productUnits.verificationHash,
          status: productUnits.status,
        })
        .from(productUnits)
        .where(eq(productUnits.verificationHash, scannedHash))
        .limit(1);

      if (scannedUnitRows.length === 0) {
        const ref = generateVerificationReference();
        await tx.insert(verificationLogs).values({
          orderItemId: item.orderItemId,
          customerId,
          scannedProductUnitId: null,
          result: 'FAILED',
          reason: 'Unregistered product identity. No manufacturer registration record found.',
          verificationReference: ref,
        });
        return {
          httpStatus: 200,
          body: {
            verified: false,
            result: 'FAILED' as const,
            reasonCode: 'UNREGISTERED_IDENTITY',
            reason: 'Unregistered product identity. No manufacturer registration record found.',
            verificationReference: ref,
            timestamp: new Date().toISOString(),
            orderId: item.orderId,
            orderNumber: item.orderNumber,
          },
        };
      }

      const scannedUnit = scannedUnitRows[0];

      if (scannedUnit.status === 'REVOKED') {
        const ref = generateVerificationReference();
        await tx.insert(verificationLogs).values({
          orderItemId: item.orderItemId,
          customerId,
          scannedProductUnitId: scannedUnit.id,
          result: 'FAILED',
          reason: 'Product identity has been revoked by the manufacturer.',
          verificationReference: ref,
        });
        return {
          httpStatus: 200,
          body: {
            verified: false,
            result: 'FAILED' as const,
            reasonCode: 'IDENTITY_REVOKED',
            reason: 'Product identity revoked by the manufacturer.',
            verificationReference: ref,
            timestamp: new Date().toISOString(),
            orderId: item.orderId,
            orderNumber: item.orderNumber,
          },
        };
      }

      const matchesCompanyHash = timingSafeEqualHex(scannedHash, item.assignedUnitHash);
      const matchesCustomerHash = timingSafeEqualHex(scannedHash, item.expectedVerificationHash);
      const matchesAssignedUnit = scannedUnit.id === item.assignedUnitId;

      if (!matchesCompanyHash || !matchesCustomerHash || !matchesAssignedUnit) {
        const ref = generateVerificationReference();
        const isDifferentProduct = scannedUnit.productListingId !== item.itemProductListingId;
        const mismatchMessage = isDifferentProduct
          ? 'Wrong product scanned. This QR identity belongs to a different product than your ordered item.'
          : 'Product does not match this order. The scanned identity is registered to a different physical unit.';

        await tx.insert(verificationLogs).values({
          orderItemId: item.orderItemId,
          customerId,
          scannedProductUnitId: scannedUnit.id,
          result: 'FAILED',
          reason: mismatchMessage,
          verificationReference: ref,
        });
        return {
          httpStatus: 200,
          body: {
            verified: false,
            result: 'FAILED' as const,
            reasonCode: 'PRODUCT_MISMATCH',
            reason: mismatchMessage,
            verificationReference: ref,
            timestamp: new Date().toISOString(),
            orderId: item.orderId,
            orderNumber: item.orderNumber,
          },
        };
      }

      const requiresPuf = Boolean(item.itemPufSealId && item.itemPufTemplateCommitment);

      // Check if this order item was already successfully verified previously
      if (item.verificationStatus === 'VERIFIED') {
        const originalSuccessLogs = await tx
          .select()
          .from(verificationLogs)
          .where(
            and(
              eq(verificationLogs.orderItemId, item.orderItemId),
              eq(verificationLogs.result, 'SUCCESS')
            )
          )
          .orderBy(desc(verificationLogs.createdAt))
          .limit(1);

        const pufResults = requiresPuf
          ? await tx
              .select()
              .from(pufVerificationResults)
              .where(eq(pufVerificationResults.orderItemId, item.orderItemId))
              .orderBy(desc(pufVerificationResults.verifiedAt))
              .limit(1)
          : [];

        const latestPuf = pufResults[0];
        const originalLog = originalSuccessLogs[0];
        return {
          httpStatus: 200,
          body: {
            verified: true,
            result: 'ALREADY_VERIFIED' as const,
            reasonCode: 'ALREADY_VERIFIED',
            reason: requiresPuf
              ? 'Both digital cryptographic QR identity and optical PUF seal were previously verified for this unit.'
              : 'This product identity was previously verified for this order. Showing the original authentication certificate.',
            verificationId: originalLog?.id,
            verificationReference: originalLog?.verificationReference || 'TMV-VERIFIED',
            timestamp: (item.itemVerifiedAt || originalLog?.createdAt || new Date()).toISOString(),
            orderId: item.orderId,
            orderNumber: item.orderNumber,
            orderItemId: item.orderItemId,
            orderStatus: item.orderStatus,
            productName: item.productName,
            brand: item.brand,
            companyName: item.companyName,
            imageUrl: item.imageUrl,
            serialNumber: item.assignedSerialNumber,
            batchNumber: item.assignedBatchNumber,
            manufacturingDate: item.assignedManufacturingDate,
            unitCode: item.assignedUnitCode,
            maskedHash: maskVerificationHash(item.assignedUnitHash),
            pufRequired: requiresPuf,
            pufSealId: item.itemPufSealId,
            pufSealCode: item.pufSealCode ?? null,
            pufTemplateCommitment: item.itemPufTemplateCommitment,
            dualLayerStatus: item.itemDualLayerStatus,
            pufReport: latestPuf
              ? {
                  ...latestPuf,
                  perPoseScores: JSON.parse(latestPuf.perPoseScores),
                  sealCode: item.pufSealCode ?? null,
                  templateCommitment: item.itemPufTemplateCommitment,
                  verifiedAt: latestPuf.verifiedAt.toISOString(),
                }
              : null,
          },
        };
      }

      // Layer 1 Digital Pass on PUF-enrolled unit -> require Layer 2 Optical PUF Challenge
      if (requiresPuf) {
        const now = new Date();
        const existingDigitalLogs = await tx
          .select()
          .from(verificationLogs)
          .where(
            and(
              eq(verificationLogs.orderItemId, item.orderItemId),
              eq(verificationLogs.result, 'SUCCESS')
            )
          )
          .orderBy(desc(verificationLogs.createdAt))
          .limit(1);

        let digitalLog = existingDigitalLogs[0];
        if (!digitalLog) {
          const verificationReference = generateVerificationReference();
          const [insertedLog] = await tx
            .insert(verificationLogs)
            .values({
              orderItemId: item.orderItemId,
              customerId,
              scannedProductUnitId: item.assignedUnitId,
              result: 'SUCCESS',
              reason:
                'Layer 1 digital cryptographic QR identity verified. Pending Layer 2 optical PUF challenge.',
              verificationReference,
            })
            .returning();
          digitalLog = insertedLog;
        }

        const nextDualStatus =
          item.itemDualLayerStatus === 'PENDING'
            ? 'DIGITAL_ONLY_VERIFIED'
            : item.itemDualLayerStatus;

        await tx
          .update(orderItems)
          .set({ dualLayerStatus: nextDualStatus })
          .where(eq(orderItems.id, item.orderItemId));

        return {
          httpStatus: 200,
          body: {
            verified: true,
            result: 'SUCCESS' as const,
            reasonCode: 'DIGITAL_VERIFIED_PUF_REQUIRED',
            reason:
              'Layer 1 QR identity verified! Complete Layer 2 optical PUF challenge (3 guided angles) to finalize dual-layer authenticity.',
            verificationId: digitalLog.id,
            verificationReference: digitalLog.verificationReference,
            timestamp: now.toISOString(),
            orderId: item.orderId,
            orderNumber: item.orderNumber,
            orderItemId: item.orderItemId,
            orderStatus: item.orderStatus,
            productName: item.productName,
            brand: item.brand,
            companyName: item.companyName,
            imageUrl: item.imageUrl,
            serialNumber: item.assignedSerialNumber,
            batchNumber: item.assignedBatchNumber,
            manufacturingDate: item.assignedManufacturingDate,
            unitCode: item.assignedUnitCode,
            maskedHash: maskVerificationHash(item.assignedUnitHash),
            pufRequired: true,
            pufSealId: item.itemPufSealId,
            pufSealCode: item.pufSealCode ?? null,
            pufTemplateCommitment: item.itemPufTemplateCommitment,
            dualLayerStatus: nextDualStatus,
            pufReport: null,
          },
        };
      }

      // Single-layer digital unit: perform atomic verification state update
      const now = new Date();
      const verificationReference = generateVerificationReference();

      await tx
        .update(orderItems)
        .set({
          verificationStatus: 'VERIFIED',
          dualLayerStatus: 'DIGITAL_ONLY_VERIFIED',
          verifiedAt: now,
        })
        .where(eq(orderItems.id, item.orderItemId));

      await tx
        .update(productUnits)
        .set({ status: 'VERIFIED', verifiedAt: now })
        .where(eq(productUnits.id, item.assignedUnitId));

      const siblingItems = await tx
        .select({
          id: orderItems.id,
          verificationStatus: orderItems.verificationStatus,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, item.orderId));

      const allVerified = siblingItems.every(
        (s) => s.id === item.orderItemId || s.verificationStatus === 'VERIFIED'
      );
      if (allVerified) {
        await tx
          .update(orders)
          .set({ status: 'VERIFIED', updatedAt: now })
          .where(eq(orders.id, item.orderId));
      }

      const [log] = await tx
        .insert(verificationLogs)
        .values({
          orderItemId: item.orderItemId,
          customerId,
          scannedProductUnitId: item.assignedUnitId,
          result: 'SUCCESS',
          reason:
            'Cryptographic identity matched, order ownership confirmed, and registration record validated.',
          verificationReference,
        })
        .returning();

      return {
        httpStatus: 200,
        body: {
          verified: true,
          result: 'SUCCESS' as const,
          reasonCode: 'VERIFIED',
          reason:
            'The scanned product identity matches the original company-registered identity assigned to your order.',
          verificationId: log.id,
          verificationReference: log.verificationReference,
          timestamp: now.toISOString(),
          orderId: item.orderId,
          orderNumber: item.orderNumber,
          orderItemId: item.orderItemId,
          orderStatus: allVerified ? ('VERIFIED' as const) : (item.orderStatus as OrderStatus),
          productName: item.productName,
          brand: item.brand,
          companyName: item.companyName,
          imageUrl: item.imageUrl,
          serialNumber: item.assignedSerialNumber,
          batchNumber: item.assignedBatchNumber,
          manufacturingDate: item.assignedManufacturingDate,
          unitCode: item.assignedUnitCode,
          maskedHash: maskVerificationHash(item.assignedUnitHash),
          pufRequired: false,
          dualLayerStatus: 'DIGITAL_ONLY_VERIFIED',
        },
      };
    });

    res.status(verificationOutcome.httpStatus).json(verificationOutcome.body);
  } catch (error) {
    next(error);
  }
});

router.get('/verifications', requireAction('customer:verifications:read'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const rows = await db
      .select({
        id: verificationLogs.id,
        verificationReference: verificationLogs.verificationReference,
        result: verificationLogs.result,
        reason: verificationLogs.reason,
        createdAt: verificationLogs.createdAt,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        orderItemId: orderItems.id,
        expectedVerificationHash: orderItems.expectedVerificationHash,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        unitCode: productUnits.unitCode,
        productName: productListings.name,
        brand: productListings.brand,
        imageUrl: productListings.imageUrl,
        companyName: companyProfiles.companyName,
      })
      .from(verificationLogs)
      .innerJoin(orderItems, eq(verificationLogs.orderItemId, orderItems.id))
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
      .where(eq(verificationLogs.customerId, customerId))
      .orderBy(desc(verificationLogs.createdAt));

    res.json({
      verifications: rows.map((r) => ({
        id: r.id,
        verificationReference: r.verificationReference,
        result: r.result,
        reason: r.reason,
        createdAt: r.createdAt,
        orderId: r.orderId,
        orderNumber: r.orderNumber,
        orderItemId: r.orderItemId,
        serialNumber: r.serialNumber,
        batchNumber: r.batchNumber,
        unitCode: r.unitCode,
        productName: r.productName,
        brand: r.brand,
        imageUrl: r.imageUrl,
        companyName: r.companyName,
        maskedHash: maskVerificationHash(r.expectedVerificationHash),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/verifications/:id/report', requireAction('customer:verifications:read'), async (req: AuthRequest, res, next) => {
  try {
    const customerId = req.authUser!.id;
    const logId = String(req.params.id);

    const rows = await db
      .select({
        id: verificationLogs.id,
        customerId: verificationLogs.customerId,
        verificationReference: verificationLogs.verificationReference,
        result: verificationLogs.result,
        reason: verificationLogs.reason,
        createdAt: verificationLogs.createdAt,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        expectedVerificationHash: orderItems.expectedVerificationHash,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        unitCode: productUnits.unitCode,
        productName: productListings.name,
        brand: productListings.brand,
        category: productListings.category,
        companyName: companyProfiles.companyName,
      })
      .from(verificationLogs)
      .innerJoin(orderItems, eq(verificationLogs.orderItemId, orderItems.id))
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .innerJoin(companyProfiles, eq(productListings.companyId, companyProfiles.id))
      .where(eq(verificationLogs.id, logId))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('Verification report not found.', 404);
    }
    const r = rows[0];
    if (r.customerId !== customerId) {
      throw new AppError('Access denied. You do not own this verification report.', 403);
    }

    const report = {
      id: r.id,
      verificationReference: r.verificationReference,
      result: r.result,
      reason: r.reason,
      timestamp: r.createdAt.toISOString(),
      orderId: r.orderId,
      orderNumber: r.orderNumber,
      productName: r.productName,
      brand: r.brand,
      category: r.category,
      companyName: r.companyName,
      serialNumber: r.serialNumber,
      batchNumber: r.batchNumber,
      manufacturingDate: r.manufacturingDate,
      unitCode: r.unitCode,
      maskedHash: maskVerificationHash(r.expectedVerificationHash),
      disclaimer:
        'TrustMart verifies that the scanned cryptographic product identity matches the manufacturer registration record assigned to this order. It does not independently inspect physical material or package contents.',
    };

    if (req.query.format === 'download') {
      const textReport = [
        '============================================================',
        '         TRUSTMART CRYPTOGRAPHIC AUTHENTICATION REPORT       ',
        '============================================================',
        `Status:                 ${report.result === 'SUCCESS' ? 'AUTHENTIC PRODUCT - IDENTITY VERIFIED' : report.result}`,
        `Verification Reference: ${report.verificationReference}`,
        `Timestamp (UTC):        ${report.timestamp}`,
        `Order Number:           ${report.orderNumber}`,
        `Product Name:           ${report.productName}`,
        `Brand / Manufacturer:   ${report.brand} (${report.companyName})`,
        `Serial Number:          ${report.serialNumber}`,
        `Batch Number:           ${report.batchNumber}`,
        `Unit Code:              ${report.unitCode}`,
        `Masked SHA-256 Hash:    ${report.maskedHash}`,
        '------------------------------------------------------------',
        'Checks:',
        '  [x] Cryptographic identity matched (SHA-256 timing-safe)',
        '  [x] Order ownership confirmed',
        '  [x] Manufacturer registration record validated',
        '------------------------------------------------------------',
        `Disclaimer: ${report.disclaimer}`,
        '============================================================',
      ].join('\n');

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="TrustMart-Certificate-${report.verificationReference}.txt"`
      );
      res.send(textReport);
      return;
    }

    res.json({ report });
  } catch (error) {
    next(error);
  }
});

export default router;
