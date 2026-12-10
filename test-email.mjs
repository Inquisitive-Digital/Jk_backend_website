import nodemailer from "nodemailer";
import { config } from "dotenv";
config();

const user = process.env.EMAIL_USER;
const pass = process.env.EMAIL_PASSWORD;

console.log("EMAIL_USER    :", user);
console.log("EMAIL_PASSWORD:", pass ? `"${pass}" (${pass.replace(/\s/g,"").length} chars stripped)` : "NOT SET");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user, pass },
});

try {
  await transporter.verify();
  console.log("\n✅ SMTP auth PASSED — credentials are correct!");
  console.log("   Emails will now send successfully.\n");
} catch (err) {
  console.log("\n❌ SMTP auth FAILED:", err.message);
  if (err.responseCode === 535) {
    console.log("\n   Possible causes:");
    console.log("   1. App Password was revoked or is wrong");
    console.log("   2. 2FA is not enabled on this Google account");
    console.log("   3. The App Password belongs to a different Google account");
    console.log("\n   Fix: Go to myaccount.google.com/apppasswords and regenerate");
  }
}
