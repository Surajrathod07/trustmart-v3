# TrustMart — Final Functional Completion, Critical Bug Resolution, End-to-End Validation & Production Deployment Readiness

## 1. ROLE AND PRIMARY OBJECTIVE

Act as a senior full-stack software engineer, cryptographic security engineer, QA engineer, database architect and deployment specialist.

You are working on the existing TrustMart Cryptographic Product Authentication System that you have already implemented in this workspace.

The existing system uses:

- React, TypeScript and Vite
- Node.js and Express.js
- PostgreSQL
- Drizzle ORM
- SHA-256 cryptographic hashing
- AES-256-GCM encryption
- Cryptographically secure 256-bit random product tokens
- QR code generation and verification
- Company and Customer portals
- Session-based authentication
- Android-installable Progressive Web Application (PWA)

The application has already been built, but several critical functional issues were discovered during manual testing.

Your responsibility is to resolve every issue, complete the entire product authentication lifecycle, validate the actual implementation and prepare the application for GitHub export and free-tier Vercel deployment.

This is not a new project.

### Non-negotiable instructions

- Preserve the finalized project name: TrustMart.
- Preserve the existing neumorphic UI, typography, colour palette, responsive layouts and dashboard designs.
- Do not rebuild the application unnecessarily.
- Do not introduce blockchain, Solidity, smart contracts, physical image recognition or unrelated technologies.
- Do not replace the existing cryptographic authentication architecture.
- Do not simulate functionality that should be implemented through the backend.
- Do not use hardcoded success responses, placeholder buttons or frontend-only verification.
- Every important action must work with the actual PostgreSQL database.
- Do not reset or destroy existing user data.
- Do not regenerate existing physical-unit identities during bug resolution.
- Work autonomously through implementation and testing without repeatedly requesting approval.
- Clearly report any genuine external dependency or blocker.

The final result must be a complete, demonstrable and deployment-ready full-stack application.

---

## 2. AUDIT THE EXISTING IMPLEMENTATION

Before modifying the application, inspect the complete existing source code.

Identify the actual files and functions responsible for:

- Product registration.
- Physical product-unit registration.
- Cryptographic token generation.
- SHA-256 hashing.
- AES-256-GCM encryption and decryption.
- QR code generation.
- QR image download.
- Product catalogue.
- Customer order placement.
- Physical-unit allocation.
- Company order management.
- Shipping.
- Delivery confirmation.
- Customer verification.
- Database schemas and relationships.
- Authentication and session management.
- PWA installation and camera scanning.
- Production build and deployment configuration.

Understand the actual data flow and existing implementation before making changes.

Preserve all working functionality.

---

## 3. CRITICAL ISSUE 01 — BROKEN QR CODE PNG DOWNLOAD

### Observed problem

The Company Portal successfully displays generated QR codes in the Register Physical Product Units interface.

However, when the user clicks Download PNG Label, the downloaded file cannot be opened correctly.

Chrome displays a broken image instead of the actual QR code.

An example downloaded filename is:

`TrustMart-QR-BL-SRM-26-003.png`

This is a critical issue because the entire physical product authentication process depends on printable and downloadable QR labels.

### Required investigation

Inspect the complete QR image generation and download pipeline.

Determine whether the problem originates from:

- Invalid PNG binary data.
- Incorrect Base64 encoding or decoding.
- Incorrect Blob creation.
- Incorrect MIME type.
- An HTML, JSON or authentication error response being saved as a PNG.
- Incorrect download URL.
- Premature object URL revocation.
- Canvas export failure.
- Backend response formatting.
- Google AI Studio preview restrictions.
- Encryption-key configuration or compatibility.
- Incorrect handling of asynchronous image generation.

Do not assume the cause. Identify the actual issue.

### Required implementation

Ensure every QR download:

1. Generates a genuine, valid PNG image.
2. Uses the correct `image/png` MIME type.
3. Contains the exact QR payload associated with the selected physical product unit.
4. Opens correctly in Windows Photos, Chrome and Android image viewers.
5. Can be scanned directly using a smartphone camera.
6. Can be printed and attached to the physical product.
7. Uses a descriptive filename containing the product serial number or unit identifier.
8. Preserves the original registered cryptographic identity.
9. Includes an adequate white quiet zone around the QR code.
10. Has sufficient resolution for reliable physical printing, preferably a minimum of 512 × 512 pixels.

If using backend-generated PNG responses, ensure the response body contains valid binary image data and appropriate HTTP headers.

If using frontend-generated downloads, ensure the Blob, data URL or canvas export is correctly implemented.

Handle unsuccessful responses before attempting to download a file.

Never download an error response with a `.png` extension.

### Download functionality must work from

- Register Physical Product Units.
- QR Management.
- Individual physical-unit details.
- Company Order Details.
- Shipping confirmation.
- Previously shipped orders.

All download locations should reuse a common, reliable implementation where appropriate.

### Mandatory testing

Actually download a QR image through the browser.

Inspect the downloaded bytes, validate the PNG signature, open the image and independently decode it using a QR decoder.

Confirm that the decoded payload corresponds to the exact registered physical unit.

Do not mark this issue resolved merely because the QR code is visible inside the application.

---

## 4. CRITICAL ISSUE 02 — COMPANY SHIPPING AND EXACT QR LABEL ASSIGNMENT

### Observed problem

When a customer places an order, the order successfully appears in the Company Portal.

The company can click Ship.

However, the shipping workflow must clearly identify the exact physical product unit and QR label that must be attached to the customer's parcel.

### Required workflow

When the customer places an order:

1. Identify an available physical product unit belonging to the selected product listing.
2. Atomically allocate that exact physical unit to the order item.
3. Copy or bind its existing SHA-256 verification hash to the customer's order-item record.
4. Mark the physical unit as allocated or reserved.
5. Prevent the same physical unit from being allocated to another order.

The company must not generate a new cryptographic identity during shipping.

The physical-unit identity created during initial registration must remain unchanged throughout the entire lifecycle.

### Company order details

For each received order, display:

- Order ID.
- Customer information necessary for fulfilment.
- Product name.
- Product image.
- Quantity.
- Order date.
- Current order status.
- Assigned physical-unit ID.
- Assigned serial number.
- Batch number.
- Manufacturing date.
- Masked SHA-256 verification fingerprint.
- Exact allocated QR code.

Provide functional actions:

- View Order.
- View Assigned QR.
- Download QR Label.
- Print QR Label.
- Ship Order.

### Shipping confirmation interface

When the company clicks Ship Order, open a confirmation interface showing the exact allocated physical product units.

For every allocated unit, display:

- Product name.
- Serial number.
- Physical-unit ID.
- QR code preview.
- Download PNG Label button.
- Print Label button.

Display a clear instruction:

“Attach the corresponding QR label to the assigned physical product before confirming shipment.”

Allow the company to download and print the labels before completing shipment.

After confirmation:

- Persist the shipment status in PostgreSQL.
- Record the shipment timestamp.
- Update the corresponding physical-unit lifecycle status.
- Update the customer's order.
- Preserve the existing cryptographic token and hash.

Allow the company to retrieve the same assigned QR label even after the order has been shipped.

### Multiple-quantity orders

If a customer orders three identical products, allocate three different physical-unit identities.

Each unit must have:

- Its own serial number.
- Its own cryptographic token.
- Its own SHA-256 hash.
- Its own unique QR label.
- Its own verification status.

Never assign one QR identity to multiple physical products.

---

## 5. CRITICAL ISSUE 03 — CUSTOMER ORDER SYNCHRONIZATION AND DELIVERY WORKFLOW

### Observed problem

After the company ships an order, the customer portal must automatically reflect the updated order status and provide a clear path to product verification.

The Company Portal and Customer Portal must be connected through the same persistent backend database.

### Required order lifecycle

Implement or preserve a consistent state machine using the actual project schema.

The customer-facing lifecycle should clearly represent:

`ORDER PLACED → CONFIRMED / ALLOCATED → SHIPPED → DELIVERED → VERIFIED`

Internally, individual product units and order items may have separate states where necessary.

For multi-unit orders, distinguish partially verified and fully verified orders.

Prevent invalid or unauthorized status transitions.

### Customer My Orders page

Each order must display:

- Order ID.
- Product name and image.
- Ordered quantity.
- Order placement date.
- Current delivery status.
- Delivery progress.
- Verification eligibility.
- Individual product verification status.

### Automatic synchronization

When the company ships an order, the customer portal must receive the updated shipment status without requiring logout and login.

Use a reliable mechanism appropriate to the current architecture, such as:

- Query invalidation.
- Automatic data refetching.
- Refetch on page focus.
- Lightweight periodic polling.

Avoid introducing unnecessary infrastructure or persistent WebSocket dependencies that complicate Vercel deployment.

Ensure all displayed status information originates from the actual backend database.

### Delivery confirmation

Once the company ships the product, the customer must see:

- Order Shipped status.
- View Order button.
- Confirm Delivery or Mark as Received button.

For this prototype, the customer manually confirms that the physical parcel has been received.

Do not automatically treat a shipped order as delivered.

When the customer confirms delivery:

1. Validate that the authenticated customer owns the order.
2. Validate that the order is currently shipped.
3. Persist the delivery confirmation and timestamp.
4. Update the customer dashboard immediately.
5. Enable the Product Verification button.

No external courier or paid logistics API is required.

---

## 6. CRITICAL ISSUE 04 — ORDER-BOUND PRODUCT VERIFICATION

This is the most important functionality of TrustMart.

The customer must be able to receive a physical product, scan the QR label attached to it and verify that its cryptographic identity matches the exact product allocated to their order.

### Required customer journey

1. Sign in to the Customer Portal.
2. Open My Orders.
3. Select the delivered order.
4. Click Verify Product.
5. Select the physical product unit if the order contains multiple units.
6. Open the Scan & Verify interface.
7. Scan the physical QR code using the smartphone camera or upload its image.
8. Submit the decoded QR payload to the backend.
9. Perform cryptographic validation against the manufacturer and customer order records.
10. Display the actual verification result.

When verification is initiated from an order, preserve the selected order and order-item context.

The customer must not need to manually remember or enter complicated order identifiers.

### QR scanning methods

Support all three methods:

1. Live smartphone rear-camera scanning.
2. Upload a QR code PNG or JPG image.
3. Optional manual QR payload entry for debugging or accessibility.

All methods must use the same backend verification service.

Do not implement separate or weaker verification logic for image uploads.

### Cryptographic verification architecture

At company registration:

- Generate a cryptographically secure random token using `crypto.randomBytes(32)`.
- Calculate its SHA-256 verification hash using a consistent, documented encoding.
- Store the hash in the registered physical-unit record.
- Encrypt the raw token using AES-256-GCM before persistent storage.
- Generate the QR payload from the registered product identity and required token information.

At customer order allocation:

- Bind the existing manufacturer verification hash to the exact customer order-item record.
- Do not generate an unrelated second hash or token.
- Preserve the original physical-unit association.

At customer verification:

- Parse and validate the scanned QR payload.
- Identify the corresponding registered physical-unit record.
- Recompute the SHA-256 hash from the scanned token using the same encoding rules.
- Retrieve the manufacturer-side registered hash.
- Retrieve the customer-side expected order-item hash.
- Confirm that the physical-unit ID matches the allocated order item.
- Validate customer ownership and delivery eligibility.
- Compare the hashes securely using `crypto.timingSafeEqual()` where appropriate.

The fundamental verification condition is:

`H_scanned = H_company = H_customer`

A successful result requires both cryptographic equality and correct order ownership, physical-unit association and lifecycle state.

The backend must be responsible for the final authentication decision.

Never trust a frontend-supplied success flag.

### Successful verification interface

Display a professional green verification result showing:

- Product Identity Verified.
- Product name and image.
- Manufacturer name.
- Serial number.
- Batch number.
- Manufacturing date.
- Order ID.
- Verification timestamp.
- Masked cryptographic fingerprint.
- Manufacturer Record Matched.
- Customer Order Record Matched.
- SHA-256 Verification Successful.

Persist the successful verification in PostgreSQL.

Update:

- Customer order status.
- Physical-unit verification status.
- Customer dashboard counters.
- Customer verification history.
- Company verification logs.

Do not increment verified counters multiple times for repeated scans.

### Failed verification interface

Display a clear red failure result when applicable:

- Unregistered QR code.
- Malformed QR payload.
- Cryptographic hash mismatch.
- Wrong product scanned.
- Product assigned to another order.
- Product assigned to another customer.
- Product not yet delivered.
- Invalid lifecycle state.

Do not disclose another customer's information during verification failure.

### Duplicate verification

If the legitimate customer scans an already verified physical unit again, display an informative Already Verified result with the original verification timestamp.

Do not create another successful verification record or increment counters.

Maintain an appropriate audit trail without exposing raw cryptographic tokens.

### Security limitation

A successful match verifies that the scanned digital identity corresponds to the registered and allocated order record.

A static printed QR code can still be physically copied.

Do not falsely claim that this architecture completely prevents physical cloning or independently proves the physical manufacturer's legitimacy.

---

## 7. EXPAND THE PRODUCT CATALOGUE

Currently, each product category contains approximately one product listing.

Expand the existing catalogue to contain at least five distinct, functional products in every category.

The existing categories include:

### Cosmetics

1. Botanical Restore Facial Serum 30ml.
2. Hydrating Vitamin C Face Serum.
3. SPF 50 Daily Protection Sunscreen.
4. Deep Hydration Face Moisturizer.
5. Gentle Herbal Face Cleanser.

### Electronics

1. Wireless Bluetooth Earbuds.
2. Smart Fitness Watch.
3. 20,000mAh Power Bank.
4. 65W USB-C Fast Charger.
5. Portable Bluetooth Speaker.

### Pharmaceuticals

1. Vitamin C Supplement Tablets.
2. Multivitamin Capsules.
3. Oral Rehydration Sachets.
4. Digital Thermometer.
5. Antiseptic Solution.

### Apparel

1. Premium Cotton T-Shirt.
2. Classic Denim Jeans.
3. Sports Performance Hoodie.
4. Everyday Running Shoes.
5. Casual Cotton Shirt.

Use the existing category taxonomy where appropriate.

If other product categories already exist, ensure they also contain at least five distinct product listings.

The All filter must display the combined catalogue.

### Product requirements

Each product must have:

- Unique product ID.
- Unique SKU.
- Product name.
- Brand.
- Category.
- Manufacturer.
- Product description.
- Realistic illustrative image.
- Price in Indian rupees.
- Available inventory.
- Product details.
- Functional order placement.

Use fictional demonstration brands and manufacturer information where necessary.

Do not misrepresent demo pharmaceutical listings as approved or clinically verified products.

Use stable, locally bundled or appropriately licensed images where possible.

Avoid broken external image URLs and empty placeholders.

### Database requirements

Seed at least 20 distinct product listings across the four existing categories.

Provide at least five available physical units per product for a meaningful demonstration, while preserving existing product identities, stock and order records.

Every newly generated physical unit must have an independently generated cryptographic identity and valid QR payload.

Do not reuse the same hash or token across products or physical units.

The seed script must be idempotent or otherwise safe to run repeatedly.

Do not delete existing products, customers, orders or verification records during normal seeding.

Update the Company Portal and Customer Portal to display the expanded catalogue dynamically from PostgreSQL.

Ensure search, category filtering, product details, stock availability and order placement work correctly.

---

## 8. DATABASE CONSISTENCY AND TRANSACTION SAFETY

Review all existing Drizzle schemas and PostgreSQL relationships.

Ensure there are reliable relationships between:

- Companies.
- Customers.
- Product listings.
- Physical product units.
- Orders.
- Order items.
- Cryptographic identity records.
- Verification events.
- Sessions, where applicable.

Use the actual existing table names and schema conventions.

Do not create duplicate tables unnecessarily.

### Transaction requirements

Ensure that:

- Stock allocation is atomic.
- Concurrent customers cannot purchase the same physical unit.
- Insufficient inventory is handled correctly.
- Failed order creation does not leave orphaned allocations.
- Shipment updates are consistent.
- Delivery confirmation is properly authorized.
- Verification status and verification logs are persisted consistently.
- A physical unit cannot receive multiple successful verification records through concurrent requests.
- Database constraints prevent duplicate serial identities and invalid relationships.

Preserve the existing row-locking and transactional allocation mechanisms, including `FOR UPDATE SKIP LOCKED` where already implemented and appropriate.

Create safe, non-destructive migrations for any required schema changes.

---

## 9. CROSS-PORTAL SYNCHRONIZATION

The Company Portal and Customer Portal must operate as two interfaces of the same system, not as disconnected applications.

The following changes must synchronize through PostgreSQL:

- Newly registered products.
- Newly registered physical-unit inventory.
- Customer order placement.
- Product-unit allocation.
- Shipment confirmation.
- Delivery confirmation.
- Successful verification.
- Failed verification attempts and appropriate audit records.
- Inventory counts.
- Dashboard statistics.
- Order and verification histories.

Do not use localStorage as the authoritative database.

Do not hardcode dashboard counts.

Refreshing the page, signing out, signing back in or opening the application on another device must preserve the correct system state.

---

## 10. ENVIRONMENT VARIABLES AND SECURITY

The application currently requires:

`SESSION_SECRET`

`QR_ENCRYPTION_KEY`

Preserve these environment variables.

Also support an external PostgreSQL database through:

`DATABASE_URL`

Create or update `.env.example` using placeholders only.

Document:

- The purpose of each variable.
- Required format.
- Whether it is mandatory.
- How to generate a secure value.
- Where it must be configured in Google AI Studio, local development and Vercel.

The QR encryption key must support the documented 64-character hexadecimal format representing 32 bytes.

Validate the environment configuration at startup or appropriate runtime initialization.

Never expose secrets through:

- Frontend JavaScript bundles.
- Browser localStorage.
- API responses.
- Console logs.
- GitHub commits.
- Public documentation.
- QR labels.

Never prefix private backend secrets with `VITE_`.

Ensure `.gitignore` excludes actual environment files, credentials and generated sensitive artifacts.

### Existing encrypted tokens

Do not silently regenerate or replace the QR encryption key.

If existing encrypted records were created using a different key, identify and report the compatibility issue.

Use an explicit migration or clearly separated demo-data recovery process where necessary.

Do not silently invalidate already-issued product identities.

### Additional security requirements

Preserve or improve:

- Secure password hashing.
- HttpOnly session cookies.
- Production Secure cookie configuration.
- CSRF protection.
- Role-based authorization.
- Order ownership validation.
- Request validation.
- Rate limiting for sensitive endpoints.
- Company ownership validation.
- Protection against cross-customer access.
- Safe error handling.

Keep demo authentication clearly separated from real production authentication.

Do not enable publicly accessible demo accounts by default in a real production environment.

---

## 11. PREPARE FOR GITHUB EXPORT AND VERCEL DEPLOYMENT

After resolving all functional issues, prepare the complete existing codebase for external deployment.

Target architecture:

- GitHub: source-code repository.
- Vercel: frontend and Express backend hosting.
- Neon PostgreSQL: external persistent PostgreSQL database.
- Drizzle ORM: database access and migrations.
- React + Vite: frontend.
- Node.js: cryptographic backend runtime.
- PWA: Android installation and camera access.

Prefer free-tier services suitable for a college project demonstration.

No paid APIs should be required for the core TrustMart functionality.

### Vercel compatibility

Inspect the current application entry points and build configuration.

Make the application compatible with Vercel's supported Express deployment model.

Ensure:

- Correct backend entry point.
- Correct frontend production build.
- Correct API routing.
- Correct SPA navigation and route handling.
- Node.js runtime support for cryptographic operations.
- Correct static asset serving.
- Correct handling of binary PNG responses.
- Correct production environment variable access.
- No dependence on permanently running background server processes.
- No dependence on writable local filesystem storage.
- No dependence on in-memory sessions across serverless instances.

Add a `vercel.json` file only if required by the chosen deployment configuration.

Avoid unnecessary or conflicting configuration.

Verify the actual supported deployment model against current official Vercel documentation.

### PostgreSQL compatibility

Support a standard external PostgreSQL connection through `DATABASE_URL`.

Remove mandatory Google Cloud SQL-specific runtime dependencies while preserving the existing Google AI Studio environment where practical.

Ensure compatibility with Neon PostgreSQL.

Use an appropriate connection pool or transaction-capable database driver that preserves the existing atomic order-allocation and verification logic.

Do not replace transaction-dependent operations with an incompatible database access method.

### Database migrations

Provide exact commands for:

- Dependency installation.
- Database schema migration.
- Optional demo-data seeding.
- Local development.
- Automated testing.
- Production build.

Do not automatically reset, migrate destructively or reseed the database on every Vercel Function invocation or deployment.

### Authentication on Vercel

Ensure sessions work across different serverless instances.

Use persistent database-backed sessions or another securely implemented serverless-compatible authentication approach consistent with the existing architecture.

Validate production cookies, trusted proxy settings and same-origin API access.

Remove mandatory dependence on Google AI Studio-specific authentication if it prevents normal external deployment.

Preserve functioning company and customer authentication.

### GitHub readiness

Ensure the exported project includes:

- Complete frontend source.
- Complete backend source.
- Database schemas.
- Database migrations.
- Seed scripts.
- Tests.
- Product images and static assets.
- PWA assets.
- Package configuration and lockfile.
- `.gitignore`.
- `.env.example`.
- `README.md`.
- `DEPLOYMENT.md`.
- `Brain.md`.
- `TEST_REPORT.md`.

The exported project must not depend on inaccessible temporary files in the Google AI Studio workspace.

Do not automatically push, overwrite or force-push any existing GitHub repository.

Leave the project ready for the developer to export and commit.

---

## 12. ANDROID PWA INSTALLATION AND CAMERA VERIFICATION

The Customer Portal must work as an installable Android web application.

Preserve the existing responsive mobile design.

### PWA requirements

Validate or implement:

- Web application manifest.
- Application name: TrustMart.
- Short name: TrustMart.
- Correct application icons.
- 192 × 192 and 512 × 512 icons.
- Maskable icon where appropriate.
- Correct start URL and scope.
- Standalone display mode.
- Responsive mobile navigation.
- Service worker.
- HTTPS compatibility.
- Android installation functionality.
- Functional Install App button.
- Manual installation instructions if the browser does not expose an installation prompt.

### Camera functionality

Ensure that the deployed customer application can:

1. Request camera permissions.
2. Prefer the rear-facing camera.
3. Display a live scanning interface.
4. Detect and decode a physical QR code.
5. Submit the decoded payload to the backend.
6. Display the cryptographic verification result.
7. Stop and release the camera when the scanner closes.

Handle:

- Camera permission denied.
- Camera unavailable.
- Unsupported browser.
- Invalid QR code.
- Camera initialization failure.
- Network failure.
- Insecure HTTP origins.

Always provide QR image upload as a fallback.

Do not silently treat unsuccessful camera access as successful scanning.

### Service worker security

Do not cache sensitive authenticated API responses, private order details, raw QR payloads, session information or verification secrets.

Do not allow an offline cached response to produce a false successful verification.

Product verification must require access to the authoritative backend.

### Expected Android installation journey

1. Deploy the website to Vercel.
2. Open the HTTPS website on an Android smartphone using Chrome.
3. Click Install App or use Chrome's installation menu.
4. Launch TrustMart from the Android home screen.
5. Sign in to the Customer Portal.
6. Open a delivered order.
7. Scan the physical QR label.
8. Receive the actual cryptographic verification result.

A native APK is not required for the current prototype.

---

## 13. GENERATE COMPLETE PROJECT KNOWLEDGE FILE — Brain.md

Create a detailed `Brain.md` file in the root of the project.

This file must serve as the complete technical brain and knowledge base of TrustMart.

It must allow a new developer, evaluator, faculty member or AI coding assistant to understand the entire implementation without manually inspecting every source file.

The documentation must reflect the actual completed source code, not an imagined architecture.

### Required sections

#### A. Project identity

- Project name.
- Problem statement.
- Proposed solution.
- Project objectives.
- Scope.
- Current prototype capabilities.
- Known limitations.

#### B. Complete system architecture

Explain:

- Company Portal.
- Customer Portal.
- Frontend.
- Backend.
- Database.
- Cryptographic engine.
- QR engine.
- Authentication.
- PWA.
- Deployment architecture.

Include Mermaid architecture and sequence diagrams.

#### C. Complete project directory structure

Show the actual repository structure.

Explain the purpose of every important directory and source file.

Exclude generated dependency folders and unnecessary build artifacts.

#### D. Technology stack

For every major technology, explain:

- What it is.
- Why it is used.
- Where it is implemented.
- What responsibility it performs in TrustMart.

#### E. Complete cryptographic implementation

Identify the exact source file paths, function names and relevant code locations responsible for:

- Random 256-bit token generation.
- SHA-256 hash generation.
- AES-256-GCM encryption.
- AES-256-GCM decryption.
- Encryption-key configuration.
- Cryptographic payload construction.
- Hash comparison.
- Order hash binding.
- Cryptographic verification.
- Duplicate verification handling.

Explain the complete process with a simple illustrative example using fictional values.

Include the mathematical representation:

`T = CSPRNG(32 bytes)`

`H_company = SHA256(T)`

`H_customer = H_company`

`H_scanned = SHA256(T_scanned)`

`Verification condition: H_scanned = H_company = H_customer`

Document the actual encoding rules used before hashing.

Explain the difference between hashing and encryption.

Explain where each operation happens and what data is stored in the database.

#### F. Complete QR code implementation

Identify:

- Exact file where the QR payload is constructed.
- Exact QR generation library.
- Exact QR generation function.
- Exact file responsible for PNG generation.
- Exact download handler.
- Exact QR scanning implementation.
- Exact QR decoding implementation.
- Exact verification API endpoint.

Explain what is embedded in the QR code and what is not.

Explain how the correct physical QR identity remains associated with the product throughout its lifecycle.

Document the root cause of the broken PNG issue and how it was fixed.

#### G. Company Portal explanation

Explain every company page:

- Overview.
- Product Catalogue.
- Register Product.
- QR Management.
- Orders.
- Verification Logs.
- Settings.

For each page, document the important frontend components, backend endpoints, database operations and user actions.

#### H. Customer Portal explanation

Explain every customer page:

- Overview.
- Explore Products.
- My Orders.
- Scan & Verify.
- Verification History.
- Profile.

Document the actual data flow and relevant implementation files.

#### I. Complete product lifecycle

Explain step by step:

1. Manufacturer account creation.
2. Product listing creation.
3. Physical-unit registration.
4. Token generation.
5. Hash generation.
6. QR generation.
7. QR printing.
8. Customer order placement.
9. Physical-unit allocation.
10. Customer hash binding.
11. Shipment.
12. Delivery confirmation.
13. Customer QR scanning.
14. Backend cryptographic comparison.
15. Verification result.
16. Verification history.

#### J. Database documentation

Document every actual database table.

Include:

- Table name.
- Purpose.
- Important columns.
- Primary keys.
- Foreign keys.
- Relationships.
- Constraints.
- Cryptographic data fields.
- Lifecycle status fields.

Include a Mermaid ER diagram reflecting the actual schema.

#### K. Complete API documentation

For every important API endpoint, document:

- HTTP method.
- URL.
- Required authentication.
- Authorized roles.
- Request parameters.
- Example request.
- Example response.
- Possible errors.
- Related implementation file.

Use sanitized fictional examples.

#### L. Authentication and security

Explain:

- Session creation.
- Password security.
- Cookie configuration.
- Role isolation.
- CSRF protection.
- Customer order ownership.
- Manufacturer ownership.
- Secret management.
- Cryptographic key protection.
- Duplicate verification prevention.
- QR cloning limitations.

#### M. Deployment and installation

Explain:

- Local setup.
- Environment variables.
- GitHub export.
- Vercel deployment.
- Neon PostgreSQL setup.
- Database migration.
- Database seeding.
- Android PWA installation.
- Camera permissions.

#### N. Testing and troubleshooting

Document:

- Actual automated test commands.
- Manual browser testing.
- QR download verification.
- Shipping verification.
- Database troubleshooting.
- Android installation troubleshooting.
- Camera troubleshooting.
- Known limitations.

#### O. Technical presentation guide

Add a concise section explaining how to demonstrate TrustMart to faculty in approximately five minutes.

Explain the cryptographic verification mechanism in simple English and identify the exact source files that can be shown during the demonstration.

### Mandatory source-code reference format

Include a consolidated implementation map using this structure:

| Functionality | Actual file path | Actual function/component | Responsibility |
|---|---|---|---|
| Token generation | Actual source path | Actual function name | Generates secure identity |
| SHA-256 hashing | Actual source path | Actual function name | Creates verification hash |
| QR generation | Actual source path | Actual function name | Creates physical label |
| Order allocation | Actual source path | Actual function name | Binds unit to order |
| Verification | Actual source path | Actual function name | Validates scanned identity |

Populate this table using the real codebase.

Do not invent filenames, functions, endpoints or line numbers.

Include line references where practical.

Never include real private keys, passwords, active raw product tokens or confidential database credentials in `Brain.md`.

---

## 14. GENERATE README.md AND DEPLOYMENT.md

### README.md

Create or update a professional GitHub README containing:

- TrustMart project overview.
- Problem statement.
- Proposed solution.
- Main features.
- Technology stack.
- System architecture.
- Cryptographic workflow.
- Screenshots if available.
- Local setup instructions.
- Environment variable requirements.
- Testing instructions.
- Deployment instructions.
- Known limitations.
- Documentation references.

### DEPLOYMENT.md

Provide exact, beginner-friendly instructions for:

1. Exporting the complete code from Google AI Studio.
2. Creating or opening a GitHub repository.
3. Creating a separate branch for the redesigned TrustMart implementation.
4. Pushing the complete project.
5. Importing the project into Vercel.
6. Creating a Neon PostgreSQL database.
7. Configuring `DATABASE_URL`.
8. Configuring `SESSION_SECRET`.
9. Configuring `QR_ENCRYPTION_KEY`.
10. Applying database migrations.
11. Seeding demonstration data.
12. Deploying the application.
13. Testing the public HTTPS URL.
14. Installing TrustMart on Android.
15. Testing live camera verification.

Include exact Git commands and package commands appropriate to the actual repository.

Do not include fake deployment URLs.

Do not claim deployment is completed unless the application has actually been deployed and tested.

---

## 15. MANDATORY END-TO-END TESTING

Do not finish the task after merely implementing source-code changes.

Start the application and test the complete workflow using the actual backend and PostgreSQL database.

### Test Scenario A — Genuine product authentication

1. Login to the Company Portal.
2. Create or select a product listing.
3. Register multiple physical units.
4. Download a valid PNG QR label.
5. Login to the Customer Portal.
6. Place an order.
7. Confirm that a specific physical unit is allocated.
8. Confirm that the customer's expected hash matches the registered physical-unit hash.
9. Open the corresponding company order.
10. View and download the exact assigned QR label.
11. Confirm that its decoded identity matches the allocated unit.
12. Ship the order.
13. Confirm customer-side status synchronization.
14. Confirm delivery as the customer.
15. Click Verify Product.
16. Upload or scan the exact QR label.
17. Confirm genuine identity verification.
18. Check customer history.
19. Check company verification logs.
20. Confirm database persistence after refreshing and signing in again.

### Test Scenario B — Wrong product

Scan a valid registered QR code belonging to a different product or physical unit.

Expected result: verification rejected for the selected order item.

### Test Scenario C — Invalid QR

Scan a QR code containing an unregistered or malformed payload.

Expected result: verification rejected without application failure.

### Test Scenario D — Cross-customer access

Attempt verification using a QR code allocated to another customer's order.

Expected result: verification rejected without revealing private information.

### Test Scenario E — Duplicate verification

Scan an already verified product again.

Expected result: Already Verified status, with no duplicate successful verification or counter increment.

### Test Scenario F — Multiple-quantity order

Order three identical products.

Confirm three unique allocated physical units and three separate QR identities.

Verify each unit independently.

### Test Scenario G — QR download integrity

Test downloads from:

- Register Product.
- QR Management.
- Order Details.
- Shipping confirmation.
- Previously shipped order.

Verify the downloaded files are valid, readable and decodable PNG images.

### Test Scenario H — Concurrent allocation

Attempt simultaneous orders against limited inventory.

Confirm the same physical unit cannot be allocated twice.

### Test Scenario I — Catalogue

Confirm at least five listings exist per category.

Test search, filters, product details, available inventory and order placement.

### Test Scenario J — Responsive interfaces

Test:

- Desktop Company Portal.
- Desktop Customer Portal.
- Android-sized Customer Portal.
- Mobile order details.
- Mobile QR upload.
- Mobile verification result.
- PWA manifest and service worker.

### Test Scenario K — Deployment compatibility

Execute:

- TypeScript type checking.
- Existing cryptographic unit tests.
- Existing integration tests.
- Newly added regression tests.
- Production bundle build.
- Production server startup where supported.
- PostgreSQL migration validation.
- Environment configuration validation.
- Browser console error checks.

Ensure no unresolved critical runtime errors remain.

---

## 16. GENERATE TEST_REPORT.md

Create a final test report documenting:

- Test name.
- Tested functionality.
- Execution method.
- Expected result.
- Actual result.
- Passed, Failed, Skipped or Blocked status.
- Relevant implementation files.
- Remaining issues.

Distinguish actual test execution from expected behaviour.

Do not report tests as passed if they have not been executed.

Where supported, capture useful sanitized screenshots and test artifacts showing:

- Company order received.
- Assigned QR label.
- Shipping confirmation.
- Customer order shipped.
- Customer delivery confirmation.
- Successful verification.
- Failed verification.
- Expanded product catalogue.
- Mobile customer interface.

Avoid publishing active QR payloads tied to real customer orders.

If physical Android camera testing cannot be performed in the workspace, explicitly identify it as a remaining manual device test.

---

## 17. FINAL ACCEPTANCE CHECKLIST

The application must satisfy the following before being considered ready.

### Core functionality

- [ ] Existing UI preserved.
- [ ] Company authentication working.
- [ ] Customer authentication working.
- [ ] Product registration working.
- [ ] Unique physical-unit registration working.
- [ ] SHA-256 hashing working.
- [ ] AES-256-GCM token storage working.
- [ ] QR generation working.
- [ ] Downloaded PNG labels open correctly.
- [ ] Downloaded QR labels are independently decodable.
- [ ] Customer order placement working.
- [ ] Exact physical-unit allocation working.
- [ ] Manufacturer and customer hash binding working.
- [ ] Company receives orders.
- [ ] Assigned QR visible in company order details.
- [ ] Assigned QR downloadable before shipping.
- [ ] Assigned QR downloadable after shipping.
- [ ] Shipment status persisted.
- [ ] Customer order status synchronizes.
- [ ] Customer can confirm delivery.
- [ ] Customer can open order-specific product verification.
- [ ] QR image upload verification working.
- [ ] Genuine product identity accepted.
- [ ] Incorrect product identity rejected.
- [ ] Invalid QR rejected.
- [ ] Duplicate verification handled.
- [ ] Multi-unit orders working.
- [ ] Verification histories synchronized.

### Catalogue

- [ ] Minimum five products per category.
- [ ] Minimum 20 total listings across the four existing categories.
- [ ] Realistic illustrative product images.
- [ ] Functional inventory.
- [ ] Functional search and filters.
- [ ] Functional product ordering.
- [ ] Unique identities for all physical units.

### Deployment readiness

- [ ] GitHub-compatible source structure.
- [ ] Vercel-compatible backend.
- [ ] Production frontend build working.
- [ ] External PostgreSQL supported.
- [ ] Neon-compatible database configuration.
- [ ] Safe database migrations.
- [ ] Safe demo seed script.
- [ ] Persistent authentication.
- [ ] Secure environment configuration.
- [ ] `.env.example` completed.
- [ ] `.gitignore` completed.
- [ ] No hardcoded secrets.
- [ ] No critical console errors.
- [ ] No critical automated test failures.

### Android PWA

- [ ] Valid application manifest.
- [ ] Application icons present.
- [ ] Install App functionality.
- [ ] Mobile responsive interface.
- [ ] Camera implementation.
- [ ] QR upload fallback.
- [ ] Secure service worker caching.
- [ ] HTTPS deployment compatibility.
- [ ] Physical Android camera test completed or explicitly marked pending.

### Documentation

- [ ] README.md completed.
- [ ] DEPLOYMENT.md completed.
- [ ] Brain.md completed.
- [ ] TEST_REPORT.md completed.
- [ ] Actual code file references documented.
- [ ] Database architecture documented.
- [ ] Cryptographic implementation documented.
- [ ] Complete system workflow documented.
- [ ] Known limitations documented.

---

## 18. FINAL IMPLEMENTATION REPORT

After completing all possible work, provide a concise but comprehensive final report containing:

1. Root cause of the broken QR download.
2. Exact fix implemented.
3. Company shipping workflow improvements.
4. Customer order synchronization improvements.
5. Complete product verification workflow.
6. Number of product listings added.
7. Number of physical product units available.
8. Database changes.
9. Security improvements.
10. Important files modified.
11. Automated test results.
12. Manual browser test results.
13. Deployment compatibility status.
14. Required environment variables.
15. Demo login credentials.
16. Exact steps required for GitHub export.
17. Exact steps required for Vercel deployment.
18. Exact steps required for Android installation.
19. Remaining blockers and physical-device tests.
20. Documentation file locations.

Provide one accurate final readiness status:

- READY FOR GITHUB EXPORT AND VERCEL DEPLOYMENT
- PARTIALLY READY — SPECIFIC BLOCKERS REMAIN
- NOT READY — CRITICAL ISSUES REMAIN

Do not falsely mark the application as production-ready or fully tested if genuine blockers remain.

---

# FINAL EXECUTION INSTRUCTION

Do not respond with only an implementation plan, theoretical explanation or suggested code snippets.

Inspect the existing TrustMart application and directly implement the required changes in the current workspace.

Fix the existing bugs first, complete the end-to-end workflow second, expand the catalogue third, prepare deployment fourth, generate the documentation fifth and execute comprehensive testing before the final report.

Preserve the existing visual design and cryptographic architecture.

Prioritize functional correctness, security, database consistency, downloadable QR labels and actual order-bound cryptographic verification.

The goal is to deliver one complete TrustMart application that I can export from Google AI Studio, push to GitHub, deploy on Vercel, install on Android and demonstrate using a real printed product QR label.

Execute the complete task now.\