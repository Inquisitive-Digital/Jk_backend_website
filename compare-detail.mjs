/**
 * compare-detail.mjs
 * Deep-dives the collections that are out of sync:
 *   - AirportPricing (staging 78, prod 76 — 2 extra in staging)
 *   - Airports       (staging 15, prod 14 — 1 extra in staging)
 *   - Blogs          (staging 359, prod 358 — 1 extra in staging)
 *   - Vehicles       (prod has Sedan that staging doesn't)
 *   - Pricing        (prod has 1 extra row)
 */

import mongoose from "mongoose";

const PROD_URI    = "mongodb+srv://tech_jk:tech_jk_executive@cluster0.boicoss.mongodb.net/Jk?appName=Cluster0";
const STAGING_URI = "mongodb+srv://tech_jk:tech_jk_executive@cluster0.boicoss.mongodb.net/Jk_staging?appName=Cluster0";

async function getConn(uri) {
  return mongoose.createConnection(uri).asPromise();
}

async function allDocs(conn, col, projection = {}) {
  return conn.collection(col).find({}, { projection }).toArray();
}

async function main() {
  const [prod, staging] = await Promise.all([
    getConn(PROD_URI),
    getConn(STAGING_URI),
  ]);
  console.log("✅ Connected\n");

  // ── 1. AIRPORTS ──────────────────────────────────────────────────────
  console.log("═".repeat(60));
  console.log("AIRPORTS  (Staging: 15, Prod: 14 — staging has 1 extra)");
  console.log("═".repeat(60));

  const stagingAirports = await allDocs(staging, "airports", { name: 1, iataCode: 1, city: 1, _id: 1 });
  const prodAirports    = await allDocs(prod,    "airports", { name: 1, iataCode: 1, city: 1, _id: 1 });

  const prodAirportIds = new Set(prodAirports.map(a => a._id.toString()));
  const stagingAirportIds = new Set(stagingAirports.map(a => a._id.toString()));

  const onlyInStaging = stagingAirports.filter(a => !prodAirportIds.has(a._id.toString()));
  const onlyInProd    = prodAirports.filter(a => !stagingAirportIds.has(a._id.toString()));

  if (onlyInStaging.length) {
    console.log("🔴 In STAGING but NOT in prod:");
    onlyInStaging.forEach(a => console.log("  →", JSON.stringify({ name: a.name, iataCode: a.iataCode, city: a.city, _id: a._id })));
  }
  if (onlyInProd.length) {
    console.log("ℹ️  In PROD but NOT in staging:");
    onlyInProd.forEach(a => console.log("  →", JSON.stringify({ name: a.name, iataCode: a.iataCode, city: a.city, _id: a._id })));
  }

  // ── 2. AIRPORT PRICING ────────────────────────────────────────────────
  console.log("\n" + "═".repeat(60));
  console.log("AIRPORT PRICING  (Staging: 78, Prod: 76 — staging has 2 extra)");
  console.log("═".repeat(60));

  const stagingAP = await allDocs(staging, "airportpricings", { airportName: 1, airport: 1, vehicleType: 1, _id: 1 });
  const prodAP    = await allDocs(prod,    "airportpricings", { airportName: 1, airport: 1, vehicleType: 1, _id: 1 });

  const prodAPIds     = new Set(prodAP.map(a => a._id.toString()));
  const stagingAPIds  = new Set(stagingAP.map(a => a._id.toString()));

  const apOnlyInStaging = stagingAP.filter(a => !prodAPIds.has(a._id.toString()));
  const apOnlyInProd    = prodAP.filter(a => !stagingAPIds.has(a._id.toString()));

  if (apOnlyInStaging.length) {
    console.log("🔴 AirportPricing in STAGING but NOT in prod:");
    apOnlyInStaging.forEach(a => console.log("  →", JSON.stringify({ airportName: a.airportName, airport: a.airport, vehicleType: a.vehicleType, _id: a._id })));
  }
  if (apOnlyInProd.length) {
    console.log("ℹ️  AirportPricing in PROD but NOT in staging:");
    apOnlyInProd.forEach(a => console.log("  →", JSON.stringify({ airportName: a.airportName, airport: a.airport, vehicleType: a.vehicleType, _id: a._id })));
  }

  // ── 3. BLOGS ──────────────────────────────────────────────────────────
  console.log("\n" + "═".repeat(60));
  console.log("BLOGS  (Staging: 359, Prod: 358 — staging has 1 extra)");
  console.log("═".repeat(60));

  const stagingBlogs = await allDocs(staging, "blogs", { title: 1, slug: 1, _id: 1 });
  const prodBlogs    = await allDocs(prod,    "blogs", { title: 1, slug: 1, _id: 1 });

  const prodBlogSlugs     = new Set(prodBlogs.map(b => b.slug));
  const stagingBlogSlugs  = new Set(stagingBlogs.map(b => b.slug));

  const blogsOnlyInStaging = stagingBlogs.filter(b => !prodBlogSlugs.has(b.slug));
  const blogsOnlyInProd    = prodBlogs.filter(b => !stagingBlogSlugs.has(b.slug));

  if (blogsOnlyInStaging.length) {
    console.log("🔴 Blogs in STAGING but NOT in prod (need to publish to prod):");
    blogsOnlyInStaging.forEach(b => console.log("  → slug:", b.slug, "| title:", b.title));
  } else {
    console.log("✅ No blogs missing from prod.");
  }
  if (blogsOnlyInProd.length) {
    console.log("ℹ️  Blogs in PROD but NOT in staging:");
    blogsOnlyInProd.forEach(b => console.log("  → slug:", b.slug, "| title:", b.title));
  }

  // ── 4. VEHICLES ───────────────────────────────────────────────────────
  console.log("\n" + "═".repeat(60));
  console.log("VEHICLES  (Staging: 8, Prod: 9 — prod has 1 extra 'Sedan')");
  console.log("═".repeat(60));

  const stagingVehicles = await allDocs(staging, "vehicles", { name: 1, vehicleType: 1, category: 1, _id: 1 });
  const prodVehicles    = await allDocs(prod,    "vehicles", { name: 1, vehicleType: 1, category: 1, _id: 1 });

  const prodVIds    = new Set(prodVehicles.map(v => v._id.toString()));
  const stagingVIds = new Set(stagingVehicles.map(v => v._id.toString()));

  const vOnlyInStaging = stagingVehicles.filter(v => !prodVIds.has(v._id.toString()));
  const vOnlyInProd    = prodVehicles.filter(v => !stagingVIds.has(v._id.toString()));

  if (vOnlyInStaging.length) {
    console.log("🔴 Vehicles in STAGING but NOT in prod:");
    vOnlyInStaging.forEach(v => console.log("  →", JSON.stringify({ name: v.name, vehicleType: v.vehicleType })));
  } else {
    console.log("✅ No vehicles missing from prod.");
  }
  if (vOnlyInProd.length) {
    console.log("ℹ️  Vehicles in PROD but NOT in staging:");
    vOnlyInProd.forEach(v => console.log("  →", JSON.stringify({ name: v.name, vehicleType: v.vehicleType })));
  }

  // ── 5. PRICING ────────────────────────────────────────────────────────
  console.log("\n" + "═".repeat(60));
  console.log("PRICING  (Staging: 17, Prod: 18 — prod has 1 extra)");
  console.log("═".repeat(60));

  const stagingPricing = await allDocs(staging, "pricings");
  const prodPricing    = await allDocs(prod,    "pricings");

  const prodPricingIds    = new Set(prodPricing.map(p => p._id.toString()));
  const stagingPricingIds = new Set(stagingPricing.map(p => p._id.toString()));

  const pOnlyInStaging = stagingPricing.filter(p => !prodPricingIds.has(p._id.toString()));
  const pOnlyInProd    = prodPricing.filter(p => !stagingPricingIds.has(p._id.toString()));

  if (pOnlyInStaging.length) {
    console.log("🔴 Pricing in STAGING but NOT in prod:");
    pOnlyInStaging.forEach(p => console.log("  →", JSON.stringify(p)));
  } else {
    console.log("✅ No pricing missing from prod.");
  }
  if (pOnlyInProd.length) {
    console.log("ℹ️  Pricing in PROD but NOT in staging:");
    pOnlyInProd.forEach(p => console.log("  →", JSON.stringify(p)));
  }

  await prod.close();
  await staging.close();
  process.exit(0);
}

main().catch(err => {
  console.error("❌", err);
  process.exit(1);
});
