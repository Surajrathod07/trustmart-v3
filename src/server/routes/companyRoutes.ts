import { Router } from 'express';
import { eq, and, desc, inArray } from 'drizzle-orm';
import QRCode from 'qrcode';
import { db } from '../../db/index.ts';
import {
  companyProfiles,
  users,
  productListings,
  productUnits,
  orders,
  orderItems,
  verificationLogs,
  pufSeals,
  unitCustodyState,
} from '../../db/schema.ts';
import { AuthRequest, requireAuth, requireCompany, requireAction } from '../middleware/auth.ts';
import { authorizeAction } from '../auth/policyEngine.ts';
import { isSchemaMissingError } from '../auth/schemaError.ts';
import { AppError } from '../middleware/errorHandler.ts';
import {
  createProductSchema,
  updateProductSchema,
  registerUnitsSchema,
  updateOrderStatusSchema,
  updateCompanySettingsSchema,
} from '../validators/schemas.ts';
import {
  generateProductToken,
  hashProductToken,
  encryptProductToken,
  decryptProductTokenWithFallback,
  buildQrPayload,
  maskVerificationHash,
  generateUnitCode,
} from '../crypto/cryptoService.ts';
import { canCompanyTransitionOrder, OrderStatus } from '../services/orderLifecycle.ts';

const router = Router();
router.use(requireAuth, requireCompany);

const CATEGORY_DEFAULT_IMAGES: Record<string, string> = {
  Cosmetics: '/src/assets/images/product_cosmetics_serum_1796226663200.jpg',
  Electronics: '/src/assets/images/product_electronics_earbuds_1796226663383.jpg',
  Pharmaceuticals: '/src/assets/images/product_pharma_capsules_1796226662220.jpg',
  Apparel: '/src/assets/images/product_apparel_jacket_1796226665449.jpg',
};

router.get('/dashboard', requireAction('company:dashboard:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;

    const listings = await db
      .select()
      .from(productListings)
      .where(eq(productListings.companyId, companyId));

    const listingIds = listings.map((l) => l.id);
    if (listingIds.length === 0) {
      res.json({
        stats: {
          totalRegisteredUnits: 0,
          availableInventory: 0,
          totalOrders: 0,
          verifiedProducts: 0,
          failedVerifications: 0,
          pendingDeliveries: 0,
        },
        recentOrders: [],
        recentVerifications: [],
      });
      return;
    }

    const units = await db
      .select()
      .from(productUnits)
      .where(inArray(productUnits.productListingId, listingIds));

    const unitIds = units.map((u) => u.id);
    const totalRegisteredUnits = units.length;
    const availableInventory = units.filter((u) => u.status === 'AVAILABLE').length;
    const verifiedProducts = units.filter((u) => u.status === 'VERIFIED').length;

    let recentOrdersList: Array<{
      orderId: string;
      orderNumber: string;
      customerName: string;
      productName: string;
      serialNumber: string;
      status: string;
      createdAt: Date;
    }> = [];
    let totalOrders = 0;
    let pendingDeliveries = 0;
    let recentVerificationsList: Array<{
      id: string;
      verificationReference: string;
      orderNumber: string;
      serialNumber: string;
      productName: string;
      result: string;
      reason: string;
      createdAt: Date;
    }> = [];
    let failedVerifications = 0;

    if (unitIds.length > 0) {
      const companyOrderItems = await db
        .select({
          orderItemId: orderItems.id,
          orderId: orders.id,
          orderNumber: orders.orderNumber,
          orderStatus: orders.status,
          orderCreatedAt: orders.createdAt,
          customerName: users.name,
          unitId: productUnits.id,
          serialNumber: productUnits.serialNumber,
          productName: productListings.name,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .innerJoin(users, eq(orders.customerId, users.id))
        .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
        .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
        .where(inArray(orderItems.productUnitId, unitIds))
        .orderBy(desc(orders.createdAt));

      const uniqueOrderMap = new Map<string, typeof companyOrderItems[0]>();
      for (const row of companyOrderItems) {
        if (!uniqueOrderMap.has(row.orderId)) {
          uniqueOrderMap.set(row.orderId, row);
        }
      }
      totalOrders = uniqueOrderMap.size;
      pendingDeliveries = Array.from(uniqueOrderMap.values()).filter((o) =>
        ['PLACED', 'PROCESSING', 'SHIPPED'].includes(o.orderStatus)
      ).length;

      recentOrdersList = companyOrderItems.slice(0, 5).map((r) => ({
        orderId: r.orderId,
        orderNumber: r.orderNumber,
        customerName: r.customerName,
        productName: r.productName,
        serialNumber: r.serialNumber,
        status: r.orderStatus,
        createdAt: r.orderCreatedAt,
      }));

      const orderItemIds = companyOrderItems.map((i) => i.orderItemId);
      if (orderItemIds.length > 0) {
        const logs = await db
          .select({
            id: verificationLogs.id,
            verificationReference: verificationLogs.verificationReference,
            result: verificationLogs.result,
            reason: verificationLogs.reason,
            createdAt: verificationLogs.createdAt,
            orderNumber: orders.orderNumber,
            serialNumber: productUnits.serialNumber,
            productName: productListings.name,
          })
          .from(verificationLogs)
          .innerJoin(orderItems, eq(verificationLogs.orderItemId, orderItems.id))
          .innerJoin(orders, eq(orderItems.orderId, orders.id))
          .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
          .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
          .where(inArray(verificationLogs.orderItemId, orderItemIds))
          .orderBy(desc(verificationLogs.createdAt));

        failedVerifications = logs.filter((l) => l.result === 'FAILED').length;
        recentVerificationsList = logs.slice(0, 6);
      }
    }

    res.json({
      stats: {
        totalRegisteredUnits,
        availableInventory,
        totalOrders,
        verifiedProducts,
        failedVerifications,
        pendingDeliveries,
      },
      recentOrders: recentOrdersList,
      recentVerifications: recentVerificationsList,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/products', requireAction('company:products:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const listings = await db
      .select()
      .from(productListings)
      .where(eq(productListings.companyId, companyId))
      .orderBy(desc(productListings.createdAt));

    const listingIds = listings.map((l) => l.id);
    const units =
      listingIds.length > 0
        ? await db
            .select({
              id: productUnits.id,
              productListingId: productUnits.productListingId,
              status: productUnits.status,
            })
            .from(productUnits)
            .where(inArray(productUnits.productListingId, listingIds))
        : [];

    const result = listings.map((listing) => {
      const listingUnits = units.filter((u) => u.productListingId === listing.id);
      const registeredUnits = listingUnits.length;
      const availableStock = listingUnits.filter((u) => u.status === 'AVAILABLE').length;
      const assignedUnits = listingUnits.filter(
        (u) => u.status === 'ASSIGNED' || u.status === 'VERIFIED'
      ).length;
      const verifiedUnits = listingUnits.filter((u) => u.status === 'VERIFIED').length;
      return {
        ...listing,
        registeredUnits,
        availableStock,
        assignedUnits,
        verifiedUnits,
      };
    });

    res.json({ products: result });
  } catch (error) {
    next(error);
  }
});

router.post('/products', requireAction('cp1:products:write'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const input = createProductSchema.parse(req.body);
    const imageUrl = input.imageUrl || CATEGORY_DEFAULT_IMAGES[input.category];

    const [created] = await db
      .insert(productListings)
      .values({
        companyId,
        name: input.name,
        brand: input.brand,
        category: input.category,
        description: input.description,
        price: input.price,
        imageUrl,
        modelNumber: input.modelNumber || '',
        manufacturingDetails: input.manufacturingDetails || '',
      })
      .returning();

    res.status(201).json({
      product: {
        ...created,
        registeredUnits: 0,
        availableStock: 0,
        assignedUnits: 0,
        verifiedUnits: 0,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/products/:id', requireAction('cp1:products:write'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const productId = String(req.params.id);
    const input = updateProductSchema.parse(req.body);

    const existing = await db
      .select()
      .from(productListings)
      .where(and(eq(productListings.id, productId), eq(productListings.companyId, companyId)))
      .limit(1);

    if (existing.length === 0) {
      throw new AppError('Product listing not found.', 404);
    }

    const [updated] = await db
      .update(productListings)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.brand !== undefined ? { brand: input.brand } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.price !== undefined ? { price: input.price } : {}),
        ...(input.imageUrl !== undefined
          ? { imageUrl: input.imageUrl || CATEGORY_DEFAULT_IMAGES[input.category || existing[0].category] }
          : {}),
        ...(input.modelNumber !== undefined ? { modelNumber: input.modelNumber } : {}),
        ...(input.manufacturingDetails !== undefined
          ? { manufacturingDetails: input.manufacturingDetails }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(productListings.id, productId))
      .returning();

    res.json({ product: updated });
  } catch (error) {
    next(error);
  }
});

router.post('/products/:id/units', requireAction('cp1:units:mint'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const productId = String(req.params.id);
    const input = registerUnitsSchema.parse(req.body);

    const listingRows = await db
      .select()
      .from(productListings)
      .where(and(eq(productListings.id, productId), eq(productListings.companyId, companyId)))
      .limit(1);

    if (listingRows.length === 0) {
      throw new AppError('Product listing not found or unauthorized.', 404);
    }

    const createdUnits = await db.transaction(async (tx) => {
      const inserted = [];
      for (let i = 0; i < input.quantity; i++) {
        const serialNumber =
          input.quantity === 1
            ? input.serialNumber
            : `${input.serialNumber}-${String(i + 1).padStart(3, '0')}`;

        const token = generateProductToken();
        const verificationHash = hashProductToken(token);
        const encrypted = encryptProductToken(token);
        const unitCode = generateUnitCode();

        const [unit] = await tx
          .insert(productUnits)
          .values({
            unitCode,
            productListingId: productId,
            serialNumber,
            batchNumber: input.batchNumber,
            manufacturingDate: input.manufacturingDate,
            verificationHash,
            encryptedToken: encrypted.encryptedToken,
            encryptionIV: encrypted.encryptionIV,
            encryptionAuthTag: encrypted.encryptionAuthTag,
            status: 'AVAILABLE',
          })
          .returning();

        const qrDataUrl = await QRCode.toDataURL(buildQrPayload(token), {
          width: 320,
          margin: 4,
          errorCorrectionLevel: 'M',
          color: { dark: '#111827', light: '#FFFFFF' },
        });

        inserted.push({
          id: unit.id,
          unitCode: unit.unitCode,
          productListingId: unit.productListingId,
          serialNumber: unit.serialNumber,
          batchNumber: unit.batchNumber,
          manufacturingDate: unit.manufacturingDate,
          maskedHash: maskVerificationHash(unit.verificationHash),
          status: unit.status,
          createdAt: unit.createdAt,
          qrDataUrl,
        });
      }
      return inserted;
    });

    res.status(201).json({ units: createdUnits });
  } catch (error) {
    next(error);
  }
});

router.get('/units', requireAction('company:units:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const rows = await db
      .select({
        id: productUnits.id,
        unitCode: productUnits.unitCode,
        productListingId: productUnits.productListingId,
        productName: productListings.name,
        brand: productListings.brand,
        category: productListings.category,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        verificationHash: productUnits.verificationHash,
        status: productUnits.status,
        hasPufSeal: productUnits.hasPufSeal,
        pufSealId: productUnits.pufSealId,
        pufSealCode: pufSeals.sealCode,
        pufEnrollmentStatus: pufSeals.enrollmentStatus,
        pufTemplateCommitment: pufSeals.templateCommitment,
        createdAt: productUnits.createdAt,
        verifiedAt: productUnits.verifiedAt,
      })
      .from(productUnits)
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .leftJoin(pufSeals, eq(productUnits.pufSealId, pufSeals.id))
      .where(eq(productListings.companyId, companyId))
      .orderBy(desc(productUnits.createdAt));

    res.json({
      units: rows.map((r) => ({
        id: r.id,
        unitCode: r.unitCode,
        productListingId: r.productListingId,
        productName: r.productName,
        brand: r.brand,
        category: r.category,
        serialNumber: r.serialNumber,
        batchNumber: r.batchNumber,
        manufacturingDate: r.manufacturingDate,
        maskedHash: maskVerificationHash(r.verificationHash),
        status: r.status,
        hasPufSeal: r.hasPufSeal === 1,
        pufSealId: r.pufSealId,
        pufSealCode: r.pufSealCode,
        pufEnrollmentStatus: r.pufEnrollmentStatus,
        pufTemplateCommitment: r.pufTemplateCommitment,
        createdAt: r.createdAt,
        verifiedAt: r.verifiedAt,
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/units/:id/qr', requireAction('company:units:qr:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const unitId = String(req.params.id);
    const format = String(req.query.format || 'json');

    const rows = await db
      .select({
        id: productUnits.id,
        unitCode: productUnits.unitCode,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        verificationHash: productUnits.verificationHash,
        encryptedToken: productUnits.encryptedToken,
        encryptionIV: productUnits.encryptionIV,
        encryptionAuthTag: productUnits.encryptionAuthTag,
        status: productUnits.status,
        createdAt: productUnits.createdAt,
        companyId: productListings.companyId,
        productName: productListings.name,
        brand: productListings.brand,
      })
      .from(productUnits)
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .where(eq(productUnits.id, unitId))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('Product unit not found.', 404);
    }

    const unit = rows[0];
    if (unit.companyId !== companyId) {
      throw new AppError('Access denied. You do not own this product unit.', 403);
    }

    let token: string;
    try {
      const result = decryptProductTokenWithFallback(
        unit.encryptedToken,
        unit.encryptionIV,
        unit.encryptionAuthTag,
        unit.verificationHash
      );
      token = result.token;

      if (result.usedLegacyKey && process.env.ALLOW_QR_REENCRYPT_ON_READ === 'true') {
        const reEncrypted = encryptProductToken(token);
        await db
          .update(productUnits)
          .set({
            encryptedToken: reEncrypted.encryptedToken,
            encryptionIV: reEncrypted.encryptionIV,
            encryptionAuthTag: reEncrypted.encryptionAuthTag,
          })
          .where(eq(productUnits.id, unit.id));
      }
    } catch {
      throw new AppError(
        'QR label ciphertext could not be authenticated with the current encryption key. Please register a replacement unit.',
        422
      );
    }
    const payload = buildQrPayload(token);

    if (format === 'png') {
      const pngBuffer = await QRCode.toBuffer(payload, {
        type: 'png',
        width: 512,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: { dark: '#111827', light: '#FFFFFF' },
      });
      if (
        pngBuffer.length < 16 ||
        pngBuffer[0] !== 0x89 ||
        pngBuffer[1] !== 0x50 ||
        pngBuffer[2] !== 0x4e ||
        pngBuffer[3] !== 0x47
      ) {
        throw new AppError('Generated QR image failed PNG binary verification.', 500);
      }
      const safeSerial = unit.serialNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Length', String(pngBuffer.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="TrustMart-QR-${safeSerial}.png"`
      );
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).end(pngBuffer);
      return;
    }

    const qrDataUrl = await QRCode.toDataURL(payload, {
      width: 400,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#111827', light: '#FFFFFF' },
    });

    res.json({
      unitId: unit.id,
      unitCode: unit.unitCode,
      serialNumber: unit.serialNumber,
      batchNumber: unit.batchNumber,
      manufacturingDate: unit.manufacturingDate,
      productName: unit.productName,
      brand: unit.brand,
      maskedHash: maskVerificationHash(unit.verificationHash),
      status: unit.status,
      createdAt: unit.createdAt,
      qrDataUrl,
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/units/:id/revoke', requireAction('cp1:units:revoke'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const unitId = String(req.params.id);

    const rows = await db
      .select({
        id: productUnits.id,
        companyId: productListings.companyId,
        status: productUnits.status,
      })
      .from(productUnits)
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .where(eq(productUnits.id, unitId))
      .limit(1);

    if (rows.length === 0) {
      throw new AppError('Product unit not found.', 404);
    }
    if (rows[0].companyId !== companyId) {
      throw new AppError('Access denied.', 403);
    }

    const [updated] = await db
      .update(productUnits)
      .set({ status: 'REVOKED' })
      .where(eq(productUnits.id, unitId))
      .returning({ id: productUnits.id, status: productUnits.status });

    res.json({ unit: updated });
  } catch (error) {
    next(error);
  }
});

router.get('/orders', requireAction('company:orders:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;

    const rows = await db
      .select({
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        orderStatus: orders.status,
        totalAmount: orders.totalAmount,
        shippedAt: orders.shippedAt,
        deliveredAt: orders.deliveredAt,
        orderCreatedAt: orders.createdAt,
        orderUpdatedAt: orders.updatedAt,
        customerName: users.name,
        customerEmail: users.email,
        orderItemId: orderItems.id,
        productUnitId: orderItems.productUnitId,
        expectedVerificationHash: orderItems.expectedVerificationHash,
        unitPrice: orderItems.unitPrice,
        verificationStatus: orderItems.verificationStatus,
        verifiedAt: orderItems.verifiedAt,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        unitCode: productUnits.unitCode,
        hasPufSeal: productUnits.hasPufSeal,
        pufSealId: orderItems.pufSealId,
        dualLayerStatus: orderItems.dualLayerStatus,
        pufSealCode: pufSeals.sealCode,
        productName: productListings.name,
        brand: productListings.brand,
        category: productListings.category,
        imageUrl: productListings.imageUrl,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(users, eq(orders.customerId, users.id))
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .leftJoin(pufSeals, eq(orderItems.pufSealId, pufSeals.id))
      .where(eq(productListings.companyId, companyId))
      .orderBy(desc(orders.createdAt));

    const orderMap = new Map<
      string,
      {
        id: string;
        orderNumber: string;
        customerName: string;
        customerEmail: string;
        status: string;
        totalAmount: number;
        shippedAt: Date | null;
        deliveredAt: Date | null;
        createdAt: Date;
        updatedAt: Date;
        items: Array<{
          id: string;
          orderId: string;
          productUnitId: string;
          productName: string;
          brand: string;
          category: string;
          imageUrl: string;
          serialNumber: string;
          batchNumber: string;
          manufacturingDate: string;
          unitCode: string;
          unitPrice: number;
          verificationStatus: string;
          verifiedAt: Date | null;
          maskedExpectedHash: string;
          hasPufSeal: boolean;
          pufSealCode: string | null;
          dualLayerStatus: string;
        }>;
      }
    >();

    for (const row of rows) {
      if (!orderMap.has(row.orderId)) {
        orderMap.set(row.orderId, {
          id: row.orderId,
          orderNumber: row.orderNumber,
          customerName: row.customerName,
          customerEmail: row.customerEmail,
          status: row.orderStatus,
          totalAmount: row.totalAmount,
          shippedAt: row.shippedAt,
          deliveredAt: row.deliveredAt,
          createdAt: row.orderCreatedAt,
          updatedAt: row.orderUpdatedAt,
          items: [],
        });
      }
      orderMap.get(row.orderId)!.items.push({
        id: row.orderItemId,
        orderId: row.orderId,
        productUnitId: row.productUnitId,
        productName: row.productName,
        brand: row.brand,
        category: row.category,
        imageUrl: row.imageUrl,
        serialNumber: row.serialNumber,
        batchNumber: row.batchNumber,
        manufacturingDate: row.manufacturingDate,
        unitCode: row.unitCode,
        unitPrice: row.unitPrice,
        verificationStatus: row.verificationStatus,
        verifiedAt: row.verifiedAt,
        maskedExpectedHash: maskVerificationHash(row.expectedVerificationHash),
        hasPufSeal: row.hasPufSeal === 1 && Boolean(row.pufSealId),
        pufSealCode: row.pufSealCode ?? null,
        dualLayerStatus: row.dualLayerStatus,
      });
    }

    res.json({ orders: Array.from(orderMap.values()) });
  } catch (error) {
    next(error);
  }
});

router.get('/orders/:id/shipping-labels', requireAction('company:orders:labels:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const orderId = String(req.params.id);

    const rows = await db
      .select({
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        orderStatus: orders.status,
        totalAmount: orders.totalAmount,
        shippedAt: orders.shippedAt,
        deliveredAt: orders.deliveredAt,
        orderCreatedAt: orders.createdAt,
        customerName: users.name,
        customerEmail: users.email,
        orderItemId: orderItems.id,
        unitPrice: orderItems.unitPrice,
        verificationStatus: orderItems.verificationStatus,
        productUnitId: productUnits.id,
        unitCode: productUnits.unitCode,
        serialNumber: productUnits.serialNumber,
        batchNumber: productUnits.batchNumber,
        manufacturingDate: productUnits.manufacturingDate,
        verificationHash: productUnits.verificationHash,
        encryptedToken: productUnits.encryptedToken,
        encryptionIV: productUnits.encryptionIV,
        encryptionAuthTag: productUnits.encryptionAuthTag,
        hasPufSeal: productUnits.hasPufSeal,
        pufSealCode: pufSeals.sealCode,
        productName: productListings.name,
        brand: productListings.brand,
        imageUrl: productListings.imageUrl,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(users, eq(orders.customerId, users.id))
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .leftJoin(pufSeals, eq(orderItems.pufSealId, pufSeals.id))
      .where(and(eq(orders.id, orderId), eq(productListings.companyId, companyId)));

    if (rows.length === 0) {
      const existingOrder = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (existingOrder.length > 0) {
        throw new AppError('Access denied. This order does not belong to your company.', 403);
      }
      throw new AppError('Order not found for this company.', 404);
    }

    // CP4 couriers may only access shipping labels for parcels explicitly assigned to them
    if (req.authUser!.activeRole === 'CP4') {
      try {
        const unitIds = rows.map((r) => r.productUnitId);
        const custodyRows = await db
          .select({
            productUnitId: unitCustodyState.productUnitId,
            assignedCourierUserId: unitCustodyState.assignedCourierUserId,
          })
          .from(unitCustodyState)
          .where(inArray(unitCustodyState.productUnitId, unitIds));
        const hasAssigned = custodyRows.some(
          (c) => c.assignedCourierUserId === req.authUser!.id
        );
        if (!hasAssigned) {
          throw new AppError(
            'Access denied: delivery couriers can only view labels for assigned parcels.',
            403,
            'NOT_ASSIGNED'
          );
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (isSchemaMissingError(err)) {
          throw new AppError(
            'Custody assignment verification is required before CP4 courier label access.',
            403,
            'NOT_ASSIGNED'
          );
        }
        throw err;
      }
    }

    const first = rows[0];
    const labels = [];
    for (const row of rows) {
      let token: string;
      try {
        const decrypted = decryptProductTokenWithFallback(
          row.encryptedToken,
          row.encryptionIV,
          row.encryptionAuthTag,
          row.verificationHash
        );
        token = decrypted.token;
        if (decrypted.usedLegacyKey && process.env.ALLOW_QR_REENCRYPT_ON_READ === 'true') {
          const reEncrypted = encryptProductToken(token);
          await db
            .update(productUnits)
            .set({
              encryptedToken: reEncrypted.encryptedToken,
              encryptionIV: reEncrypted.encryptionIV,
              encryptionAuthTag: reEncrypted.encryptionAuthTag,
            })
            .where(eq(productUnits.id, row.productUnitId));
        }
      } catch {
        throw new AppError(
          `Unable to decrypt QR identity for unit ${row.serialNumber}.`,
          422
        );
      }

      const qrDataUrl = await QRCode.toDataURL(buildQrPayload(token), {
        width: 360,
        margin: 4,
        errorCorrectionLevel: 'M',
        color: { dark: '#111827', light: '#FFFFFF' },
      });

      labels.push({
        orderItemId: row.orderItemId,
        productUnitId: row.productUnitId,
        unitCode: row.unitCode,
        serialNumber: row.serialNumber,
        batchNumber: row.batchNumber,
        manufacturingDate: row.manufacturingDate,
        productName: row.productName,
        brand: row.brand,
        imageUrl: row.imageUrl,
        unitPrice: row.unitPrice,
        verificationStatus: row.verificationStatus,
        maskedHash: maskVerificationHash(row.verificationHash),
        qrDataUrl,
        hasPufSeal: row.hasPufSeal === 1 && Boolean(row.pufSealCode),
        pufSealCode: row.pufSealCode ?? null,
      });
    }

    res.json({
      order: {
        id: first.orderId,
        orderNumber: first.orderNumber,
        status: first.orderStatus,
        customerName: first.customerName,
        customerEmail: first.customerEmail,
        totalAmount: first.totalAmount,
        createdAt: first.orderCreatedAt,
        shippedAt: first.shippedAt,
        deliveredAt: first.deliveredAt,
      },
      labels,
    });
  } catch (error) {
    next(error);
  }
});

router.patch(
  '/orders/:id/status',
  requireAction('checkpoint:orders:update_status'),
  async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const orderId = String(req.params.id);
    const input = updateOrderStatusSchema.parse(req.body);

    const transitionDecision = authorizeAction(
      req.policySubject,
      'checkpoint:orders:update_status',
      { companyId, orderTargetStatus: input.status }
    );
    if (!transitionDecision.allowed) {
      res.status(transitionDecision.statusCode).json({
        error: transitionDecision.reason,
        code: transitionDecision.code,
      });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const ownershipRows = await tx
        .select({
          orderId: orders.id,
          currentStatus: orders.status,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
        .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
        .where(and(eq(orders.id, orderId), eq(productListings.companyId, companyId)))
        .limit(1);

      if (ownershipRows.length === 0) {
        throw new AppError('Order not found for this company.', 404);
      }

      const currentStatus = ownershipRows[0].currentStatus as OrderStatus;
      if (!canCompanyTransitionOrder(currentStatus, input.status)) {
        throw new AppError(
          `Invalid order status transition from ${currentStatus} to ${input.status}.`,
          400
        );
      }

      // Block legacy order advancement if any unit in this order has an active custody discrepancy hold
      if (input.status === 'SHIPPED') {
        try {
          const heldRows = await tx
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
              'Cannot advance this order while a bound unit is on DISCREPANCY_HOLD.',
              409,
              'UNIT_ON_HOLD'
            );
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
          if (!isSchemaMissingError(err)) throw err;
        }
      }

      const now = new Date();
      const [row] = await tx
        .update(orders)
        .set({
          status: input.status,
          updatedAt: now,
          ...(input.status === 'SHIPPED' ? { shippedAt: now } : {}),
        })
        .where(eq(orders.id, orderId))
        .returning();

      return row;
    });

    res.json({ order: updated });
  } catch (error) {
    next(error);
  }
});

router.get('/verifications', requireAction('company:verifications:read'), async (req: AuthRequest, res, next) => {
  try {
    const companyId = req.authUser!.companyProfile!.id;
    const resultFilter = req.query.result ? String(req.query.result) : null;

    const rows = await db
      .select({
        id: verificationLogs.id,
        verificationReference: verificationLogs.verificationReference,
        result: verificationLogs.result,
        reason: verificationLogs.reason,
        createdAt: verificationLogs.createdAt,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        serialNumber: productUnits.serialNumber,
        unitCode: productUnits.unitCode,
        productName: productListings.name,
      })
      .from(verificationLogs)
      .innerJoin(orderItems, eq(verificationLogs.orderItemId, orderItems.id))
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(productUnits, eq(orderItems.productUnitId, productUnits.id))
      .innerJoin(productListings, eq(productUnits.productListingId, productListings.id))
      .where(eq(productListings.companyId, companyId))
      .orderBy(desc(verificationLogs.createdAt));

    const filtered = resultFilter
      ? rows.filter((r) => r.result === resultFilter)
      : rows;

    res.json({ verifications: filtered });
  } catch (error) {
    next(error);
  }
});

router.patch('/settings', requireAction('company:settings:update'), async (req: AuthRequest, res, next) => {
  try {
    const userId = req.authUser!.id;
    const companyId = req.authUser!.companyProfile!.id;
    const input = updateCompanySettingsSchema.parse(req.body);

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ name: input.contactName, updatedAt: new Date() })
        .where(eq(users.id, userId));
      await tx
        .update(companyProfiles)
        .set({
          companyName: input.companyName,
          companyDescription: input.companyDescription,
        })
        .where(eq(companyProfiles.id, companyId));
    });

    res.json({
      companyProfile: {
        id: companyId,
        companyName: input.companyName,
        companyDescription: input.companyDescription,
      },
      contactName: input.contactName,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
