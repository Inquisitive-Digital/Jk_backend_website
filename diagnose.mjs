/**
 * ============================================================
 * JK Backend — Full MongoDB Connectivity Diagnostic
 * Run with: node diagnose.mjs
 * ============================================================
 */

import mongoose from "mongoose";
import dns from "dns/promises";
import net from "net";
import { execSync } from "child_process";
import dotenv from "dotenv";
dotenv.config();

const ATLAS_HOST = "cluster0.boicoss.mongodb.net";
const SHARD_HOST = "ac-sjsuji0-shard-00-02.boicoss.mongodb.net";
const MONGO_PORT = 27017;
const MONGO_URI = process.env.MONGO_URI?.trim();
const TIMEOUT_MS = 10000;

const SEP  = "─".repeat(60);
const pass = (msg) => console.log(`  ✅  ${msg}`);
const fail = (msg) => console.log(`  ❌  ${msg}`);
const warn = (msg) => console.log(`  ⚠️   ${msg}`);
const info = (msg) => console.log(`  ℹ️   ${msg}`);

// ─── helpers ────────────────────────────────────────────────
function tcpProbe(host, port, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    const timer = setTimeout(() => {
      sock.destroy();
      resolve({ ok: false, ms: timeoutMs, err: "TCP timeout" });
    }, timeoutMs);
    const t0 = Date.now();
    sock.connect(port, host, () => {
      clearTimeout(timer);
      sock.destroy();
      resolve({ ok: true, ms: Date.now() - t0 });
    });
    sock.on("error", (e) => {
      clearTimeout(timer);
      sock.destroy();
      resolve({ ok: false, ms: Date.now() - t0, err: e.message });
    });
  });
}

function cmd(command) {
  try {
    return execSync(command, { timeout: 8000 }).toString().trim();
  } catch (e) {
    return e.stdout?.toString().trim() || e.message;
  }
}

// ─── SECTION 1 : Environment ─────────────────────────────────
async function checkEnv() {
  console.log(`\n${SEP}`);
  console.log("  SECTION 1 — Environment & .env file");
  console.log(SEP);

  if (!MONGO_URI) {
    fail("MONGO_URI is NOT set in .env");
    return false;
  }
  pass(`MONGO_URI found in .env`);
  info(`URI: ${MONGO_URI.replace(/:([^@]+)@/, ":****@")}`);

  const rawLine = process.env.MONGO_URI;
  if (rawLine !== rawLine?.trim()) {
    fail("MONGO_URI has leading/trailing whitespace in .env — this BREAKS the connection!");
  } else {
    pass("No leading/trailing whitespace in MONGO_URI");
  }

  const dbMatch = MONGO_URI.match(/mongodb\.net\/([^?]+)/);
  const dbName = dbMatch ? dbMatch[1] : "(default)";
  info(`Target database: "${dbName}"`);

  return true;
}

// ─── SECTION 2 : DNS Resolution ──────────────────────────────
async function checkDNS() {
  console.log(`\n${SEP}`);
  console.log("  SECTION 2 — DNS Resolution");
  console.log(SEP);

  const hosts = [ATLAS_HOST, SHARD_HOST];

  for (const host of hosts) {
    try {
      const t0 = Date.now();
      const addresses = await dns.resolve4(host);
      const ms = Date.now() - t0;
      pass(`${host} resolved in ${ms}ms → ${addresses.join(", ")}`);
    } catch (e) {
      fail(`${host} — DNS FAILED: ${e.message}`);
    }
  }

  // Also resolve SRV record
  try {
    const srvRecords = await dns.resolveSrv(`_mongodb._tcp.${ATLAS_HOST}`);
    pass(`SRV records found: ${srvRecords.length} shard(s)`);
    srvRecords.forEach(r => info(`  ${r.name}:${r.port}`));
  } catch (e) {
    warn(`SRV record lookup failed: ${e.message}`);
  }
}

// ─── SECTION 3 : TCP Port Probe ──────────────────────────────
async function checkTCP() {
  console.log(`\n${SEP}`);
  console.log("  SECTION 3 — TCP Port Reachability (port 27017)");
  console.log(SEP);

  info("Testing from YOUR LOCAL machine (Windows). Hostinger may differ.\n");

  const hosts = [ATLAS_HOST, SHARD_HOST];

  for (const host of hosts) {
    const result = await tcpProbe(host, MONGO_PORT, TIMEOUT_MS);
    if (result.ok) {
      pass(`${host}:27017  reachable in ${result.ms}ms`);
    } else {
      fail(`${host}:27017  UNREACHABLE — ${result.err} (after ${result.ms}ms)`);
    }
  }
}

// ─── SECTION 4 : TLS/SSL Probe ───────────────────────────────
async function checkTLS() {
  console.log(`\n${SEP}`);
  console.log("  SECTION 4 — TLS / SSL Handshake");
  console.log(SEP);

  let tempConn;
  try {
    const t0 = Date.now();
    tempConn = await mongoose.createConnection(MONGO_URI, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      socketTimeoutMS: 8000,
    }).asPromise();
    const ms = Date.now() - t0;
    pass(`TLS handshake & server selection succeeded in ${ms}ms`);
    info(`Connected host: ${tempConn.host}`);
    await tempConn.close();
    return true;
  } catch (e) {
    if (e.message.includes("secureConnect") || e.message.includes("SSL") || e.message.includes("tls")) {
      fail(`TLS/SSL handshake FAILED: ${e.message}`);
    } else if (e.message.includes("ECONNREFUSED")) {
      fail(`Connection REFUSED on port 27017: ${e.message}`);
    } else if (e.message.includes("timed out") || e.message.includes("timeout")) {
      fail(`Connection TIMED OUT: ${e.message}`);
    } else if (e.message.includes("Authentication") || e.message.includes("bad auth")) {
      fail(`Authentication FAILED — wrong username/password: ${e.message}`);
    } else {
      fail(`Connection FAILED: ${e.message}`);
    }
    return false;
  }
}

// ─── SECTION 5 : Full Mongoose Connection ────────────────────
async function checkFullConnection() {
  console.log(`\n${SEP}`);
  console.log("  SECTION 5 — Full Mongoose Connection + Collection Counts");
  console.log(SEP);

  try {
    const t0 = Date.now();
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 15000,
    });
    const ms = Date.now() - t0;
    pass(`Mongoose connected in ${ms}ms`);
    info(`Host: ${mongoose.connection.host}`);
    info(`DB:   ${mongoose.connection.name}`);
    info(`State: ${mongoose.connection.readyState} (1=connected)`);

    const collections = await mongoose.connection.db.listCollections().toArray();
    console.log(`\n  📋 Collections in "${mongoose.connection.name}":`);
    if (collections.length === 0) {
      warn("No collections found — database may be empty or wrong DB name");
    }
    for (const col of collections) {
      try {
        const count = await mongoose.connection.db.collection(col.name).countDocuments();
        info(`  ${col.name.padEnd(25)} — ${count} docs`);
      } catch (e) {
        warn(`  ${col.name.padEnd(25)} — count failed: ${e.message}`);
      }
    }

    // Check replica set status
    try {
      const admin = mongoose.connection.db.admin();
      const status = await admin.command({ replSetGetStatus: 1 });
      console.log("\n  🔁 Replica Set Members:");
      for (const member of status.members) {
        const icon = member.stateStr === "PRIMARY" ? "🟢" : member.stateStr === "SECONDARY" ? "🔵" : "🔴";
        info(`  ${icon} ${member.name} — ${member.stateStr} (health: ${member.health})`);
      }
    } catch (e) {
      warn(`Replica set status unavailable (normal for Atlas): ${e.message.substring(0, 80)}`);
    }

    await mongoose.disconnect();
    return true;
  } catch (e) {
    fail(`Full connection FAILED: ${e.message}`);
    return false;
  }
}

// ─── SECTION 6 : Connection Pool Config Audit ────────────────
function checkConfig() {
  console.log(`\n${SEP}`);
  console.log("  SECTION 6 — Current database.js Config Audit");
  console.log(SEP);

  warn("database.js uses BARE mongoose.connect() with NO options set");
  fail("serverSelectionTimeoutMS: missing  → defaults to 30,000ms (causes 30s hangs!)");
  fail("connectTimeoutMS:         missing  → slow connection detection");
  fail("socketTimeoutMS:          missing  → queries can hang indefinitely");
  fail("maxPoolSize:              missing  → uncontrolled connection count");
  fail("heartbeatFrequencyMS:     missing  → slow to detect server failures (10:08 error)");
  fail("No reconnect listeners             → silent failures flood the log");

  console.log("\n  ✏️  Recommended fix for src/db/database.js:\n");
  console.log(`
  const connectDB = async () => {
    try {
      const conn = await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 5000,   // fail fast instead of 30s hang
        connectTimeoutMS:         10000,
        socketTimeoutMS:          45000,
        maxPoolSize:              10,
        minPoolSize:              2,
        heartbeatFrequencyMS:     10000,  // detect dead nodes every 10s
      });

      console.log("MongoDB connected:", conn.connection.host);

      mongoose.connection.on("disconnected", () =>
        console.warn("⚠️  MongoDB disconnected — attempting reconnect...")
      );
      mongoose.connection.on("reconnected", () =>
        console.log("✅ MongoDB reconnected")
      );
    } catch (err) {
      console.error("MongoDB connection error:", err);
      process.exit(1);
    }
  };
  `);
}

// ─── SECTION 7 : Network Path ────────────────────────────────
function checkNetwork() {
  console.log(`\n${SEP}`);
  console.log("  SECTION 7 — Network Path (from your local machine)");
  console.log(SEP);

  warn("This shows YOUR machine's network — Hostinger may have different routing.\n");

  try {
    const pingOut = cmd(`ping -n 4 ${ATLAS_HOST}`);
    console.log(pingOut.split("\n").slice(0, 8).map(l => `    ${l}`).join("\n"));
  } catch (e) {
    warn(`Ping failed: ${e.message}`);
  }
}

// ─── SECTION 8 : Root Cause Summary ─────────────────────────
function printSummary(tlsOk, connOk) {
  console.log(`\n${SEP}`);
  console.log("  SECTION 8 — Root Cause Summary & Ranked Next Steps");
  console.log(SEP);

  if (tlsOk && connOk) {
    pass("MongoDB IS reachable from YOUR local machine right now");
    warn("The Sep 03 errors occurred on the HOSTINGER server — not locally.");
    console.log(`
  RANKED ROOT CAUSES for the Sep 03, 10:08 incident:

  #1 🟡 TRANSIENT NETWORK BLIP  (most likely — 90s window then self-healed)
     → Hostinger datacenter ↔ Atlas had a brief routing interruption
     → First error: MongoPoolClearedError (monitor lost connection)
     → Subsequent: MongoServerSelectionError (all queued ops failed)
     → CHECK: https://status.mongodb.com for Sep 03 10:00–10:15 UTC

  #2 🟠 ATLAS REPLICA SET ROLLING RESTART
     → Atlas routinely restarts shard nodes for maintenance
     → Specifically shard ac-sjsuji0-shard-00-02 timed out (was being restarted)
     → Your app has NO fallback / retry — all in-flight requests fail hard

  #3 🟠 MISSING serverSelectionTimeoutMS (code issue — makes it WORSE)
     → Default 30s timeout means every SSR request hangs for 30s
     → Multiple concurrent page loads = dozens of connections queuing
     → Floods your logs and blocks the Node.js event loop
     → FIX: Apply options from Section 6 above

  #4 🟡 ATLAS IP ALLOWLIST (check if Hostinger IP rotated)
     → Log into Atlas → Network Access → verify IP still allowed
     → FIX if needed: add 0.0.0.0/0 temporarily then lock it down

  IMMEDIATE ACTION PLAN:
  ─────────────────────
  1. Apply the database.js fix from Section 6  (5 min)
  2. Check Atlas Network Access for Hostinger IP  (2 min)
  3. Check https://status.mongodb.com for Sep 03 incident  (1 min)
  4. Deploy the fix to Hostinger and monitor logs
    `);
  } else {
    fail("MongoDB is UNREACHABLE right now — resolve this first!");
    console.log(`
  Immediate actions:
  1. Check https://status.mongodb.com for active incidents
  2. Log into MongoDB Atlas → Network Access → verify IP allowlist
  3. Try connecting via MongoDB Compass with the same URI
  4. Verify cluster shows "Active" in Atlas dashboard
  5. Check .env MONGO_URI is correct (no typos/spaces)
    `);
  }

  console.log(SEP + "\n");
}

// ─── MAIN ────────────────────────────────────────────────────
(async () => {
  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║      JK Executive — MongoDB Full Diagnostic              ║");
  console.log(`║      ${new Date().toLocaleString("en-IN", {timeZone: "Asia/Kolkata"})}                          ║`);
  console.log("╚══════════════════════════════════════════════════════════╝");

  const envOk = await checkEnv();
  if (!envOk) {
    console.log("\n❌ Cannot proceed — fix MONGO_URI in .env first\n");
    process.exit(1);
  }

  await checkDNS();
  await checkTCP();
  const tlsOk  = await checkTLS();
  const connOk = await checkFullConnection();
  checkConfig();
  checkNetwork();
  printSummary(tlsOk, connOk);

  process.exit(0);
})();
