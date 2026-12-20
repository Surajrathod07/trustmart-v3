import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  users,
  companyProfiles,
  productListings,
  productUnits,
  orders,
  orderItems,
  verificationLogs,
} from './schema.ts';
import {
  generateProductToken,
  hashProductToken,
  encryptProductToken,
  generateUnitCode,
  generateOrderNumber,
  generateVerificationReference,
} from '../server/crypto/cryptoService.ts';

interface CatalogSeedEntry {
  name: string;
  brand: string;
  category: 'Cosmetics' | 'Electronics' | 'Pharmaceuticals' | 'Apparel';
  description: string;
  modelNumber: string;
  manufacturingDetails: string;
  price: number;
  imageUrl: string;
  serialPrefix: string;
  batchNumber: string;
  manufacturingDate: string;
  minAvailableUnits: number;
}

const CATALOG_SEED: CatalogSeedEntry[] = [
  // ================= COSMETICS (5) =================
  {
    name: 'Botanical Restore Facial Serum 30ml',
    brand: 'Botanical Lab',
    category: 'Cosmetics',
    description:
      'Cold-pressed squalane and niacinamide restorative facial serum bottled in UV-shielded frosted glass with unit-level cryptographic seal.',
    modelNumber: 'BL-SERUM-030',
    manufacturingDetails: 'Manufactured in Bengaluru Cleanroom Facility · Batch-tracked glass dropper',
    price: 2499,
    imageUrl: '/src/assets/images/product_cosmetics_serum_1796226663200.jpg',
    serialPrefix: 'BL-SRM-26',
    batchNumber: 'BATCH-COS-041',
    manufacturingDate: '2026-10-12',
    minAvailableUnits: 5,
  },
  {
    name: 'Hydrating Vitamin C Face Serum',
    brand: 'Botanical Lab',
    category: 'Cosmetics',
    description:
      'Stabilized 15% L-ascorbic acid and hyaluronic acid brightening serum sealed with an individual tamper-evident TrustMart QR label.',
    modelNumber: 'BL-VITC-030',
    manufacturingDetails: 'Dermatology Demo Line · Amber UV dropper bottle with unit serial seal',
    price: 1899,
    imageUrl: '/assets/products/cosmetics-vitc-serum.svg',
    serialPrefix: 'BL-VTC-26',
    batchNumber: 'BATCH-COS-102',
    manufacturingDate: '2026-11-04',
    minAvailableUnits: 5,
  },
  {
    name: 'SPF 50 Daily Protection Sunscreen',
    brand: 'Botanical Lab',
    category: 'Cosmetics',
    description:
      'Lightweight broad-spectrum PA++++ mineral-hybrid daily sunscreen formulated for non-greasy wear and unit-verified packaging.',
    modelNumber: 'BL-SPF-050',
    manufacturingDetails: 'ISO Cosmetics Demo Facility · Outer carton cryptographic QR seal',
    price: 949,
    imageUrl: '/assets/products/cosmetics-sunscreen.svg',
    serialPrefix: 'BL-SPF-26',
    batchNumber: 'BATCH-COS-108',
    manufacturingDate: '2026-11-10',
    minAvailableUnits: 5,
  },
  {
    name: 'Deep Hydration Face Moisturizer',
    brand: 'Botanical Lab',
    category: 'Cosmetics',
    description:
      'Ceramide NP and oat lipid barrier repair cream packaged in a 50ml double-wall jar with batch-tracked unit authentication.',
    modelNumber: 'BL-MOIST-050',
    manufacturingDetails: 'Microbiome Barrier Demo Series · Batch-verified 50ml jar',
    price: 1450,
    imageUrl: '/assets/products/cosmetics-moisturizer.svg',
    serialPrefix: 'BL-MST-26',
    batchNumber: 'BATCH-COS-114',
    manufacturingDate: '2026-11-15',
    minAvailableUnits: 5,
  },
  {
    name: 'Gentle Herbal Face Cleanser',
    brand: 'Botanical Lab',
    category: 'Cosmetics',
    description:
      'pH-balanced centella and green tea amino-acid gel cleanser bottled with a unique SHA-256 bound product label.',
    modelNumber: 'BL-CLNS-100',
    manufacturingDetails: 'Botanical Extraction Line · 150ml pump bottle with neck seal',
    price: 799,
    imageUrl: '/assets/products/cosmetics-cleanser.svg',
    serialPrefix: 'BL-CLN-26',
    batchNumber: 'BATCH-COS-119',
    manufacturingDate: '2026-11-18',
    minAvailableUnits: 5,
  },

  // ================= ELECTRONICS (6) =================
  {
    name: 'Aurae ANC Studio Wireless Earbuds',
    brand: 'Aurae Audio',
    category: 'Electronics',
    description:
      'Adaptive hybrid active noise-canceling wireless earbuds housed in an anodized charcoal aluminum charging case with verified serial identity.',
    modelNumber: 'AA-ANC-400',
    manufacturingDetails: 'Precision Acoustic Assembly · RoHS & BIS certified hardware',
    price: 8999,
    imageUrl: '/src/assets/images/product_electronics_earbuds_1796226663383.jpg',
    serialPrefix: 'AA-EAR-26',
    batchNumber: 'BATCH-ELC-118',
    manufacturingDate: '2026-11-02',
    minAvailableUnits: 5,
  },
  {
    name: 'Wireless Bluetooth Earbuds',
    brand: 'Aurae Audio',
    category: 'Electronics',
    description:
      'Compact Bluetooth 5.4 low-latency true wireless earbuds with 32-hour pocket charging case and unit-bound cryptographic authenticity seal.',
    modelNumber: 'AA-WLS-100',
    manufacturingDetails: 'Aurae Compact Series · Laser-etched case serial & sealed box QR',
    price: 2999,
    imageUrl: '/assets/products/electronics-earbuds.svg',
    serialPrefix: 'AA-WLS-26',
    batchNumber: 'BATCH-ELC-201',
    manufacturingDate: '2026-11-06',
    minAvailableUnits: 5,
  },
  {
    name: 'Smart Fitness Watch',
    brand: 'Aegis Pulse',
    category: 'Electronics',
    description:
      'AMOLED multisport fitness smartwatch featuring dual-band GPS, continuous optical heart-rate tracking, and unit-level serial attestation.',
    modelNumber: 'AP-SFW-220',
    manufacturingDetails: 'Aegis Wearable Assembly · Water-resistant chassis with sealed box QR',
    price: 6499,
    imageUrl: '/assets/products/electronics-smartwatch.svg',
    serialPrefix: 'AP-SFW-26',
    batchNumber: 'BATCH-ELC-209',
    manufacturingDate: '2026-11-09',
    minAvailableUnits: 5,
  },
  {
    name: '20,000mAh Power Bank',
    brand: 'Aegis Pulse',
    category: 'Electronics',
    description:
      'High-density 20,000mAh lithium-polymer portable battery pack with dual USB-C bidirectional fast charging and thermal safety verification.',
    modelNumber: 'AP-PBK-20K',
    manufacturingDetails: 'BIS Demo Compliance Cell Pack · Individual cell batch & QR tracking',
    price: 2499,
    imageUrl: '/assets/products/electronics-powerbank.svg',
    serialPrefix: 'AP-PBK-26',
    batchNumber: 'BATCH-ELC-215',
    manufacturingDate: '2026-11-12',
    minAvailableUnits: 5,
  },
  {
    name: '65W USB-C Fast Charger',
    brand: 'Aegis Pulse',
    category: 'Electronics',
    description:
      'Compact GaN 65W PD 3.0 PPS wall adapter engineered for laptops and smartphones, protected against counterfeit clones via TrustMart QR.',
    modelNumber: 'AP-CHG-065',
    manufacturingDetails: 'GaN Power Electronics Line · Over-voltage tested & unit-serialized',
    price: 1999,
    imageUrl: '/assets/products/electronics-charger.svg',
    serialPrefix: 'AP-CHG-26',
    batchNumber: 'BATCH-ELC-221',
    manufacturingDate: '2026-11-14',
    minAvailableUnits: 5,
  },
  {
    name: 'Portable Bluetooth Speaker',
    brand: 'Aurae Audio',
    category: 'Electronics',
    description:
      'IP67 dust- and water-resistant 20W acoustic driver portable speaker with 18-hour playback and verified factory unit tag.',
    modelNumber: 'AA-SPK-360',
    manufacturingDetails: 'Aurae Acoustic Lab · Neodymium driver assembly with sealed label',
    price: 3999,
    imageUrl: '/assets/products/electronics-speaker.svg',
    serialPrefix: 'AA-SPK-26',
    batchNumber: 'BATCH-ELC-229',
    manufacturingDate: '2026-11-20',
    minAvailableUnits: 5,
  },

  // ================= PHARMACEUTICALS (6) =================
  {
    name: 'Emerald-D Oral Solution 200ml',
    brand: 'Mediclinica',
    category: 'Pharmaceuticals',
    description:
      'Demo pharmaceutical listing: cholecalciferol oral solution carton mockup demonstrating tamper-evident cryptographic unit authentication (non-clinical demo).',
    modelNumber: 'MC-EMD-200',
    manufacturingDetails: 'Demonstration Pharmaceutical SKU · Cryptographic packaging seal demo only (not clinically certified)',
    price: 640,
    imageUrl: '/src/assets/images/product_pharma_capsules_1796226662220.jpg',
    serialPrefix: 'MC-EMD-26',
    batchNumber: 'BATCH-PHM-904',
    manufacturingDate: '2026-09-24',
    minAvailableUnits: 5,
  },
  {
    name: 'Vitamin C Supplement Tablets',
    brand: 'Mediclinica',
    category: 'Pharmaceuticals',
    description:
      'Demo pharmaceutical listing: 60 chewable ascorbic acid supplement tablet bottle mockup showcasing batch-level QR authentication (non-clinical demo).',
    modelNumber: 'MC-VTC-060',
    manufacturingDetails: 'Demonstration Nutraceutical SKU · Tamper-evident cap seal for TrustMart demo only',
    price: 420,
    imageUrl: '/assets/products/pharma-vitc-tablets.svg',
    serialPrefix: 'MC-VTC-26',
    batchNumber: 'BATCH-PHM-912',
    manufacturingDate: '2026-10-18',
    minAvailableUnits: 5,
  },
  {
    name: 'Multivitamin Capsules',
    brand: 'Mediclinica',
    category: 'Pharmaceuticals',
    description:
      'Demo pharmaceutical listing: 90 daily multivitamin and mineral softgel bottle mockup with unit-bound SHA-256 verification label (non-clinical demo).',
    modelNumber: 'MC-MVT-090',
    manufacturingDetails: 'Demonstration Nutraceutical SKU · Amber bottle cryptographic unit demo',
    price: 580,
    imageUrl: '/assets/products/pharma-multivitamin.svg',
    serialPrefix: 'MC-MVT-26',
    batchNumber: 'BATCH-PHM-918',
    manufacturingDate: '2026-10-25',
    minAvailableUnits: 5,
  },
  {
    name: 'Oral Rehydration Sachets',
    brand: 'Mediclinica',
    category: 'Pharmaceuticals',
    description:
      'Demo pharmaceutical listing: 20-pack electrolyte hydration sachet carton demonstrating supply-chain batch and unit traceability (non-clinical demo).',
    modelNumber: 'MC-ORS-020',
    manufacturingDetails: 'Demonstration Hydration SKU · Box-level unique QR verification demo',
    price: 290,
    imageUrl: '/assets/products/pharma-ors-sachets.svg',
    serialPrefix: 'MC-ORS-26',
    batchNumber: 'BATCH-PHM-925',
    manufacturingDate: '2026-11-01',
    minAvailableUnits: 5,
  },
  {
    name: 'Digital Thermometer',
    brand: 'Mediclinica',
    category: 'Pharmaceuticals',
    description:
      'Demo health-device listing: flexible-tip digital fever thermometer carton mockup tracked via TrustMart unit-level identity (non-clinical demo).',
    modelNumber: 'MC-THM-101',
    manufacturingDetails: 'Demonstration Diagnostic Device SKU · Serialized sleeve & unit QR demo',
    price: 399,
    imageUrl: '/assets/products/pharma-thermometer.svg',
    serialPrefix: 'MC-THM-26',
    batchNumber: 'BATCH-PHM-931',
    manufacturingDate: '2026-11-08',
    minAvailableUnits: 5,
  },
  {
    name: 'Antiseptic Solution',
    brand: 'Mediclinica',
    category: 'Pharmaceuticals',
    description:
      'Demo pharmaceutical listing: 250ml topical antiseptic bottle mockup used to demonstrate counterfeit-resistant QR seal verification (non-clinical demo).',
    modelNumber: 'MC-ANT-250',
    manufacturingDetails: 'Demonstration First-Aid SKU · Cryptographic neck-band seal demo only',
    price: 245,
    imageUrl: '/assets/products/pharma-antiseptic.svg',
    serialPrefix: 'MC-ANT-26',
    batchNumber: 'BATCH-PHM-939',
    manufacturingDate: '2026-11-16',
    minAvailableUnits: 5,
  },

  // ================= APPAREL (6) =================
  {
    name: 'Technical Merino Commuter Jacket',
    brand: 'Kinetic Garments',
    category: 'Apparel',
    description:
      'Breathable 260gsm Australian merino wool commuter overshirt tailored with woven serial tag and cryptographic provenance label.',
    modelNumber: 'KG-MRN-M02',
    manufacturingDetails: 'Ethically Loomed Merino · Individual garment serial binding',
    price: 5499,
    imageUrl: '/src/assets/images/product_apparel_jacket_1796226665449.jpg',
    serialPrefix: 'KG-JKT-26',
    batchNumber: 'BATCH-APR-205',
    manufacturingDate: '2026-10-28',
    minAvailableUnits: 5,
  },
  {
    name: 'Premium Cotton T-Shirt',
    brand: 'Kinetic Garments',
    category: 'Apparel',
    description:
      'Combed 220gsm organic Supima cotton crew-neck t-shirt with woven neck serial tag and unit-level cryptographic swing-tag QR.',
    modelNumber: 'KG-TEE-180',
    manufacturingDetails: 'Tiruppur Knitwear Studio · Bio-washed cotton & unit hangtag seal',
    price: 1299,
    imageUrl: '/assets/products/apparel-tshirt.svg',
    serialPrefix: 'KG-TEE-26',
    batchNumber: 'BATCH-APR-301',
    manufacturingDate: '2026-11-03',
    minAvailableUnits: 5,
  },
  {
    name: 'Classic Denim Jeans',
    brand: 'Kinetic Garments',
    category: 'Apparel',
    description:
      '12.5oz selvedge-inspired tapered straight denim jeans finished with copper rivets and an individually bound authentication QR tag.',
    modelNumber: 'KG-DNM-320',
    manufacturingDetails: 'Denim Craft Mill · Enzyme-rinsed twill with waist-tag serial binding',
    price: 2899,
    imageUrl: '/assets/products/apparel-jeans.svg',
    serialPrefix: 'KG-DNM-26',
    batchNumber: 'BATCH-APR-308',
    manufacturingDate: '2026-11-07',
    minAvailableUnits: 5,
  },
  {
    name: 'Sports Performance Hoodie',
    brand: 'Kinetic Garments',
    category: 'Apparel',
    description:
      'Moisture-wicking 340gsm French terry athletic pullover hoodie designed for warm-ups and verified against counterfeit apparel drops.',
    modelNumber: 'KG-HOD-410',
    manufacturingDetails: 'Kinetic Athleisure Line · Ultrasonic seam finish & unit QR label',
    price: 3199,
    imageUrl: '/assets/products/apparel-hoodie.svg',
    serialPrefix: 'KG-HOD-26',
    batchNumber: 'BATCH-APR-315',
    manufacturingDate: '2026-11-11',
    minAvailableUnits: 5,
  },
  {
    name: 'Everyday Running Shoes',
    brand: 'Kinetic Garments',
    category: 'Apparel',
    description:
      'Breathable engineered-mesh road running trainers with dual-density EVA midsole and cryptographic tongue-box unit authentication.',
    modelNumber: 'KG-RUN-500',
    manufacturingDetails: 'Kinetic Footwear Assembly · Pair-matched box & tongue QR identity',
    price: 4599,
    imageUrl: '/assets/products/apparel-shoes.svg',
    serialPrefix: 'KG-RUN-26',
    batchNumber: 'BATCH-APR-322',
    manufacturingDate: '2026-11-17',
    minAvailableUnits: 5,
  },
  {
    name: 'Casual Cotton Shirt',
    brand: 'Kinetic Garments',
    category: 'Apparel',
    description:
      'Pre-shrunk Oxford weave button-down casual shirt with mother-of-pearl finish buttons and serialized TrustMart garment tag.',
    modelNumber: 'KG-SHT-240',
    manufacturingDetails: 'Kinetic Tailoring Workshop · Individually pressed & tag-serialized',
    price: 1999,
    imageUrl: '/assets/products/apparel-shirt.svg',
    serialPrefix: 'KG-SHT-26',
    batchNumber: 'BATCH-APR-330',
    manufacturingDate: '2026-11-21',
    minAvailableUnits: 5,
  },
];

export async function seedDatabase() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    console.log(
      'Skipping development demo seed in production environment (set ALLOW_DEMO_SEED=true to seed intentionally).'
    );
    return;
  }

  const passwordHash = await bcrypt.hash('TrustMart@123', 10);

  await db.transaction(async (tx) => {
    // 1. Ensure Demo Company User & Profile
    let [companyUser] = await tx
      .select()
      .from(users)
      .where(eq(users.email, 'company@trustmart.demo'))
      .limit(1);

    if (!companyUser) {
      [companyUser] = await tx
        .insert(users)
        .values({
          name: 'Aegis Precision Care Ops',
          email: 'company@trustmart.demo',
          passwordHash,
          role: 'COMPANY',
        })
        .returning();
    }

    let [company] = await tx
      .select()
      .from(companyProfiles)
      .where(eq(companyProfiles.userId, companyUser.id))
      .limit(1);

    if (!company) {
      [company] = await tx
        .insert(companyProfiles)
        .values({
          userId: companyUser.id,
          companyName: 'Aegis Precision Manufacturing',
          companyDescription:
            'Self-registered demo manufacturer demonstrating unit-level cryptographic product identity across Cosmetics, Electronics, Pharmaceuticals, and Apparel.',
        })
        .returning();
    }

    // 2. Ensure Demo Customer User
    let [customerUser] = await tx
      .select()
      .from(users)
      .where(eq(users.email, 'customer@trustmart.demo'))
      .limit(1);

    if (!customerUser) {
      [customerUser] = await tx
        .insert(users)
        .values({
          name: 'Aarav Mehta',
          email: 'customer@trustmart.demo',
          passwordHash,
          role: 'CUSTOMER',
        })
        .returning();
    }

    // Check if customer already has orders (existing environment)
    const existingOrders = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.customerId, customerUser.id))
      .limit(1);
    const shouldCreateSampleOrders = existingOrders.length === 0;

    // Track first 4 products for fresh-DB sample order creation
    const featuredForOrders: Array<{
      modelNumber: string;
      listingId: string;
      price: number;
      units: Array<{ id: string; verificationHash: string }>;
    }> = [];

    let listingsCreated = 0;
    let unitsCreated = 0;

    for (const item of CATALOG_SEED) {
      let [listing] = await tx
        .select()
        .from(productListings)
        .where(
          and(
            eq(productListings.companyId, company.id),
            eq(productListings.modelNumber, item.modelNumber)
          )
        )
        .limit(1);

      if (!listing) {
        [listing] = await tx
          .insert(productListings)
          .values({
            companyId: company.id,
            name: item.name,
            brand: item.brand,
            category: item.category,
            description: item.description,
            modelNumber: item.modelNumber,
            manufacturingDetails: item.manufacturingDetails,
            price: item.price,
            imageUrl: item.imageUrl,
          })
          .returning();
        listingsCreated++;
      }

      const existingUnits = await tx
        .select({
          id: productUnits.id,
          serialNumber: productUnits.serialNumber,
          verificationHash: productUnits.verificationHash,
          status: productUnits.status,
        })
        .from(productUnits)
        .where(eq(productUnits.productListingId, listing.id));

      const existingSerials = new Set(existingUnits.map((u) => u.serialNumber));
      let availableCount = existingUnits.filter((u) => u.status === 'AVAILABLE').length;

      // Reserve 1 extra unit on the 4 featured listings when creating fresh sample orders
      const isFeaturedOrderProduct =
        shouldCreateSampleOrders &&
        ['BL-SERUM-030', 'AA-ANC-400', 'MC-EMD-200', 'KG-MRN-M02'].includes(item.modelNumber);
      const targetAvailable = item.minAvailableUnits + (isFeaturedOrderProduct ? 1 : 0);

      const newlyAddedUnits: Array<{ id: string; verificationHash: string }> = [];
      let seqIndex = 1;
      while (availableCount < targetAvailable) {
        const candidateSerial = `${item.serialPrefix}-${String(seqIndex).padStart(3, '0')}`;
        seqIndex++;
        if (existingSerials.has(candidateSerial)) {
          continue;
        }
        existingSerials.add(candidateSerial);

        const token = generateProductToken();
        const verificationHash = hashProductToken(token);
        const encrypted = encryptProductToken(token);

        const [unit] = await tx
          .insert(productUnits)
          .values({
            unitCode: generateUnitCode(),
            productListingId: listing.id,
            serialNumber: candidateSerial,
            batchNumber: item.batchNumber,
            manufacturingDate: item.manufacturingDate,
            verificationHash,
            encryptedToken: encrypted.encryptedToken,
            encryptionIV: encrypted.encryptionIV,
            encryptionAuthTag: encrypted.encryptionAuthTag,
            status: 'AVAILABLE',
          })
          .returning();

        unitsCreated++;
        availableCount++;
        newlyAddedUnits.push({ id: unit.id, verificationHash: unit.verificationHash });
      }

      if (isFeaturedOrderProduct) {
        featuredForOrders.push({
          modelNumber: item.modelNumber,
          listingId: listing.id,
          price: listing.price,
          units: [
            ...existingUnits.filter((u) => u.status === 'AVAILABLE'),
            ...newlyAddedUnits,
          ],
        });
      }
    }

    // 3. Create sample lifecycle orders ONLY on an empty fresh database
    if (shouldCreateSampleOrders && featuredForOrders.length === 4) {
      const findFeatured = (model: string) =>
        featuredForOrders.find((p) => p.modelNumber === model)!;

      // Order 1: VERIFIED (Cosmetics unit 0)
      const cosm = findFeatured('BL-SERUM-030');
      const cosmUnit0 = cosm.units[0];
      const verifiedAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const shippedAt1 = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
      const deliveredAt1 = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

      await tx
        .update(productUnits)
        .set({ status: 'VERIFIED', verifiedAt })
        .where(eq(productUnits.id, cosmUnit0.id));

      const [ord1] = await tx
        .insert(orders)
        .values({
          orderNumber: generateOrderNumber(),
          customerId: customerUser.id,
          status: 'VERIFIED',
          totalAmount: cosm.price,
          shippedAt: shippedAt1,
          deliveredAt: deliveredAt1,
        })
        .returning();

      const [ord1Item] = await tx
        .insert(orderItems)
        .values({
          orderId: ord1.id,
          productUnitId: cosmUnit0.id,
          expectedVerificationHash: cosmUnit0.verificationHash,
          unitPrice: cosm.price,
          verificationStatus: 'VERIFIED',
          verifiedAt,
        })
        .returning();

      await tx.insert(verificationLogs).values({
        orderItemId: ord1Item.id,
        customerId: customerUser.id,
        scannedProductUnitId: cosmUnit0.id,
        result: 'SUCCESS',
        reason:
          'Cryptographic identity matched, order ownership confirmed, and registration record validated.',
        verificationReference: generateVerificationReference(),
        createdAt: verifiedAt,
      });

      // Order 2: DELIVERED awaiting scan (Electronics unit 0)
      const elec = findFeatured('AA-ANC-400');
      const elecUnit0 = elec.units[0];
      await tx
        .update(productUnits)
        .set({ status: 'ASSIGNED' })
        .where(eq(productUnits.id, elecUnit0.id));

      const [ord2] = await tx
        .insert(orders)
        .values({
          orderNumber: generateOrderNumber(),
          customerId: customerUser.id,
          status: 'DELIVERED',
          totalAmount: elec.price,
          shippedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
          deliveredAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        })
        .returning();

      await tx.insert(orderItems).values({
        orderId: ord2.id,
        productUnitId: elecUnit0.id,
        expectedVerificationHash: elecUnit0.verificationHash,
        unitPrice: elec.price,
        verificationStatus: 'PENDING',
      });

      // Order 3: SHIPPED awaiting customer delivery confirmation (Pharma unit 0)
      const pharma = findFeatured('MC-EMD-200');
      const pharmaUnit0 = pharma.units[0];
      await tx
        .update(productUnits)
        .set({ status: 'ASSIGNED' })
        .where(eq(productUnits.id, pharmaUnit0.id));

      const [ord3] = await tx
        .insert(orders)
        .values({
          orderNumber: generateOrderNumber(),
          customerId: customerUser.id,
          status: 'SHIPPED',
          totalAmount: pharma.price,
          shippedAt: new Date(Date.now() - 12 * 60 * 60 * 1000),
        })
        .returning();

      await tx.insert(orderItems).values({
        orderId: ord3.id,
        productUnitId: pharmaUnit0.id,
        expectedVerificationHash: pharmaUnit0.verificationHash,
        unitPrice: pharma.price,
        verificationStatus: 'PENDING',
      });

      // Order 4: PLACED awaiting company dispatch (Apparel unit 0)
      const apparel = findFeatured('KG-MRN-M02');
      const appUnit0 = apparel.units[0];
      await tx
        .update(productUnits)
        .set({ status: 'ASSIGNED' })
        .where(eq(productUnits.id, appUnit0.id));

      const [ord4] = await tx
        .insert(orders)
        .values({
          orderNumber: generateOrderNumber(),
          customerId: customerUser.id,
          status: 'PLACED',
          totalAmount: apparel.price,
        })
        .returning();

      await tx.insert(orderItems).values({
        orderId: ord4.id,
        productUnitId: appUnit0.id,
        expectedVerificationHash: appUnit0.verificationHash,
        unitPrice: apparel.price,
        verificationStatus: 'PENDING',
      });
    }

    console.log(
      `TrustMart seed complete: ${listingsCreated} new listings added, ${unitsCreated} new physical units registered (existing data preserved).`
    );
  });
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('seed.ts');

if (isDirectExecution) {
  console.error(
    'TrustMart V4: Legacy demo account seeding is disabled. ALLOW_DEMO_SEED cannot enable demo login accounts. Use verified Google Sign-In and the one-time CLI bootstrap script (npm run auth:bootstrap-admin) instead.'
  );
  process.exit(1);
}
