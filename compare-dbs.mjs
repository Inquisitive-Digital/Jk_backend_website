/**
 * compare-dbs.mjs
 * Connects to BOTH staging and production MongoDB databases
 * and reports counts + key differences for every collection.
 *
 * Run:  node compare-dbs.mjs
 */

import mongoose from "mongoose";

const PROD_URI    = "mongodb+srv://tech_jk:tech_jk_executive@cluster0.boicoss.mongodb.net/Jk?appName=Cluster0";
const STAGING_URI = "mongodb+srv://tech_jk:tech_jk_executive@cluster0.boicoss.mongodb.net/Jk_staging?appName=Cluster0";

// Collections / Mongoose model names → actual MongoDB collection names
const COLLECTIONS = [
  { label: "Vehicles",        col: "vehicles"        },
  { label: "Fleet",           col: "fleets"          },
  { label: "Pricing",         col: "pricings"        },
  { label: "AirportPricing",  col: "airportpricings" },
  { label: "Airports",        col: "airports"        },
  { label: "CalendarEvents",  col: "calendarevents"  },
  { label: "Blogs",           col: "blogs"           },
  { label: "Services",        col: "services"        },
  { label: "FAQs",            col: "faqs"            },
  { label: "Events",          col: "events"          },
  { label: "Admins",          col: "admins"          },
  { label: "Bookings",        col: "bookings"        },
  { label: "Users",           col: "users"           },
  { label: "Payments",        col: "payments"        },
];

async function getConn(uri, name) {
  const conn = await mongoose.createConnection(uri).asPromise();
  console.log(`✅ Connected to ${name}`);
  return conn;
}

async function countDocs(conn, collectionName) {
  try {
    const col = conn.collection(collectionName);
    return await col.countDocuments();
  } catch {
    return -1; // collection might not exist
  }
}

async function sampleDocs(conn, collectionName, limit = 3) {
  try {
    const col = conn.collection(collectionName);
    return await col.find({}).limit(limit).toArray();
  } catch {
    return [];
  }
}

function pad(str, len) {
  return String(str).padEnd(len);
}

async function main() {
  console.log("\n🔍 Connecting to both databases...\n");

  const [prod, staging] = await Promise.all([
    getConn(PROD_URI,    "PRODUCTION (Jk)"),
    getConn(STAGING_URI, "STAGING    (Jk_staging)"),
  ]);

  console.log("\n" + "═".repeat(70));
  console.log("  COLLECTION COMPARISON — STAGING vs PRODUCTION");
  console.log("═".repeat(70));
  console.log(
    pad("Collection", 20) +
    pad("STAGING", 12) +
    pad("PRODUCTION", 12) +
    "Status"
  );
  console.log("─".repeat(70));

  const results = [];

  for (const { label, col } of COLLECTIONS) {
    const [stagingCount, prodCount] = await Promise.all([
      countDocs(staging, col),
      countDocs(prod, col),
    ]);

    let status;
    if (stagingCount === prodCount) {
      status = "✅ In sync";
    } else if (prodCount === 0 && stagingCount > 0) {
      status = "🔴 MISSING in production — needs seeding";
    } else if (stagingCount > prodCount) {
      status = `⚠️  Staging has ${stagingCount - prodCount} MORE docs`;
    } else if (prodCount > stagingCount) {
      status = `ℹ️  Prod has ${prodCount - stagingCount} more docs (normal — prod has real data)`;
    } else {
      status = "❓ Unknown";
    }

    console.log(
      pad(label, 20) +
      pad(stagingCount === -1 ? "N/A" : stagingCount, 12) +
      pad(prodCount   === -1 ? "N/A" : prodCount, 12) +
      status
    );

    results.push({ label, col, stagingCount, prodCount });
  }

  console.log("─".repeat(70));

  // ── Deep dive: CalendarEvents ─────────────────────────────────────────
  console.log("\n📅 CALENDAR EVENTS — Detail Check");
  console.log("─".repeat(50));
  const stagingCal = await sampleDocs(staging, "calendarevents", 200);
  const prodCal    = await sampleDocs(prod,    "calendarevents", 200);

  const stagingNames = new Set(stagingCal.map(e => `${e.name}|${e.month}|${e.year}`));
  const prodNames    = new Set(prodCal.map(e =>    `${e.name}|${e.month}|${e.year}`));

  const onlyInStaging = [...stagingNames].filter(k => !prodNames.has(k));
  const onlyInProd    = [...prodNames].filter(k => !stagingNames.has(k));

  if (onlyInStaging.length === 0 && onlyInProd.length === 0) {
    console.log("✅ All calendar events are identical between staging and production.");
  } else {
    if (onlyInStaging.length > 0) {
      console.log(`\n🔴 Events in STAGING but NOT in production (${onlyInStaging.length}):`);
      onlyInStaging.forEach(k => console.log("   →", k.replace(/\|/g, " / ")));
    }
    if (onlyInProd.length > 0) {
      console.log(`\nℹ️  Events in PRODUCTION but NOT in staging (${onlyInProd.length}):`);
      onlyInProd.forEach(k => console.log("   →", k.replace(/\|/g, " / ")));
    }
  }

  // ── Deep dive: AirportPricing ─────────────────────────────────────────
  console.log("\n✈️  AIRPORT PRICING — Detail Check");
  console.log("─".repeat(50));
  const stagingAP = await sampleDocs(staging, "airportpricings", 50);
  const prodAP    = await sampleDocs(prod,    "airportpricings", 50);

  const stagingAPNames = stagingAP.map(a => a.airportName || a.name || a._id);
  const prodAPNames    = prodAP.map(a =>    a.airportName || a.name || a._id);

  console.log("Staging airports:", stagingAPNames.length ? stagingAPNames : "(none)");
  console.log("Prod airports   :", prodAPNames.length    ? prodAPNames    : "(none)");

  // ── Deep dive: Pricing ────────────────────────────────────────────────
  console.log("\n💰 PRICING — Detail Check");
  console.log("─".repeat(50));
  const stagingP = await sampleDocs(staging, "pricings", 20);
  const prodP    = await sampleDocs(prod,    "pricings", 20);
  console.log("Staging pricing docs:", stagingP.length);
  console.log("Prod pricing docs   :", prodP.length);
  if (stagingP.length) {
    const sKeys = [...new Set(stagingP.map(p => p.vehicleType || p.type || "(unknown)"))];
    console.log("Staging vehicle types:", sKeys);
  }
  if (prodP.length) {
    const pKeys = [...new Set(prodP.map(p => p.vehicleType || p.type || "(unknown)"))];
    console.log("Prod vehicle types   :", pKeys);
  }

  // ── Deep dive: Vehicles ────────────────────────────────────────────────
  console.log("\n🚗 VEHICLES — Detail Check");
  console.log("─".repeat(50));
  const stagingV = await sampleDocs(staging, "vehicles", 20);
  const prodV    = await sampleDocs(prod,    "vehicles", 20);
  const stagingVNames = stagingV.map(v => v.name || v.vehicleType || v._id);
  const prodVNames    = prodV.map(v =>    v.name || v.vehicleType || v._id);
  console.log("Staging vehicles:", stagingVNames.length ? stagingVNames : "(none)");
  console.log("Prod vehicles   :", prodVNames.length    ? prodVNames    : "(none)");

  // ── Deep dive: Services ────────────────────────────────────────────────
  console.log("\n🛎  SERVICES — Detail Check");
  console.log("─".repeat(50));
  const stagingS = await sampleDocs(staging, "services", 20);
  const prodS    = await sampleDocs(prod,    "services", 20);
  console.log("Staging services:", stagingS.map(s => s.name || s.title || s._id));
  console.log("Prod services   :", prodS.map(s =>    s.name || s.title || s._id));

  // ── Deep dive: FAQs ────────────────────────────────────────────────────
  console.log("\n❓ FAQs — Detail Check");
  console.log("─".repeat(50));
  const stagingF = await sampleDocs(staging, "faqs", 50);
  const prodF    = await sampleDocs(prod,    "faqs", 50);
  console.log(`Staging FAQs: ${stagingF.length}`);
  console.log(`Prod FAQs   : ${prodF.length}`);

  console.log("\n" + "═".repeat(70));
  console.log("✅ Comparison complete. Closing connections...");

  await prod.close();
  await staging.close();
  process.exit(0);
}

main().catch(err => {
  console.error("❌ Error:", err);
  process.exit(1);
});
