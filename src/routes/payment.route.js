import express from "express";
import {
    getCurrencyQuotes,
    createPaymentIntent,
    getPaymentStatus,
} from "../controllers/paymentController.js";

const router = express.Router();

// Get live currency quotes for a given GBP amount (used by CurrencySelector)
router.get("/quotes", getCurrencyQuotes);

// Create payment intent in the customer's chosen currency
router.post("/create-intent", createPaymentIntent);

// Get payment status
router.get("/status/:paymentIntentId", getPaymentStatus);

export default router;
