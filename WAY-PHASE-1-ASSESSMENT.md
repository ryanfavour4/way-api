# WAY Backend — Phase 1 Core Features Technical Assessment Report

**Audit Date:** 24 November 2026  
**Auditor / Role:** Senior Backend Engineer & NestJS Architect  
**Project:** WAY API Backend (`way-api`)  
**Scope:** Comprehensive Codebase Assessment against Phase 1 Core Requirements  
**Target Document:** `WAY-PHASE-1-ASSESSMENT.md`  

---

## 1. Executive Summary & Overall Phase 1 Assessment

WAY is a location-first physical retail navigation and local commerce discovery platform. The primary objective of the backend is to connect consumers searching for physical products and local stores with verified merchants around them, providing real-time store availability, accurate geospatial navigation, inventory discovery, and community trust metrics.

### High-Level Summary of Findings

| # | Feature Domain | Status | Codebase Reality |
|---|---|:---:|---|
| **1** | **Store Operating Hours** | **Implemented** | Full scheduling engine implemented with repository binding, ownership guards, weekly schedule replacement, single-day upsert, time validation, and real-time open/closed evaluation. 39 unit tests added (102 total passing across test suite). |
| **2** | **Products & Inventory** | **Not Implemented** | Completely absent. No entities, no repositories, no modules, no controllers, no DTOs, and no database tables exist. |
| **3** | **Store Discovery & Search** | **Partially Implemented** | Basic multi-column text search and category filtering exist via `nestjs-paginate` on `GET /stores`, but proximity filtering, distance calculation, open/closed evaluation, and product search are completely absent. Crucially, unverified and inactive stores are currently exposed to public search. |
| **4** | **Location & Navigation** | **Partially Implemented** | Static latitude, longitude, and physical address fields exist on `Store` with DTO range validation, but zero spatial math (Haversine/ST_Distance_Sphere), no proximity sorting, no bounding-box filters, and no navigation deep-link/guidance endpoints exist. |
| **5** | **Reviews & Ratings** | **Not Implemented** | `rating_avg` and `review_count` summary cache columns exist on `Store`, but no `Review` entity, no endpoints, no duplicate prevention constraints, and no average recalculation logic exist. |

---

## 2. Feature-by-Feature Implementation Status

---

### Feature 1: Store Operating Hours

- **Status:** **Implemented**
- **Assessment Rationale:** The Store Operating Hours feature is fully implemented, guarded, and covered by automated tests. It provides complete merchant ownership authorization, format and range validation for operating times, single-day upsert (`POST /store-operating-hours`), full weekly batch replacements (`PUT /store-operating-hours/store/:storeId`), sorted store hours retrieval (`GET /store-operating-hours/store/:storeId`), real-time open/closed calculations (`GET /store-operating-hours/store/:storeId/is-open` and `/status`), and standard ID-based management (`GET`, `PATCH`, `DELETE /store-operating-hours/:id`).

#### Implemented Components
- **Entity:** [StoreOperatingHours](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/entities/store_operating_hour.entity.ts#L23)
  - Columns: `id` (int unsigned), `store_id` (int unsigned), `store` (`@ManyToOne(() => Store, { onDelete: 'CASCADE' })`), `day_of_week` (`enum: monday..sunday`), `open_time` (`time, nullable`), `close_time` (`time, nullable`), `is_closed` (`boolean, default: false`).
  - Constraint: `@Unique(['store_id', 'day_of_week'])` ensures a store can only have one schedule row per day.
- **Module:** [StoreOperatingHoursModule](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/store_operating_hours.module.ts)
  - Configured with `TypeOrmModule.forFeature([StoreOperatingHours, Store, User])`. Exports `StoreOperatingHoursService` and `TypeOrmModule`.
- **Controller:** [StoreOperatingHoursController](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/store_operating_hours.controller.ts)
  - Route prefix: `/store-operating-hours`
  - Routes:
    - `POST /store-operating-hours` (`JwtAuthGuard`, `RolesGuard` [`MERCHANT`, `ADMIN`]): Upserts single-day operating hours.
    - `PUT /store-operating-hours/store/:storeId` (`JwtAuthGuard`, `RolesGuard` [`MERCHANT`, `ADMIN`]): Replaces the entire weekly schedule (array of day configurations).
    - `GET /store-operating-hours/store/:storeId` (Public): Retrieves the complete store operating schedule sorted Monday to Sunday.
    - `GET /store-operating-hours/store/:storeId/is-open` (Public): Evaluates and returns whether the store is open right now (`{ is_open: boolean }`).
    - `GET /store-operating-hours/store/:storeId/status` (Public): Returns rich status payload (`is_open`, `is_active`, `is_open_override`, `current_day`, `current_time`, and today's schedule).
    - `GET /store-operating-hours/:id` (Public): Retrieves single operating hour record.
    - `PATCH /store-operating-hours/:id` (`JwtAuthGuard`, `RolesGuard` [`MERCHANT`, `ADMIN`]): Modifies schedule entry with ownership check.
    - `DELETE /store-operating-hours/:id` (`JwtAuthGuard`, `RolesGuard` [`MERCHANT`, `ADMIN`]): Deletes schedule entry with ownership check.
  - Parameter parsing: `ParseIntPipe` applied to all ID parameters.
- **Service:** [StoreOperatingHoursService](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/store_operating_hours.service.ts)
  - `validateStoreOwnership(storeId, user)`: Confirms store exists and verifies `store.merchant_id === user.id` (or user is `ADMIN`).
  - `validateTimes(is_closed, open_time, close_time)`: Normalizes times to `HH:mm:ss`, verifies format, and enforces `open_time < close_time` when `is_closed: false`.
  - `createOrUpdate(user, dto)`: Upserts schedule for a specific day.
  - `setWeeklySchedule(storeId, user, dto)`: Validates array, checks for duplicates, upserts all days, and returns sorted Monday–Sunday schedule.
  - `getStoreHours(storeId)`: Returns all hours for store sorted Monday to Sunday (`DAY_ORDER`).
  - `isStoreOpen(storeId, referenceDate?)`: Evaluates real-time availability factoring in `store.is_active`, `store.is_open_override`, current day of week, `is_closed`, and operating time window.
- **DTOs:**
  - [create-store_operating_hour.dto.ts](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/dto/create-store_operating_hour.dto.ts): Validates `store_id`, `day_of_week` (`DayOfWeek` enum), `is_closed` boolean, and `open_time`/`close_time` regex (`HH:mm` or `HH:mm:ss`).
  - [update-store_operating_hour.dto.ts](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/dto/update-store_operating_hour.dto.ts): Partial update validation.
  - [set-store_operating_hours.dto.ts](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/dto/set-store_operating_hours.dto.ts): Batch weekly schedule array validation.
- **Automated Tests:**
  - [store_operating_hours.service.spec.ts](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/store_operating_hours.service.spec.ts): 27 unit tests verifying ownership enforcement, cross-merchant isolation, time validation, weekly schedule replacement, single-day upsert, real-time status calculation (active, overrides, closed days, time windows), and update/remove ownership checks.
  - [store_operating_hours.controller.spec.ts](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/store_operating_hours.controller.spec.ts): 12 unit tests verifying public route delegations, guard and role decorator metadata, and user context passing.
  - **Total Test Suite:** 10 test suites, 102 tests passed, 0 failures.

---

### Feature 2: Products and Inventory

- **Status:** **Not Implemented**
- **Assessment Rationale:** There is zero code, zero schema, and zero configuration for products or inventory in the entire repository.

#### Existing Components
- **None.** A global search across `src/` returns 0 occurrences of product models or inventory logic.

#### Architectural Compatibility Analysis
- **Multi-Store Support for Merchants:** In [store.entity.ts:35-40](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/entities/store.entity.ts#L35-L40), `Store` declares `merchant_id` with `@ManyToOne(() => User)`. The column is **not** marked unique. Therefore, the existing database architecture **fully supports a single merchant owning multiple physical stores**.
- **Store-to-Product Relationship:** When implementing products, each `Product` must belong to a specific physical `Store` (`store_id`), **not** directly to a merchant. This allows different branches of a merchant's business to have independent stock levels, pricing, or product availability.

#### Specific Missing Functionality
1. **Product Entity:** Missing table `products` with:
   - `id` (int unsigned, PK)
   - `store_id` (int unsigned, FK to `stores.id`)
   - `category_id` (int unsigned, FK to `categories.id`)
   - `name` (varchar 255)
   - `slug` (varchar 255, unique per store)
   - `description` (text, nullable)
   - `price` (decimal 12, 2)
   - `compare_at_price` (decimal 12, 2, nullable)
   - `image_id` (int unsigned, nullable, FK to `uploads.id`)
   - `stock_quantity` (int, default 0)
   - `is_available` (boolean, default true)
   - `sku` / `barcode` (varchar 100, nullable)
   - `created_at`, `updated_at`, `deleted_at`
2. **Product Category Association:** Products must relate to the existing [Category](file:///c:/Users/ryanf/Downloads/code/way-api/src/categories/entities/category.entity.ts) entity.
3. **ProductsModule, Controller & Service:** Missing merchant CRUD endpoints:
   - `POST /stores/:storeId/products` (Merchant store ownership guarded)
   - `GET /stores/:storeId/products` (Public store product catalogue)
   - `GET /products/:id` (Public product details)
   - `PATCH /products/:id` (Merchant ownership guarded)
   - `DELETE /products/:id` (Merchant ownership guarded soft-delete)
4. **Stock & Availability Management:** Missing stock increment/decrement, out-of-stock toggling, and validation preventing negative stock.
5. **Product Image Validation:** Product creation/updates must reuse the verified upload ownership mechanism (`validateStoreImageAsset` or generic upload provenance) to prevent cross-merchant asset hijacking.

---

### Feature 3: Store Discovery and Search

- **Status:** **Partially Implemented**
- **Assessment Rationale:** General store pagination and multi-column text search are implemented in [stores.service.ts:162-199](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.service.ts#L162-L199) using `nestjs-paginate`. However, consumer discovery lacks geospatial proximity search, product-level discovery across stores, dynamic open/closed filtering, and critical public visibility filtering.

#### Existing Components
- **Controller Endpoint:** `GET /stores` in [stores.controller.ts:38-41](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.controller.ts#L38-L41).
  - Publicly accessible (no authentication required).
  - Uses `@Paginate() query: PaginateQuery`.
- **Service Logic:** `findAll` in [stores.service.ts:162-199](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.service.ts#L162-L199).
  - Searchable columns: `name`, `legal_name`, `description`, `address_line`, `landmark`, `city`.
  - Filterable columns: `primary_category_id`, `secondary_category_id`, `tertiary_category_id`, `verification_status`, `store_type`, `is_active`, `city`, `state`.
  - Sortable columns: `id`, `name`, `rating_avg`, `review_count`, `created_at`.
  - Relations loaded: `primary_category`, `secondary_category`, `tertiary_category`, `logo`, `storefront_image`.
- **Single Store Details:** `GET /stores/:id` in [stores.controller.ts:43-46](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.controller.ts#L43-L46) & [stores.service.ts:204-222](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.service.ts#L204-L222).

#### Specific Missing Functionality & Vulnerabilities
1. **Leakage of Unverified & Inactive Stores to Public Consumers:**
   - In [stores.service.ts:162](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.service.ts#L162), `findAll` does **not** enforce a default `where: { is_active: true, verification_status: StoreVerificationStatus.VERIFIED }`.
   - Any consumer calling `GET /stores` currently retrieves stores that are in `pending`, `in_review`, or `rejected` states, or stores hidden (`is_active = false`) by merchants.
2. **Private Merchant Profile Exposure on `GET /stores/:id`:**
   - In [stores.service.ts:213](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.service.ts#L213), `findOne` loads the `'merchant'` relation without selecting safe fields. The full `User` entity (including private `email`, `phone_number`, `date_of_birth`, etc.) is serialized and sent to public clients.
3. **No Product Search Across Stores:**
   - Consumers cannot search for a product (e.g., "iPhone 15 screen" or "Nike Pegasus") and discover which physical stores currently stock it.
4. **No Operating Status in Discovery Results:**
   - Search results do not indicate whether the store is open right now, leading to bad retail navigation UX.
5. **No Verified Badge Search Boost:**
   - While `has_verified_badge` exists on `Store` ([store.entity.ts:168](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/entities/store.entity.ts#L168)), discovery queries do not rank verified badge stores higher in search results.

---

### Feature 4: Location and Navigation

- **Status:** **Partially Implemented**
- **Assessment Rationale:** The static coordinates and address fields exist on `Store` with class-validator validation, but no geospatial querying, distance math, proximity sorting, radius filtering, or navigation deep-links are implemented.

#### Existing Components
- **Geospatial & Address Columns:** [store.entity.ts:90-118](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/entities/store.entity.ts#L90-L118)
  - `address_line` (`VARCHAR(255)`)
  - `unit_suite` (`VARCHAR(100)`, nullable)
  - `landmark` (`VARCHAR(255)`, nullable - vital for local Nigerian/African physical navigation)
  - `city` (`VARCHAR(100)`, default `'Ikeja'`)
  - `state` (`VARCHAR(100)`, default `'Lagos'`)
  - `country` (`VARCHAR(100)`, default `'Nigeria'`)
  - `postal_code` (`VARCHAR(20)`, nullable)
  - `latitude` (`DECIMAL(10, 8)`, `@Index()`)
  - `longitude` (`DECIMAL(11, 8)`, `@Index()`)
- **DTO Validation:** [create-store.dto.ts:86-95](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/dto/create-store.dto.ts#L86-L95)
  - `@IsNumber() @Min(-90) @Max(90) latitude!: number;`
  - `@IsNumber() @Min(-180) @Max(180) longitude!: number;`

#### Specific Missing Functionality
1. **No Distance Calculation (Haversine / Spherical Geometry):**
   - No SQL formula or service utility calculates the distance (in kilometers or miles) between the consumer's current coordinates (`user_lat`, `user_lng`) and store coordinates.
2. **No Proximity Sorting (`ORDER BY distance ASC`):**
   - The current `findAll` method in `stores.service.ts` only sorts by `id`, `name`, `rating_avg`, `review_count`, or `created_at`. Sorting by distance is completely unsupported.
3. **No Radius / Nearby Geofence Filter:**
   - Missing query parameters: `?latitude=6.5244&longitude=3.3792&radius_km=5`. Consumers cannot filter stores within walking or driving distance.
4. **No Navigation Metadata / Action Endpoints:**
   - No endpoint provides navigation-ready payloads (e.g., standard Google Maps / Apple Maps URLs: `https://www.google.com/maps/dir/?api=1&destination=lat,lng`, formatted landmark directions, or footfall tracking).
5. **Database Indexing Limitations:**
   - `latitude` and `longitude` are indexed as separate single-column B-Tree indexes on DECIMAL columns. Calculating bounding-box or distance queries without a composite index or MySQL spatial indexing will degrade performance as store density grows.

---

### Feature 5: Reviews and Ratings

- **Status:** **Not Implemented**
- **Assessment Rationale:** Only two summary cache columns exist on `Store`. The underlying entity, endpoints, services, validation, duplicate prevention, and recalculation engines do not exist.

#### Existing Components
- **Summary Metrics on Store Entity:** [store.entity.ts:148-153](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/entities/store.entity.ts#L148-L153)
  - `rating_avg`: `decimal(3, 2), default: 0.0`
  - `review_count`: `int unsigned, default: 0`
- **Merchant Protection in StoresService:** In [stores.service.ts:254-255](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/stores.service.ts#L254-L255), `rating_avg` and `review_count` are protected fields that cannot be overwritten by merchants during store updates.

#### Specific Missing Functionality
1. **Review Entity:** Missing table `store_reviews` with:
   - `id` (int unsigned, PK)
   - `store_id` (int unsigned, FK to `stores.id`, indexed)
   - `user_id` (int unsigned, FK to `users.id`, indexed)
   - `rating` (tinyint unsigned, 1 to 5)
   - `comment` (text, nullable)
   - `created_at`, `updated_at`, `deleted_at`
2. **Duplicate Review Prevention Constraint:**
   - Missing unique composite constraint `@Unique(['store_id', 'user_id'])` to ensure a consumer cannot review the same physical store multiple times.
3. **Self-Review Prevention:**
   - Missing business rule preventing merchants from reviewing their own stores (`store.merchant_id !== user.id`).
4. **Reviews Module, Controller & Service:**
   - `POST /stores/:storeId/reviews` (Submit rating & review, authenticated `USER`)
   - `GET /stores/:storeId/reviews` (Paginated public review list)
   - `PATCH /reviews/:id` (Update own review, authenticated author only)
   - `DELETE /reviews/:id` (Remove own review or admin moderation)
5. **Rating Calculation Engine:**
   - Missing trigger/service method that automatically recalculates `rating_avg` (rounded to 2 decimal places) and `review_count` on the parent `Store` record upon review creation, update, or soft-deletion.

---

## 3. Existing Entities, Modules & Endpoints Matrix

| Feature | Module | Existing Entity | Existing Controller Endpoints | Implementation State |
|---|---|---|---|:---:|
| **1. Store Operating Hours** | `StoreOperatingHoursModule` | [StoreOperatingHours](file:///c:/Users/ryanf/Downloads/code/way-api/src/store_operating_hours/entities/store_operating_hour.entity.ts#L23) | `POST /store-operating-hours`<br>`PUT /store-operating-hours/store/:storeId`<br>`GET /store-operating-hours/store/:storeId`<br>`GET /store-operating-hours/store/:storeId/is-open`<br>`GET /store-operating-hours/store/:storeId/status`<br>`GET /store-operating-hours/:id`<br>`PATCH /store-operating-hours/:id`<br>`DELETE /store-operating-hours/:id` | **Implemented** |
| **2. Products & Inventory** | *None* | *None* | *None* | **Not Implemented** |
| **3. Store Discovery & Search** | `StoresModule` | [Store](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/entities/store.entity.ts#L30) | `GET /stores`<br>`GET /stores/:id` | **Partially Implemented** (Text Search Only) |
| **4. Location & Navigation** | `StoresModule` | [Store](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/entities/store.entity.ts#L30) | `POST /stores` (accepts lat/lng)<br>`PATCH /stores/:id` (accepts lat/lng) | **Partially Implemented** (Static Storage Only) |
| **5. Reviews & Ratings** | *None* | [Store](file:///c:/Users/ryanf/Downloads/code/way-api/src/stores/entities/store.entity.ts#L30) (`rating_avg`, `review_count` columns only) | *None* | **Not Implemented** |

---

## 4. Dependencies Between Features

Understanding dependencies is essential for designing a stable, non-breaking implementation roadmap:

```mermaid
flowchart TD
    Store[Store Entity & StoresModule - Implemented] --> Hours[1. Store Operating Hours]
    Store --> Products[2. Products & Inventory]
    Store --> Location[4. Location & Geospatial Math]
    Store --> Reviews[5. Reviews & Ratings]
    
    Category[Category Entity - Implemented] --> Products
    
    Hours --> Discovery[3. Store Discovery & Search]
    Products --> Discovery
    Location --> Discovery
    Reviews --> Discovery
```

### Dependency Breakdown:
1. **Store Operating Hours (Feature 1)** depends directly on `Store`. It has zero dependencies on Products, Location, or Reviews.
2. **Products & Inventory (Feature 2)** depends on `Store` and `Category`. It does not depend on Hours, Location, or Reviews.
3. **Location & Navigation (Feature 4)** depends on `Store` coordinates. It is an algorithmic/query extension of `StoresService`.
4. **Reviews & Ratings (Feature 5)** depends on `Store` and `User`. It feeds `rating_avg` and `review_count` back into `Store`.
5. **Store Discovery & Search (Feature 3)** is the **central aggregator**. Comprehensive consumer discovery needs:
   - Location filtering (Feature 4) to find *nearby* stores.
   - Operating hours (Feature 1) to show *currently open* status.
   - Products (Feature 2) to search stores *by product availability*.
   - Reviews (Feature 5) to filter or sort by *highest rated*.

---

## 5. Architectural Problems & Codebase Risks

1. **Unscoped Controller Mounting in `StoreOperatingHoursController`:**
   - Mounting operating hours at root `/store-operating-hours` instead of nested under `/stores/:storeId/operating-hours` breaks REST conventions and forces the client to pass `store_id` in bodies without validating store context from route parameters.
2. **Missing Global `ValidationPipe` at Bootstrap:**
   - In [main.ts:4-13](file:///c:/Users/ryanf/Downloads/code/way-api/src/main.ts#L4-L13), `app.useGlobalPipes(new ValidationPipe(...))` is **not registered**. DTO validation decorators (`@IsNotEmpty()`, `@Min(-90)`, etc.) are not automatically executed unless explicitly wired. *(Identified in initial security verification and remains unconfigured as Batch 2 is pending).*
3. **Public Exposure of Unverified & Inactive Records in Discovery:**
   - `StoresService.findAll` currently queries the raw table through `paginate()`. Without a mandatory `where: { is_active: true, verification_status: StoreVerificationStatus.VERIFIED }` scope on consumer endpoints, draft, unverified, or rejected stores leak into discovery.
4. **Data Leakage in Store Relationships:**
   - `StoresService.findOne` loads `'merchant'`, which exposes full user records to unauthenticated clients. A dedicated public transformer or DTO mapping must sanitize the merchant object to public fields only (e.g., `id`, `fullname`, `avatar`).
5. **Single-Column Decimal Coordinates Indexing:**
   - `Store` indexes `latitude` and `longitude` separately: `@Index() @Column(...) latitude`, `@Index() @Column(...) longitude`.
   - Running radius bounding-box queries (`WHERE latitude BETWEEN ? AND ? AND longitude BETWEEN ? AND ?`) in MySQL requires a composite index `(latitude, longitude)` for optimal index range scanning.

---

## 6. Recommended Implementation Order

To ensure architectural stability, eliminate circular dependencies, and enable clean incremental testing, the following sequence is recommended:

| Step | Feature | Rationale |
|:---:|---|---|
| **1st** | **Store Operating Hours** | The entity already exists and is completely self-contained. Implementing the repository, ownership guards, weekly schedule DTO, and "is open" calculation resolves existing dead code and provides immediate value with zero risk of breaking existing modules. |
| **2nd** | **Products & Inventory** | Core business pillar of WAY. Requires creating the `Product` entity, store association, merchant ownership verification, and stock controls. Must precede product-based discovery. |
| **3rd** | **Location & Navigation Services** | Adds spatial calculations (Haversine/ST_Distance_Sphere), radius queries, proximity sorting, and navigation deep links to the existing `StoresService`. |
| **4th** | **Reviews & Ratings** | Self-contained user engagement subsystem. Implements `StoreReview` entity, one-review-per-user restriction, review CRUD, and automatic cached rating recalculation on `Store`. |
| **5th** | **Store Discovery & Unified Search** | Aggregates all previous modules into consumer-facing discovery: nearby stores, open/closed status, product search across stores, verified badge ranking, and public visibility enforcement. |

---

## 7. Proposed Implementation Batches

### Batch 1: Store Operating Hours Implementation (Completed)
- **Goal:** Transform the stubbed `store_operating_hours` module into a fully functional, secure scheduling engine.
- **Status:** **Completed & Verified** (39 unit tests added, 102 total tests passing)
- **Delivered Capabilities:**
  1. Configured `TypeOrmModule.forFeature([StoreOperatingHours, Store, User])` and exported repository and service.
  2. Implemented validated DTOs: `CreateStoreOperatingHourDto`, `UpdateStoreOperatingHourDto`, and `SetStoreOperatingHoursDto` with regex time format checking and `open_time < close_time` range validation.
  3. Implemented `StoreOperatingHoursService`:
     - Merchant store ownership verification (`store.merchant_id === user.id` or `ADMIN`).
     - Single-day upsert (`POST /store-operating-hours`).
     - Weekly schedule batch replacement (`PUT /store-operating-hours/store/:storeId`).
     - Sorted schedule retrieval Monday to Sunday (`GET /store-operating-hours/store/:storeId`).
     - Real-time availability calculation (`GET .../is-open` and `.../status`) factoring in `is_active`, `is_open_override`, current day of week, `is_closed`, and operating time window.
     - Protected update and delete with ownership checks.
  4. Secured `StoreOperatingHoursController` with `JwtAuthGuard` and `RolesGuard` (`MERCHANT`, `ADMIN`) on all mutation routes while preserving public discovery endpoints.
  5. Implemented comprehensive unit test suites in `store_operating_hours.service.spec.ts` (27 tests) and `store_operating_hours.controller.spec.ts` (12 tests).

### Batch 2: Products & Inventory Subsystem
- **Goal:** Implement the complete product catalogue and stock management architecture.
- **Tasks:**
  1. Create `Product` entity with foreign keys to `Store`, `Category`, and `Upload` (`image_id`).
  2. Create migration for table `products` with foreign keys and composite indexes `(store_id, is_available)`.
  3. Create validated DTOs: `CreateProductDto`, `UpdateProductDto`, `QueryProductDto`.
  4. Implement `ProductsService`:
     - Store ownership validation (`store.merchant_id === user.id`).
     - Product image asset ownership verification.
     - Product CRUD with soft-delete.
     - Stock adjustment methods (`adjustStock(productId, quantity)`).
  5. Implement `ProductsController`:
     - Merchant routes: `POST /stores/:storeId/products`, `PATCH /products/:id`, `DELETE /products/:id`.
     - Public routes: `GET /stores/:storeId/products` (paginated store catalogue), `GET /products/:id`.
  6. Write automated unit tests covering merchant ownership, cross-merchant protection, and inventory tracking.

### Batch 3: Location, Navigation & Proximity Search
- **Goal:** Enable accurate geospatial store discovery and navigation guidance.
- **Tasks:**
  1. Add composite index `IDX_stores_lat_lng` on `(latitude, longitude)` in migration.
  2. Implement Haversine / MySQL `ST_Distance_Sphere` formula in `StoresService` query builder:
     $$d = 2r \arcsin\left(\sqrt{\sin^2\left(\frac{\Delta\text{lat}}{2}\right) + \cos(\text{lat}_1)\cos(\text{lat}_2)\sin^2\left(\frac{\Delta\text{lng}}{2}\right)}\right)$$
  3. Add proximity sorting (`sortBy=distance:asc`) and radius filter (`radius_km`) to `StoresService.findAll`.
  4. Create `GET /stores/:id/navigation` endpoint returning destination coordinates, formatted landmark directions, and deep-links for Google Maps / Apple Maps.
  5. Write automated unit tests verifying distance calculation precision and proximity sorting.

### Batch 4: Reviews & Ratings Engine
- **Goal:** Establish a trusted community rating system with duplicate review prevention.
- **Tasks:**
  1. Create `StoreReview` entity with `@Unique(['store_id', 'user_id'])`.
  2. Create migration for `store_reviews` table.
  3. Create validated DTOs: `CreateReviewDto`, `UpdateReviewDto`.
  4. Implement `ReviewsService`:
     - Self-review prevention (`merchant_id !== user.id`).
     - Duplicate review prevention.
     - Transactional recalculation of `rating_avg` and `review_count` on parent `Store`.
  5. Implement `ReviewsController`:
     - `POST /stores/:storeId/reviews` (`JwtAuthGuard`, `RolesGuard` — `USER`).
     - `GET /stores/:storeId/reviews` (public paginated reviews).
     - `PATCH /reviews/:id` & `DELETE /reviews/:id` (review author or admin only).
  6. Write automated unit tests for rating calculation, author authorization, and duplicate prevention.

### Batch 5: Unified Consumer Discovery
- **Goal:** Integrate all Phase 1 capabilities into a cohesive, high-performance consumer discovery API.
- **Tasks:**
  1. Enforce strict public scoping on `GET /stores`: only return stores where `verification_status = 'verified'` and `is_active = true`.
  2. Embed dynamic `is_open` status and operating hours into store search results.
  3. Implement global product search: `GET /products/search` discovering matching products and their physical store locations with distance calculations.
  4. Add search boost for stores holding `has_verified_badge = true`.
  5. Sanitize merchant public profiles on all consumer responses.
  6. Write end-to-end and unit tests verifying the full discovery experience.

---

## 8. Verification Boundaries & Methodological Note

- **Source Code Verification:** All findings above are based on rigorous line-by-line inspection of controller decorators, route configurations, repository bindings, service methods, and entity definitions in the current repository state.
- **Runtime Boundary:** Live database constraint checks, geospatial query performance on large datasets, and foreign key cascade behavior were assessed through static TypeORM metadata and require execution during subsequent development phases.

---

*Report authored: 24 November 2026*  
*Document Target: `WAY-PHASE-1-ASSESSMENT.md`*
