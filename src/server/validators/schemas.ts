import { z } from 'zod';

export const companyRegisterSchema = z.object({
  companyName: z.string().trim().min(2, 'Company name must be at least 2 characters').max(100),
  companyDescription: z.string().trim().max(500).optional().default(''),
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email('Valid company email is required').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be under 128 characters'),
});

export const customerRegisterSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be under 128 characters'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
  expectedRole: z.enum(['COMPANY', 'CUSTOMER']).optional(),
});

export const firebaseAuthSchema = z.object({
  role: z.enum(['COMPANY', 'CUSTOMER']),
  companyName: z.string().trim().min(2).max(100).optional(),
  companyDescription: z.string().trim().max(500).optional(),
});

const safeImageUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (!val) return true;
      if (val.startsWith('/src/assets/') || val.startsWith('/assets/')) return true;
      try {
        const u = new URL(val);
        return u.protocol === 'https:' || u.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Image URL must be a valid HTTP(S) URL or local asset path' }
  );

export const createProductSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required').max(140),
  brand: z.string().trim().min(1, 'Brand is required').max(80),
  category: z.enum(['Cosmetics', 'Electronics', 'Pharmaceuticals', 'Apparel']),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2000),
  price: z.coerce.number().int().min(1, 'Price must be at least ₹1').max(10000000),
  imageUrl: safeImageUrlSchema.optional().default(''),
  modelNumber: z.string().trim().max(80).optional().default(''),
  manufacturingDetails: z.string().trim().max(500).optional().default(''),
});

export const updateProductSchema = createProductSchema.partial();

export const registerUnitsSchema = z.object({
  serialNumber: z.string().trim().min(2, 'Serial number is required').max(64),
  batchNumber: z.string().trim().min(2, 'Batch number is required').max(64),
  manufacturingDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Manufacturing date must be YYYY-MM-DD'),
  quantity: z.coerce.number().int().min(1).max(50).default(1),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(['PROCESSING', 'SHIPPED']),
});

export const updateCompanySettingsSchema = z.object({
  companyName: z.string().trim().min(2).max(100),
  companyDescription: z.string().trim().max(500).default(''),
  contactName: z.string().trim().min(2).max(100),
});

export const placeOrderSchema = z.union([
  z.object({
    productListingId: z.string().uuid('Invalid product listing ID'),
    quantity: z.coerce.number().int().min(1).max(10).default(1),
  }),
  z.object({
    items: z
      .array(
        z.object({
          productListingId: z.string().uuid('Invalid product listing ID'),
          quantity: z.coerce.number().int().min(1).max(10),
        })
      )
      .min(1, 'Order must contain at least one item')
      .max(10),
  }),
]);

export const verifyProductSchema = z.object({
  orderItemId: z.string().uuid('Invalid order item ID'),
  qrPayload: z.string().trim().min(1, 'QR payload is required').max(512),
});

export const pufPoseIdSchema = z.enum([
  'POSE_A_NORMAL',
  'POSE_B_LEFT_30',
  'POSE_C_RIGHT_30',
  'POSE_D_FWD_30',
  'POSE_E_BACK_30',
]);

export const pufQualityCheckSchema = z.object({
  poseId: pufPoseIdSchema,
  imageDataUrl: z.string().min(64, 'Image data URL is required').max(2_500_000),
});

export const pufEnrollUnitSchema = z.object({
  sealCode: z.string().trim().min(3).max(48).optional(),
  sealDescription: z.string().trim().max(400).optional().default(''),
  enrollmentMode: z
    .enum(['LIVE_CAMERA', 'UPLOAD_FALLBACK', 'HYBRID'])
    .optional()
    .default('LIVE_CAMERA'),
  captures: z
    .array(
      z.object({
        poseId: pufPoseIdSchema,
        sampleIndex: z.union([z.literal(1), z.literal(2)]),
        imageDataUrl: z.string().min(64).max(2_500_000),
      })
    )
    .length(10, 'Exactly 10 reference captures across 5 orientations (2 per pose) are required.'),
});

export const pufCalibrationUpdateSchema = z
  .object({
    calibrationName: z.string().trim().min(2).max(64).default('Prototype Calibration'),
    weightGeometric: z.coerce.number().int().min(0).max(100),
    weightTexture: z.coerce.number().int().min(0).max(100),
    weightStructural: z.coerce.number().int().min(0).max(100),
    weightReflectance: z.coerce.number().int().min(0).max(100),
    passThreshold: z.coerce.number().int().min(300).max(980),
    inconclusiveThreshold: z.coerce.number().int().min(200).max(900),
    minSharpnessScore: z.coerce.number().int().min(20).max(95),
    maxGlareRatio: z.coerce.number().int().min(5).max(50),
  })
  .refine(
    (v) => v.weightGeometric + v.weightTexture + v.weightStructural + v.weightReflectance === 100,
    { message: 'Feature weights must sum to 100%.' }
  )
  .refine((v) => v.passThreshold > v.inconclusiveThreshold, {
    message: 'Pass threshold must exceed inconclusive threshold.',
  });

export const pufChallengeStartSchema = z.object({
  orderItemId: z.string().uuid('Invalid order item ID'),
});

export const pufChallengeSubmitSchema = z.object({
  sessionToken: z.string().trim().min(16).max(128),
  challengeNonce: z.string().trim().min(16).max(128),
  captures: z
    .array(
      z.object({
        poseId: pufPoseIdSchema,
        imageDataUrl: z.string().min(64).max(2_500_000),
      })
    )
    .length(3, 'Exactly 3 challenge pose captures are required.'),
});

