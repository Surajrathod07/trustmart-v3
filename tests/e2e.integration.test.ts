import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { eq } from 'drizzle-orm';
import { createApiApp } from '../src/server/app.ts';
import { db } from '../src/db/index.ts';
import { users, verificationLogs } from '../src/db/schema.ts';

function decodePngQr(buffer: Buffer): string {
  const png = PNG.sync.read(buffer);
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(code && code.data, 'Expected PNG buffer to contain a readable QR code');
  return code.data;
}

class CookieAgent {
  baseUrl: string;
  cookie = '';

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('X-Requested-With', 'TrustMart-Client');
    if (this.cookie) {
      headers.set('Cookie', this.cookie);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      if (pair.startsWith('tm_session=')) {
        this.cookie = pair.endsWith('=') ? '' : pair;
      }
    }
    return res;
  }
}

test('TrustMart Full End-to-End Integration Suite (Tests 1-13)', async (t) => {
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const companyEmail1 = `e2e-company1-${suffix}@trustmart.test`;
  const companyEmail2 = `e2e-company2-${suffix}@trustmart.test`;
  const customerEmail1 = `e2e-cust1-${suffix}@trustmart.test`;
  const customerEmail2 = `e2e-cust2-${suffix}@trustmart.test`;

  const companyAgent = new CookieAgent(baseUrl);
  const company2Agent = new CookieAgent(baseUrl);
  const customerAgent = new CookieAgent(baseUrl);
  const customer2Agent = new CookieAgent(baseUrl);

  let productId = '';
  let unit1Id = '';
  let unit2Id = '';
  let qrPayload1 = '';
  let qrPayload2 = '';
  let order1Id = '';
  let orderItem1Id = '';

  t.after(async () => {
    server.close();
    // Delete customers first (cascades orders/order_items) before company users (cascades product_units)
    for (const email of [customerEmail1, customerEmail2, companyEmail1, companyEmail2]) {
      await db.delete(users).where(eq(users.email, email));
    }
  });

  await t.test('Test 1 — Company Registration & Login', async () => {
    const regRes = await companyAgent.request('/api/auth/company/register', {
      method: 'POST',
      body: JSON.stringify({
        companyName: `E2E Optics ${suffix}`,
        companyDescription: 'Test manufacturer',
        email: companyEmail1,
        password: 'Password@1234',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as { user: { role: string } };
    assert.equal(regJson.user.role, 'COMPANY');

    // Also verify second company for isolation test later
    const reg2 = await company2Agent.request('/api/auth/company/register', {
      method: 'POST',
      body: JSON.stringify({
        companyName: `Other Mfg ${suffix}`,
        email: companyEmail2,
        password: 'Password@1234',
      }),
    });
    assert.equal(reg2.status, 201);

    // Ensure company cannot access customer-only endpoints
    const forbiddenCust = await companyAgent.request('/api/customer/orders');
    assert.equal(forbiddenCust.status, 403);
  });

  await t.test('Test 2 — Product Registration with 2 Separate Physical Units', async () => {
    const prodRes = await companyAgent.request('/api/company/products', {
      method: 'POST',
      body: JSON.stringify({
        name: `E2E Thermal Sensor ${suffix}`,
        brand: 'Optix',
        category: 'Electronics',
        description: 'Precision calibration thermal sensor with sealed unit tag.',
        price: 4500,
        modelNumber: 'OP-900',
      }),
    });
    assert.equal(prodRes.status, 201);
    const prodJson = (await prodRes.json()) as { product: { id: string } };
    productId = prodJson.product.id;

    const unitsRes = await companyAgent.request(`/api/company/products/${productId}/units`, {
      method: 'POST',
      body: JSON.stringify({
        serialNumber: `E2E-SN-${suffix}`,
        batchNumber: 'BATCH-E2E-01',
        manufacturingDate: '2026-12-01',
        quantity: 2,
      }),
    });
    assert.equal(unitsRes.status, 201);
    const unitsJson = (await unitsRes.json()) as {
      units: Array<{ id: string; serialNumber: string; maskedHash: string }>;
    };
    assert.equal(unitsJson.units.length, 2);
    assert.notEqual(unitsJson.units[0].serialNumber, unitsJson.units[1].serialNumber);
    assert.notEqual(unitsJson.units[0].maskedHash, unitsJson.units[1].maskedHash);
    unit1Id = unitsJson.units[0].id;
    unit2Id = unitsJson.units[1].id;
  });

  await t.test('Test 3 — QR PNG Download (512x512, Magic Bytes, Headers) & Payload Decoding', async () => {
    const png1Res = await companyAgent.request(`/api/company/units/${unit1Id}/qr?format=png`);
    const png2Res = await companyAgent.request(`/api/company/units/${unit2Id}/qr?format=png`);
    assert.equal(png1Res.status, 200);
    assert.equal(png2Res.status, 200);
    assert.equal(png1Res.headers.get('content-type'), 'image/png');
    assert.match(png1Res.headers.get('cache-control') || '', /no-store/i);
    assert.match(png1Res.headers.get('content-disposition') || '', /attachment; filename="TrustMart-QR-.*\.png"/);

    const buf1 = Buffer.from(await png1Res.arrayBuffer());
    const buf2 = Buffer.from(await png2Res.arrayBuffer());

    // Validate exact 8-byte PNG signature
    assert.deepEqual(
      Array.from(buf1.subarray(0, 8)),
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    );
    const parsedPng1 = PNG.sync.read(buf1);
    assert.equal(parsedPng1.width, 512);
    assert.equal(parsedPng1.height, 512);

    qrPayload1 = decodePngQr(buf1);
    qrPayload2 = decodePngQr(buf2);
    assert.ok(qrPayload1.startsWith('TM1:'));
    assert.ok(qrPayload2.startsWith('TM1:'));
    assert.notEqual(qrPayload1, qrPayload2);
  });

  await t.test('Test 4 — Customer Registration & Role Enforcement', async () => {
    const c1 = await customerAgent.request('/api/auth/customer/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Customer One',
        email: customerEmail1,
        password: 'Password@1234',
      }),
    });
    assert.equal(c1.status, 201);

    const c2 = await customer2Agent.request('/api/auth/customer/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Customer Two',
        email: customerEmail2,
        password: 'Password@1234',
      }),
    });
    assert.equal(c2.status, 201);

    const forbiddenCo = await customerAgent.request('/api/company/units');
    assert.equal(forbiddenCo.status, 403);
  });

  await t.test('Test 5 — Order Placement & Atomic Unit Allocation', async () => {
    const ordRes = await customerAgent.request('/api/customer/orders', {
      method: 'POST',
      body: JSON.stringify({ productListingId: productId, quantity: 1 }),
    });
    assert.equal(ordRes.status, 201);
    const ordJson = (await ordRes.json()) as {
      order: {
        id: string;
        status: string;
        items: Array<{ id: string; productUnitId: string; maskedExpectedHash: string }>;
      };
    };
    assert.equal(ordJson.order.status, 'PLACED');
    assert.equal(ordJson.order.items.length, 1);
    assert.equal(ordJson.order.items[0].productUnitId, unit1Id);
    assert.ok(ordJson.order.items[0].maskedExpectedHash.includes('••••••••'));
    order1Id = ordJson.order.id;
    orderItem1Id = ordJson.order.items[0].id;
  });

  await t.test('Test 6 — Shipping Labels Parity, Shipment Timestamp & Customer Delivery Confirmation', async () => {
    // Premature verify before delivery must fail safely
    const prematureRes = await customerAgent.request('/api/customer/verify', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: orderItem1Id, qrPayload: qrPayload1 }),
    });
    assert.equal(prematureRes.status, 400);

    // Fetch shipping labels BEFORE shipment
    const labelsPreRes = await companyAgent.request(`/api/company/orders/${order1Id}/shipping-labels`);
    assert.equal(labelsPreRes.status, 200);
    const labelsPre = (await labelsPreRes.json()) as {
      order: { id: string; customerEmail: string };
      labels: Array<{ productUnitId: string; qrDataUrl: string; maskedHash: string }>;
    };
    assert.equal(labelsPre.labels.length, 1);
    assert.equal(labelsPre.labels[0].productUnitId, unit1Id);
    assert.ok(labelsPre.labels[0].qrDataUrl.startsWith('data:image/png;base64,'));
    const preShipQrPayload = decodePngQr(
      Buffer.from(labelsPre.labels[0].qrDataUrl.replace('data:image/png;base64,', ''), 'base64')
    );
    assert.equal(preShipQrPayload, qrPayload1);

    const procRes = await companyAgent.request(`/api/company/orders/${order1Id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'PROCESSING' }),
    });
    assert.equal(procRes.status, 200);

    const shipRes = await companyAgent.request(`/api/company/orders/${order1Id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'SHIPPED' }),
    });
    assert.equal(shipRes.status, 200);
    const shipJson = (await shipRes.json()) as { order: { status: string; shippedAt: string | null } };
    assert.equal(shipJson.order.status, 'SHIPPED');
    assert.ok(shipJson.order.shippedAt, 'Expected shippedAt timestamp to be persisted');

    // Fetch shipping labels AFTER shipment — identity must stay identical
    const labelsPostRes = await companyAgent.request(`/api/company/orders/${order1Id}/shipping-labels`);
    assert.equal(labelsPostRes.status, 200);
    const labelsPost = (await labelsPostRes.json()) as {
      labels: Array<{ productUnitId: string; qrDataUrl: string }>;
    };
    const postShipQrPayload = decodePngQr(
      Buffer.from(labelsPost.labels[0].qrDataUrl.replace('data:image/png;base64,', ''), 'base64')
    );
    assert.equal(postShipQrPayload, qrPayload1);

    // Invalid backward transition rejected
    const invalidTrans = await companyAgent.request(`/api/company/orders/${order1Id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'PROCESSING' }),
    });
    assert.equal(invalidTrans.status, 400);

    const delivRes = await customerAgent.request(
      `/api/customer/orders/${order1Id}/confirm-delivery`,
      { method: 'POST' }
    );
    assert.equal(delivRes.status, 200);
    const delivJson = (await delivRes.json()) as { order: { status: string; deliveredAt: string | null } };
    assert.equal(delivJson.order.status, 'DELIVERED');
    assert.ok(delivJson.order.deliveredAt, 'Expected deliveredAt timestamp to be persisted');
  });

  await t.test('Test 8 & Test 9 — Incorrect Product & Invalid QR Rejected Safely', async () => {
    // Test 8: Scan unit 2's QR for order assigned to unit 1
    const wrongRes = await customerAgent.request('/api/customer/verify', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: orderItem1Id, qrPayload: qrPayload2 }),
    });
    assert.equal(wrongRes.status, 200);
    const wrongJson = (await wrongRes.json()) as { verified: boolean; result: string; reasonCode: string };
    assert.equal(wrongJson.verified, false);
    assert.equal(wrongJson.result, 'FAILED');
    assert.equal(wrongJson.reasonCode, 'PRODUCT_MISMATCH');

    // Test 9: Invalid random token
    const invalidRes = await customerAgent.request('/api/customer/verify', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: orderItem1Id, qrPayload: 'NOT-A-VALID-QR' }),
    });
    assert.equal(invalidRes.status, 200);
    const invalidJson = (await invalidRes.json()) as { verified: boolean; result: string; reasonCode: string };
    assert.equal(invalidJson.verified, false);
    assert.equal(invalidJson.result, 'FAILED');
    assert.equal(invalidJson.reasonCode, 'INVALID_QR');
  });

  await t.test('Test 7 & Test 10 & Test 13b — Successful Verification, Duplicate Scan & Concurrent Verify', async () => {
    const [resA, resB] = await Promise.all([
      customerAgent.request('/api/customer/verify', {
        method: 'POST',
        body: JSON.stringify({ orderItemId: orderItem1Id, qrPayload: qrPayload1 }),
      }),
      customerAgent.request('/api/customer/verify', {
        method: 'POST',
        body: JSON.stringify({ orderItemId: orderItem1Id, qrPayload: qrPayload1 }),
      }),
    ]);

    const jsonA = (await resA.json()) as { verified: boolean; result: string; verificationReference: string };
    const jsonB = (await resB.json()) as { verified: boolean; result: string; verificationReference: string };
    assert.equal(jsonA.verified, true);
    assert.equal(jsonB.verified, true);
    const results = [jsonA.result, jsonB.result].sort();
    assert.deepEqual(results, ['ALREADY_VERIFIED', 'SUCCESS']);
    assert.equal(jsonA.verificationReference, jsonB.verificationReference);

    const successLogs = await db
      .select()
      .from(verificationLogs)
      .where(eq(verificationLogs.orderItemId, orderItem1Id));
    const successCount = successLogs.filter((l) => l.result === 'SUCCESS').length;
    assert.equal(successCount, 1);

    const dupRes = await customerAgent.request('/api/customer/verify', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: orderItem1Id, qrPayload: qrPayload1 }),
    });
    const dupJson = (await dupRes.json()) as { result: string };
    assert.equal(dupJson.result, 'ALREADY_VERIFIED');
  });

  await t.test('Test 11 — Unauthorized Cross-Customer & Cross-Company Access Blocked', async () => {
    const crossVerify = await customer2Agent.request('/api/customer/verify', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: orderItem1Id, qrPayload: qrPayload1 }),
    });
    assert.equal(crossVerify.status, 403);

    const crossQr = await company2Agent.request(`/api/company/units/${unit1Id}/qr`);
    assert.equal(crossQr.status, 403);

    const crossLabels = await company2Agent.request(`/api/company/orders/${order1Id}/shipping-labels`);
    assert.equal(crossLabels.status, 403);
  });

  await t.test('Test 12 — Multi-Quantity Order (Qty=3): 3 Distinct Identities & Partial Verification', async () => {
    // Register 3 more units on productId (plus 1 earlier = 4 available)
    const addUnitsRes = await companyAgent.request(`/api/company/products/${productId}/units`, {
      method: 'POST',
      body: JSON.stringify({
        serialNumber: `E2E-MQ-${suffix}`,
        batchNumber: 'BATCH-MQ-03',
        manufacturingDate: '2026-12-01',
        quantity: 3,
      }),
    });
    assert.equal(addUnitsRes.status, 201);

    // Place multi-quantity order (quantity = 3)
    const mqOrderRes = await customerAgent.request('/api/customer/orders', {
      method: 'POST',
      body: JSON.stringify({ productListingId: productId, quantity: 3 }),
    });
    assert.equal(mqOrderRes.status, 201);
    const mqOrder = (await mqOrderRes.json()) as {
      order: {
        id: string;
        items: Array<{ id: string; productUnitId: string; serialNumber: string }>;
      };
    };
    assert.equal(mqOrder.order.items.length, 3);
    const unitIds = new Set(mqOrder.order.items.map((i) => i.productUnitId));
    const serials = new Set(mqOrder.order.items.map((i) => i.serialNumber));
    assert.equal(unitIds.size, 3);
    assert.equal(serials.size, 3);

    // Ship and confirm delivery
    const shipRes = await companyAgent.request(`/api/company/orders/${mqOrder.order.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'SHIPPED' }),
    });
    assert.equal(shipRes.status, 200);

    const delivRes = await customerAgent.request(
      `/api/customer/orders/${mqOrder.order.id}/confirm-delivery`,
      { method: 'POST' }
    );
    assert.equal(delivRes.status, 200);

    // Decode all 3 PNG labels independently
    const payloads: string[] = [];
    for (const item of mqOrder.order.items) {
      const res = await companyAgent.request(`/api/company/units/${item.productUnitId}/qr?format=png`);
      assert.equal(res.status, 200);
      payloads.push(decodePngQr(Buffer.from(await res.arrayBuffer())));
    }
    assert.equal(new Set(payloads).size, 3);

    // Verify item 0 & item 1 -> order should remain DELIVERED (partially verified)
    for (let idx = 0; idx < 2; idx++) {
      const vRes = await customerAgent.request('/api/customer/verify', {
        method: 'POST',
        body: JSON.stringify({
          orderItemId: mqOrder.order.items[idx].id,
          qrPayload: payloads[idx],
        }),
      });
      const vJson = (await vRes.json()) as { verified: boolean; orderStatus: string };
      assert.equal(vJson.verified, true);
      assert.equal(vJson.orderStatus, 'DELIVERED');
    }

    // Verify item 2 (last unit) -> order should transition to VERIFIED
    const finalRes = await customerAgent.request('/api/customer/verify', {
      method: 'POST',
      body: JSON.stringify({
        orderItemId: mqOrder.order.items[2].id,
        qrPayload: payloads[2],
      }),
    });
    const finalJson = (await finalRes.json()) as { verified: boolean; orderStatus: string };
    assert.equal(finalJson.verified, true);
    assert.equal(finalJson.orderStatus, 'VERIFIED');
  });

  await t.test('Test 13a — Concurrent Order Allocation Prevents Double-Booking Last Unit', async () => {
    // Only unit2Id remains AVAILABLE on productId. Fire two simultaneous orders for qty=1!
    const [ordA, ordB] = await Promise.all([
      customerAgent.request('/api/customer/orders', {
        method: 'POST',
        body: JSON.stringify({ productListingId: productId, quantity: 1 }),
      }),
      customer2Agent.request('/api/customer/orders', {
        method: 'POST',
        body: JSON.stringify({ productListingId: productId, quantity: 1 }),
      }),
    ]);

    const statuses = [ordA.status, ordB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
  });

  await t.test('Test 14 — Expanded Public Product Catalogue (>= 20 Listings, >= 5 Per Category)', async () => {
    const catRes = await fetch(`${baseUrl}/api/products`);
    assert.equal(catRes.status, 200);
    const catJson = (await catRes.json()) as {
      products: Array<{ id: string; category: string; availableStock: number }>;
    };
    const countsByCategory = new Map<string, number>();
    for (const p of catJson.products) {
      countsByCategory.set(p.category, (countsByCategory.get(p.category) || 0) + 1);
    }
    for (const reqCat of ['Cosmetics', 'Electronics', 'Pharmaceuticals', 'Apparel']) {
      assert.ok(
        (countsByCategory.get(reqCat) || 0) >= 5,
        `Expected >= 5 listings in ${reqCat}, got ${countsByCategory.get(reqCat) || 0}`
      );
    }
    assert.ok(catJson.products.length >= 20, 'Expected >= 20 total listings');
  });

  await t.test('Test 15 — Optical PUF V3: 10-Image Enrollment Validation & Seal Persistence', async () => {
    const { generateSyntheticPufTextureDataUrl } = await import(
      '../src/server/puf/pufTestHelpers.ts'
    );
    const { PUF_POSE_DEFINITIONS } = await import('../src/server/puf/pufPoseCatalog.ts');
    const PUF_POSE_ORDER = PUF_POSE_DEFINITIONS.map((p) => p.poseId);

    // Register 2 dedicated PUF units on productId
    const pufUnitsRes = await companyAgent.request(`/api/company/products/${productId}/units`, {
      method: 'POST',
      body: JSON.stringify({
        serialNumber: `E2E-PUF-${suffix}`,
        batchNumber: 'BATCH-PUF-01',
        manufacturingDate: '2026-12-10',
        quantity: 2,
      }),
    });
    assert.equal(pufUnitsRes.status, 201);
    const pufUnitsJson = (await pufUnitsRes.json()) as {
      units: Array<{ id: string; serialNumber: string }>;
    };
    const pufUnit1Id = pufUnitsJson.units[0].id;
    const pufUnit2Id = pufUnitsJson.units[1].id;

    // 1) Reject incomplete enrollment (< 10 captures)
    const incompleteRes = await companyAgent.request(
      `/api/company/puf/units/${pufUnit1Id}/enroll`,
      {
        method: 'POST',
        body: JSON.stringify({
          sealCode: `PUF-${suffix}-BAD`,
          captures: [
            {
              poseId: 'POSE_A_NORMAL',
              sampleIndex: 1,
              imageDataUrl: generateSyntheticPufTextureDataUrl({ seed: 7070 }),
            },
          ],
        }),
      }
    );
    assert.equal(incompleteRes.status, 400);

    // 2) Reject enrollment containing a blurry image
    const blurryCaptures = PUF_POSE_ORDER.flatMap((poseId, poseIdx) => [
      {
        poseId,
        sampleIndex: 1 as const,
        imageDataUrl: generateSyntheticPufTextureDataUrl({
          seed: 7070 + poseIdx,
          blurRadius: poseIdx === 2 ? 4 : 0,
        }),
      },
      {
        poseId,
        sampleIndex: 2 as const,
        imageDataUrl: generateSyntheticPufTextureDataUrl({
          seed: 7070 + poseIdx,
          brightnessOffset: 5,
        }),
      },
    ]);
    const blurryRes = await companyAgent.request(`/api/company/puf/units/${pufUnit1Id}/enroll`, {
      method: 'POST',
      body: JSON.stringify({
        sealCode: `PUF-${suffix}-BLUR`,
        captures: blurryCaptures,
      }),
    });
    assert.equal(blurryRes.status, 422);
    const blurryErr = (await blurryRes.json()) as { error: string };
    assert.match(blurryErr.error, /quality/i);

    // 3) Valid 10-image (5 poses x 2 samples) enrollment
    const validCaptures = PUF_POSE_ORDER.flatMap((poseId, poseIdx) => [
      {
        poseId,
        sampleIndex: 1 as const,
        imageDataUrl: generateSyntheticPufTextureDataUrl({
          seed: 9100 + poseIdx * 11,
        }),
      },
      {
        poseId,
        sampleIndex: 2 as const,
        imageDataUrl: generateSyntheticPufTextureDataUrl({
          seed: 9100 + poseIdx * 11,
          brightnessOffset: 6,
          shiftX: 1,
        }),
      },
    ]);
    const enrollRes = await companyAgent.request(
      `/api/company/puf/units/${pufUnit1Id}/enroll`,
      {
        method: 'POST',
        body: JSON.stringify({
          sealCode: `PUF-${suffix}-01`,
          captures: validCaptures,
        }),
      }
    );
    assert.equal(enrollRes.status, 201);
    const enrollJson = (await enrollRes.json()) as {
      seal: {
        id: string;
        sealCode: string;
        referenceImageCount: number;
        templateCommitment: string;
        templates: Array<{ poseId: string; sampleIndex: number }>;
      };
    };
    assert.equal(enrollJson.seal.referenceImageCount, 10);
    assert.equal(enrollJson.seal.templates.length, 10);
    assert.equal(enrollJson.seal.templateCommitment.length, 64);

    // Also enroll & revoke pufUnit2Id to test revocation
    const enroll2Res = await companyAgent.request(
      `/api/company/puf/units/${pufUnit2Id}/enroll`,
      {
        method: 'POST',
        body: JSON.stringify({
          sealCode: `PUF-${suffix}-02`,
          captures: validCaptures,
        }),
      }
    );
    assert.equal(enroll2Res.status, 201);
    const enroll2Json = (await enroll2Res.json()) as { seal: { id: string } };
    const revokeRes = await companyAgent.request(
      `/api/company/puf/seals/${enroll2Json.seal.id}/revoke`,
      { method: 'PATCH' }
    );
    assert.equal(revokeRes.status, 200);

    // 4) Customer orders qty=1 -> allocates available unit (pufUnit1Id or pufUnit2Id; place qty=2 to ensure pufUnit1Id is included)
    const pufOrderRes = await customerAgent.request('/api/customer/orders', {
      method: 'POST',
      body: JSON.stringify({ productListingId: productId, quantity: 2 }),
    });
    assert.equal(pufOrderRes.status, 201);
    const pufOrderJson = (await pufOrderRes.json()) as {
      order: {
        id: string;
        items: Array<{
          id: string;
          productUnitId: string;
          hasPufSeal: boolean;
          pufSealId: string | null;
          pufTemplateCommitment: string | null;
          dualLayerStatus: string;
        }>;
      };
    };
    const pufItem = pufOrderJson.order.items.find((it) => it.productUnitId === pufUnit1Id);
    assert.ok(pufItem, 'Expected enrolled PUF unit to be allocated with order item');
    assert.equal(pufItem.hasPufSeal, true);
    assert.equal(pufItem.pufSealId, enrollJson.seal.id);
    assert.equal(pufItem.pufTemplateCommitment, enrollJson.seal.templateCommitment);

    // Ship and confirm delivery
    const shipPuf = await companyAgent.request(`/api/company/orders/${pufOrderJson.order.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'SHIPPED' }),
    });
    assert.equal(shipPuf.status, 200);

    const delivPuf = await customerAgent.request(
      `/api/customer/orders/${pufOrderJson.order.id}/confirm-delivery`,
      { method: 'POST' }
    );
    assert.equal(delivPuf.status, 200);

    // Decode QR for pufUnit1Id and run Layer 1 QR verification
    const qrRes = await companyAgent.request(`/api/company/units/${pufUnit1Id}/qr?format=png`);
    assert.equal(qrRes.status, 200);
    const pufQrPayload = decodePngQr(Buffer.from(await qrRes.arrayBuffer()));

    // Cannot start Layer 2 challenge before Layer 1 QR verification
    const preQrChallenge = await customerAgent.request('/api/customer/puf/challenge/start', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: pufItem.id }),
    });
    assert.equal(preQrChallenge.status, 400);

    const layer1Res = await customerAgent.request('/api/customer/verify', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: pufItem.id, qrPayload: pufQrPayload }),
    });
    assert.equal(layer1Res.status, 200);
    const layer1Json = (await layer1Res.json()) as {
      verified: boolean;
      pufRequired: boolean;
      reasonCode: string;
      orderStatus: string;
    };
    assert.equal(layer1Json.verified, true);
    assert.equal(layer1Json.pufRequired, true);
    assert.equal(layer1Json.reasonCode, 'DIGITAL_VERIFIED_PUF_REQUIRED');
    assert.equal(layer1Json.orderStatus, 'DELIVERED');

    // Start Challenge #1 -> reject duplicate/replay frame across 2 poses
    const ch1Res = await customerAgent.request('/api/customer/puf/challenge/start', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: pufItem.id }),
    });
    assert.equal(ch1Res.status, 201);
    const ch1 = (await ch1Res.json()) as {
      challenge: {
        sessionToken: string;
        challengeNonce: string;
        requestedPoses: Array<{ poseId: string }>;
      };
    };
    assert.equal(ch1.challenge.requestedPoses.length, 3);

    const dupPoseUrl = generateSyntheticPufTextureDataUrl({
      seed: 9100 + PUF_POSE_ORDER.indexOf(ch1.challenge.requestedPoses[0].poseId as never) * 11,
      brightnessOffset: -4,
    });
    const replayRes = await customerAgent.request('/api/customer/puf/challenge/submit', {
      method: 'POST',
      body: JSON.stringify({
        sessionToken: ch1.challenge.sessionToken,
        challengeNonce: ch1.challenge.challengeNonce,
        captures: ch1.challenge.requestedPoses.map((p) => ({
          poseId: p.poseId,
          imageDataUrl: dupPoseUrl,
        })),
      }),
    });
    assert.equal(replayRes.status, 200);
    const replayJson = (await replayRes.json()) as {
      report: { overallDualStatus: string };
    };
    assert.equal(replayJson.report.overallDualStatus, 'REPLAY_SUSPECTED');

    // Submitting consumed session nonce again must be rejected (409)
    const reusedRes = await customerAgent.request('/api/customer/puf/challenge/submit', {
      method: 'POST',
      body: JSON.stringify({
        sessionToken: ch1.challenge.sessionToken,
        challengeNonce: ch1.challenge.challengeNonce,
        captures: ch1.challenge.requestedPoses.map((p, i) => ({
          poseId: p.poseId,
          imageDataUrl: generateSyntheticPufTextureDataUrl({ seed: 500 + i }),
        })),
      }),
    });
    assert.equal(reusedRes.status, 409);

    // Start Challenge #2 -> submit counterfeit texture -> PHYSICAL_SEAL_MISMATCH
    const ch2Res = await customerAgent.request('/api/customer/puf/challenge/start', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: pufItem.id }),
    });
    assert.equal(ch2Res.status, 201);
    const ch2 = (await ch2Res.json()) as {
      challenge: {
        sessionToken: string;
        challengeNonce: string;
        requestedPoses: Array<{ poseId: string }>;
      };
    };
    const fakeSubmit = await customerAgent.request('/api/customer/puf/challenge/submit', {
      method: 'POST',
      body: JSON.stringify({
        sessionToken: ch2.challenge.sessionToken,
        challengeNonce: ch2.challenge.challengeNonce,
        captures: ch2.challenge.requestedPoses.map((p, i) => ({
          poseId: p.poseId,
          imageDataUrl: generateSyntheticPufTextureDataUrl({ seed: 777000 + i * 33 }),
        })),
      }),
    });
    assert.equal(fakeSubmit.status, 200);
    const fakeReport = (await fakeSubmit.json()) as {
      report: { overallDualStatus: string; overallScore: number };
    };
    assert.equal(fakeReport.report.overallDualStatus, 'PHYSICAL_SEAL_MISMATCH');

    // Start Challenge #3 -> submit genuine jittered/re-lit captures -> DUAL_LAYER_VERIFICATION_PASSED
    const ch3Res = await customerAgent.request('/api/customer/puf/challenge/start', {
      method: 'POST',
      body: JSON.stringify({ orderItemId: pufItem.id }),
    });
    assert.equal(ch3Res.status, 201);
    const ch3 = (await ch3Res.json()) as {
      challenge: {
        sessionToken: string;
        challengeNonce: string;
        requestedPoses: Array<{ poseId: string }>;
      };
    };
    const genuineSubmit = await customerAgent.request('/api/customer/puf/challenge/submit', {
      method: 'POST',
      body: JSON.stringify({
        sessionToken: ch3.challenge.sessionToken,
        challengeNonce: ch3.challenge.challengeNonce,
        captures: ch3.challenge.requestedPoses.map((p) => {
          const poseIdx = PUF_POSE_ORDER.indexOf(p.poseId as never);
          return {
            poseId: p.poseId,
            imageDataUrl: generateSyntheticPufTextureDataUrl({
              seed: 9100 + poseIdx * 11,
              shiftX: -1,
              shiftY: 1,
              brightnessOffset: -7,
              noiseLevel: 4,
            }),
          };
        }),
      }),
    });
    assert.equal(genuineSubmit.status, 200);
    const passPayload = (await genuineSubmit.json()) as {
      report: {
        id: string;
        overallDualStatus: string;
        physicalVerificationStatus: string;
        overallScore: number;
        perPoseScores: Array<{ overallPoseScore: number; poseAligned: boolean }>;
      };
    };
    assert.equal(passPayload.report.overallDualStatus, 'DUAL_LAYER_VERIFICATION_PASSED');
    assert.equal(passPayload.report.physicalVerificationStatus, 'VERIFIED');
    assert.ok(passPayload.report.overallScore >= 680);
    assert.equal(passPayload.report.perPoseScores.length, 3);
    assert.ok(passPayload.report.perPoseScores.every((b) => b.overallPoseScore >= 600));

    // Download dual-layer certificate .txt report
    const certRes = await customerAgent.request(
      `/api/customer/puf/results/${passPayload.report.id}/report`
    );
    assert.equal(certRes.status, 200);
    const certText = await certRes.text();
    assert.match(certText, /TRUSTMART DUAL-LAYER CRYPTOGRAPHIC \+ OPTICAL PUF REPORT/);
    assert.match(certText, /DUAL_LAYER_VERIFICATION_PASSED/);
  });
});
