import mongoose from "mongoose";

const MONGO_URI =
  "mongodb+srv://tech_jk:tech_jk_executive@cluster0.boicoss.mongodb.net/?appName=Cluster0";

console.log("⏳ Connecting to MongoDB...\n");

mongoose
  .connect(MONGO_URI, { serverSelectionTimeoutMS: 8000 })
  .then(async () => {
    console.log("✅ Connected to:", mongoose.connection.host);

    // List all databases first
    const adminDb = mongoose.connection.db.admin();
    const { databases } = await adminDb.listDatabases();

    console.log("\n📦 DATABASES FOUND:");
    console.log("─".repeat(40));
    for (const db of databases) {
      console.log(`  🗄️  ${db.name}  (${(db.sizeOnDisk / 1024).toFixed(1)} KB)`);
    }

    // Now list collections in each non-system DB
    console.log("\n📋 COLLECTIONS PER DATABASE:");
    console.log("─".repeat(40));

    for (const db of databases) {
      if (["admin", "local", "config"].includes(db.name)) continue;

      const dbConn = mongoose.connection.client.db(db.name);
      const collections = await dbConn.listCollections().toArray();

      console.log(`\n  🗄️  Database: "${db.name}"`);
      if (collections.length === 0) {
        console.log("     (no collections)");
      } else {
        for (const col of collections) {
          const count = await dbConn.collection(col.name).countDocuments();
          console.log(`     📁 ${col.name.padEnd(25)} — ${count} document(s)`);
        }
      }
    }

    console.log("\n" + "─".repeat(40));
    console.log("✅ Done!\n");
    mongoose.disconnect();
  })
  .catch((err) => {
    console.error("❌ Connection FAILED:", err.message);
    process.exit(1);
  });
