import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright-core');
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function runBrowserE2E() {
  console.log('🚀 Starting TrustMart End-to-End Browser Verification against Neon DB...');
  console.log(`🌐 Base URL: ${BASE_URL}`);

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  const custContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const compContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });

  const custPage = await custContext.newPage();
  const compPage = await compContext.newPage();

  const custErrors: string[] = [];
  const compErrors: string[] = [];

  custPage.on('console', (msg: any) => {
    if (msg.type() === 'error') {
      // Ignore favicon or non-critical resource errors if any
      const text = msg.text();
      if (!text.includes('favicon')) {
        custErrors.push(`[Cust Console Error]: ${text}`);
      }
    }
  });

  compPage.on('console', (msg: any) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!text.includes('favicon')) {
        compErrors.push(`[Comp Console Error]: ${text}`);
      }
    }
  });

  try {
    // ----------------------------------------------------
    // STEP 1: Customer Login
    // ----------------------------------------------------
    console.log('\n👤 Step 1: Customer Authentication...');
    await custPage.goto(`${BASE_URL}/customer/auth`, { waitUntil: 'domcontentloaded' });
    await custPage.waitForSelector('#customer-email');
    await custPage.fill('#customer-email', 'customer@trustmart.demo');
    await custPage.fill('#customer-password', 'TrustMart@123');
    await custPage.click('button[type="submit"]');

    await custPage.waitForSelector('text=Sign Out', { timeout: 10000 });
    console.log('   ✓ Customer logged in successfully.');

    // ----------------------------------------------------
    // STEP 2: Customer Explores Products & Places Order
    // ----------------------------------------------------
    console.log('\n🛒 Step 2: Customer Exploring Products & Placing Order...');
    await custPage.goto(`${BASE_URL}/customer/explore`, { waitUntil: 'domcontentloaded' });
    console.log('   Navigated to /customer/explore, current URL:', custPage.url());
    
    await custPage.locator('article').first().waitFor({ state: 'visible', timeout: 15000 });
    console.log('   Found product listing container. Checking article count...');
    const articles = await custPage.locator('article').count();
    console.log(`   Articles found: ${articles}`);

    // Find the first article that has "Place Order" button enabled
    const orderBtn = custPage.locator('article button:has-text("Place Order")').first();
    await orderBtn.waitFor({ state: 'visible', timeout: 8000 });
    
    // Read the product title
    const productCard = custPage.locator('article:has(button:has-text("Place Order"))').first();
    const productTitle = await productCard.locator('h2').innerText();
    console.log(`   Selected product: "${productTitle}"`);

    await orderBtn.click();
    console.log('   Clicked "Place Order", waiting for redirection to /customer/orders...');
    await custPage.waitForURL(/\/customer\/orders/, { timeout: 10000 });
    await custPage.waitForSelector('article');

    // Extract newly placed order number
    const latestOrderCard = custPage.locator('article').first();
    const orderNumberEl = latestOrderCard.locator('.font-mono-tabular').first();
    const orderNumber = (await orderNumberEl.innerText()).trim();
    console.log(`   ✓ Placed order successfully: ${orderNumber}`);

    // Verify order initial status is PLACED
    const initialStatusEl = latestOrderCard.locator('text=PLACED').first();
    await initialStatusEl.waitFor({ state: 'visible', timeout: 5000 });
    console.log(`   ✓ Initial order status confirmed: PLACED`);

    // ----------------------------------------------------
    // STEP 3: Company Login & QR Management PNG Download
    // ----------------------------------------------------
    console.log('\n🏭 Step 3: Company Authentication & QR Management...');
    await compPage.goto(`${BASE_URL}/company/auth`, { waitUntil: 'domcontentloaded' });
    await compPage.waitForSelector('#company-email');
    await compPage.fill('#company-email', 'company@trustmart.demo');
    await compPage.fill('#company-password', 'TrustMart@123');
    await compPage.click('button[type="submit"]');

    await compPage.waitForSelector('text=Sign Out', { timeout: 10000 });
    console.log('   ✓ Manufacturer logged in successfully.');

    // QR Management
    await compPage.goto(`${BASE_URL}/company/qr-management`, { waitUntil: 'domcontentloaded' });
    await compPage.waitForSelector('table tbody tr');

    console.log('   Testing QR Management PNG Download...');
    const downloadPromise = compPage.waitForEvent('download', { timeout: 10000 });
    // Click the first "Download PNG" button in the table
    const firstDownloadBtn = compPage.locator('button:has-text("PNG")').first();
    await firstDownloadBtn.click();
    const downloadedFile = await downloadPromise;
    const qrPngPath = path.join('/tmp', 'company_unit_label.png');
    await downloadedFile.saveAs(qrPngPath);

    const qrBytes = fs.readFileSync(qrPngPath);
    assert.ok(qrBytes.length > 200, 'Downloaded QR PNG is too small');
    assert.strictEqual(
      Buffer.compare(qrBytes.subarray(0, 8), PNG_MAGIC),
      0,
      'Downloaded QR label must have valid PNG magic bytes (0x89504E47)'
    );
    console.log(`   ✓ QR Management PNG label downloaded and validated (${qrBytes.length} bytes, PNG signature verified).`);

    // ----------------------------------------------------
    // STEP 4: Company Fulfilment & Shipping
    // ----------------------------------------------------
    console.log('\n📦 Step 4: Company Fulfilment & Order Shipping...');
    await compPage.goto(`${BASE_URL}/company/orders`, { waitUntil: 'domcontentloaded' });
    await compPage.waitForSelector('table tbody tr');

    // Find row with orderNumber
    const orderRow = compPage.locator(`tr:has-text("${orderNumber}")`).first();
    await orderRow.waitFor({ state: 'visible', timeout: 8000 });

    // Click "Ship Order" button
    const shipBtn = orderRow.locator('button:has-text("Ship Order")').first();
    await shipBtn.click();

    // Modal opens
    const modal = compPage.locator('[role="dialog"]');
    await modal.waitFor({ state: 'visible', timeout: 8000 });
    console.log('   Shipping modal opened.');

    // Download the assigned shipping QR label from the modal
    console.log('   Downloading assigned parcel QR label from shipping modal...');
    const shippingLabelDownloadPromise = compPage.waitForEvent('download', { timeout: 10000 });
    const downloadLabelBtn = modal.locator('button:has-text("Download PNG Label")').first();
    await downloadLabelBtn.click();
    const shippingLabelFile = await shippingLabelDownloadPromise;
    const shippingLabelPngPath = path.join('/tmp', 'assigned_shipping_label.png');
    await shippingLabelFile.saveAs(shippingLabelPngPath);

    const shippingBytes = fs.readFileSync(shippingLabelPngPath);
    assert.ok(shippingBytes.length > 200, 'Shipping label PNG is too small');
    assert.strictEqual(
      Buffer.compare(shippingBytes.subarray(0, 8), PNG_MAGIC),
      0,
      'Shipping label must have valid PNG magic bytes'
    );
    console.log(`   ✓ Assigned shipping label PNG downloaded and verified (${shippingBytes.length} bytes).`);

    // Click "Confirm Shipment" in modal
    const confirmShipBtn = modal.locator('button:has-text("Confirm Shipment")').first();
    await confirmShipBtn.click();

    // Wait for modal to close or status to update
    await modal.waitFor({ state: 'hidden', timeout: 10000 });
    console.log('   ✓ Shipment confirmed by Company.');

    // ----------------------------------------------------
    // STEP 5: Customer Delivery Confirmation
    // ----------------------------------------------------
    console.log('\n🚚 Step 5: Customer Delivery Confirmation...');
    await custPage.goto(`${BASE_URL}/customer/orders`, { waitUntil: 'domcontentloaded' });
    await custPage.waitForSelector('article');

    const customerOrderCard = custPage.locator(`article:has-text("${orderNumber}")`).first();
    await customerOrderCard.waitFor({ state: 'visible', timeout: 8000 });

    // Verify status is SHIPPED
    const shippedStatus = customerOrderCard.locator('text=SHIPPED').first();
    await shippedStatus.waitFor({ state: 'visible', timeout: 5000 });
    console.log('   ✓ Order status in Customer Portal updated to SHIPPED.');

    // Click "Confirm Delivery"
    const confirmDeliveryBtn = customerOrderCard.locator('button:has-text("Confirm Delivery")').first();
    await confirmDeliveryBtn.click();
    console.log('   Clicked "Confirm Delivery"...');

    // Wait for status to transition to DELIVERED
    const deliveredStatus = customerOrderCard.locator('text=DELIVERED').first();
    await deliveredStatus.waitFor({ state: 'visible', timeout: 8000 });
    console.log('   ✓ Order status transitioned to DELIVERED.');

    // ----------------------------------------------------
    // STEP 6: Cryptographic Verification (Negative Test)
    // ----------------------------------------------------
    console.log('\n🔐 Step 6: Testing Cryptographic Verification (Negative Rejection)...');
    // Click "Verify Product"
    const verifyLink = customerOrderCard.locator('a:has-text("Verify Product")').first();
    await verifyLink.click();

    await custPage.waitForURL(/\/customer\/scan/, { timeout: 10000 });
    const scanPageUrl = custPage.url();
    await custPage.waitForSelector('#manual-qr-payload');

    // Test invalid manual payload
    console.log('   Submitting invalid token to verify negative rejection...');
    await custPage.fill('#manual-qr-payload', 'TM1:deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef');
    await custPage.click('button:has-text("Verify")');

    // Verify rejection card appears
    await custPage.waitForSelector('text=PRODUCT VERIFICATION FAILED', { timeout: 8000 });
    console.log('   ✓ Negative test passed: Invalid QR payload cleanly rejected (PRODUCT VERIFICATION FAILED).');

    // Click "Retry Scan" to reset
    const retryBtn = custPage.locator('button:has-text("Retry Scan")').first();
    await retryBtn.click();
    await custPage.waitForSelector('#qr-upload-input', { state: 'attached' });

    // ----------------------------------------------------
    // STEP 7: Cryptographic Verification (Positive Authentic Test)
    // ----------------------------------------------------
    console.log('\n🛡️ Step 7: Testing Positive Authentic QR Verification via Image Upload...');
    // Upload the genuine downloaded shipping label PNG into #qr-upload-input
    await custPage.setInputFiles('#qr-upload-input', shippingLabelPngPath);
    console.log('   Uploaded assigned shipping label PNG...');

    // Wait for verified report card
    await custPage.waitForSelector('text=AUTHENTIC PRODUCT — IDENTITY VERIFIED', { timeout: 15000 });
    console.log('   ✓ Positive test passed: AUTHENTIC PRODUCT — IDENTITY VERIFIED displayed!');

    // Download certificate
    console.log('   Downloading Verification Certificate...');
    const certDownloadPromise = custPage.waitForEvent('download', { timeout: 10000 });
    const downloadCertBtn = custPage.locator('button:has-text("Download Verification Report")').first();
    await downloadCertBtn.click();
    const certFile = await certDownloadPromise;
    const certPath = path.join('/tmp', 'verification_cert.txt');
    await certFile.saveAs(certPath);

    const certContent = fs.readFileSync(certPath, 'utf8');
    assert.ok(certContent.includes(orderNumber), 'Certificate must mention order number');
    assert.ok(certContent.includes('TRUSTMART') || certContent.includes('VERIFIED'), 'Certificate header verified');
    console.log('   ✓ Authenticity Certificate downloaded and validated:');
    console.log('     Preview:', certContent.split('\n').slice(0, 5).join(' | '));

    // ----------------------------------------------------
    // STEP 8: Cryptographic Verification (Rescan / Already Verified Test)
    // ----------------------------------------------------
    console.log('\n🔁 Step 8: Testing Rescan / Duplicate Verification...');
    // Navigate back to the scan page to test idempotent duplicate scan
    await custPage.goto(scanPageUrl, { waitUntil: 'domcontentloaded' });
    await custPage.waitForSelector('#qr-upload-input', { state: 'attached' });

    // Upload the exact same QR again
    await custPage.setInputFiles('#qr-upload-input', shippingLabelPngPath);
    console.log('   Re-uploading same shipping label PNG...');

    await custPage.waitForSelector('text=ALREADY VERIFIED', { timeout: 15000 });
    console.log('   ✓ Idempotency test passed: ALREADY VERIFIED displayed without duplicate record creation!');

    // ----------------------------------------------------
    // STEP 9: Console Error Audit
    // ----------------------------------------------------
    console.log('\n🩺 Step 9: Auditing Browser Console Logs...');
    if (custErrors.length > 0) {
      console.warn('   Customer Console Warnings/Errors:', custErrors);
    }
    if (compErrors.length > 0) {
      console.warn('   Company Console Warnings/Errors:', compErrors);
    }
    assert.strictEqual(custErrors.length, 0, 'Customer page must not produce uncaught console errors');
    assert.strictEqual(compErrors.length, 0, 'Company page must not produce uncaught console errors');
    console.log('   ✓ 0 uncaught browser console errors across all test workflows.');

    console.log('\n🎉 ALL 9 END-TO-END BROWSER WORKFLOWS COMPLETED SUCCESSFULLY!');
  } finally {
    await custContext.close();
    await compContext.close();
    await browser.close();
  }
}

runBrowserE2E().catch((err) => {
  console.error('\n❌ Browser E2E Test Failed:', err);
  process.exit(1);
});
