import Stripe from "stripe";

//  payments from these origins will use test keys
const TEST_MODE_ORIGINS = [
    "http://localhost",
    "http://127.0.0.1",
    "https://localhost",
    "https://127.0.0.1",
    "https://jk-frontend-nine.vercel.app",
    "https://dev.jkexecutivechauffeurs.com",
    "https://www.dev.jkexecutivechauffeurs.com"
];

// Check if an origin should use test mode
const isTestModeOrigin = (origin) => {
    if (!origin) return false;
    return TEST_MODE_ORIGINS.some(testOrigin =>
        origin.startsWith(testOrigin)
    );
};

// Get Stripe instance based on mode
const getStripe = (isTestMode) => {
    const secretKey = isTestMode
        ? process.env.STRIPE_SECRET_TEST_KEY
        : process.env.STRIPE_SECRET_LIVE_KEY;

    if (!secretKey) {
        throw new Error(`${isTestMode ? 'STRIPE_SECRET_TEST_KEY' : 'STRIPE_SECRET_LIVE_KEY'} is not configured in .env file`);
    }

    return new Stripe(secretKey);
};

// ─── Multi-Currency FX Engine (Base: GBP) ───────────────────────────────────

// Hardcoded fallback rates (GBP = 1)
const DEFAULT_RATES = {
    gbp: { rate: 1,      symbol: "£",   code: "GBP" },
    usd: { rate: 1.2710, symbol: "$",   code: "USD" },
    eur: { rate: 1.1820, symbol: "€",   code: "EUR" },
    aed: { rate: 4.6700, symbol: "AED", code: "AED" },
};

let cachedRates  = { ...DEFAULT_RATES };
let lastRatesFetch = 0;

// Fetch live rates from open.er-api.com with 1-hour cache (no API key needed)
const getRates = async () => {
    const now = Date.now();
    if (now - lastRatesFetch < 3_600_000) return cachedRates; // use cache if < 1 hr old
    try {
        const res  = await fetch("https://open.er-api.com/v6/latest/GBP");
        const data = await res.json();
        if (data?.result === "success" && data?.rates) {
            cachedRates = {
                gbp: { rate: 1,                  symbol: "£",   code: "GBP" },
                usd: { rate: data.rates.USD || DEFAULT_RATES.usd.rate, symbol: "$",   code: "USD" },
                eur: { rate: data.rates.EUR || DEFAULT_RATES.eur.rate, symbol: "€",   code: "EUR" },
                aed: { rate: data.rates.AED || DEFAULT_RATES.aed.rate, symbol: "AED", code: "AED" },
            };
            lastRatesFetch = now;
            console.log("FX rates refreshed:", JSON.stringify(cachedRates));
        }
    } catch (err) {
        console.warn("FX rate fetch failed - using cached/fallback rates:", err.message);
    }
    return cachedRates;
};

// Convert a GBP amount to any supported currency
const convertAmount = async (gbpAmount, targetCurrency = "gbp") => {
    const rates = await getRates();
    const tgt   = (targetCurrency || "gbp").toLowerCase();
    const info  = rates[tgt] || rates.gbp;
    return {
        currency: tgt,
        amount:   +(gbpAmount * info.rate).toFixed(2),
        rate:     info.rate,
        symbol:   info.symbol,
        code:     info.code,
    };
};

// ─── GET /api/payments/quotes ──────────────────────────────────────────────
// Returns live converted amounts for all supported currencies given a GBP base
export const getCurrencyQuotes = async (req, res) => {
    try {
        const gbpAmount = parseFloat(req.query.amount);
        if (!gbpAmount || gbpAmount <= 0) {
            return res.status(400).json({ success: false, error: "Invalid amount" });
        }

        const rates = await getRates();
        const quotes = {};
        for (const [code, info] of Object.entries(rates)) {
            quotes[code] = {
                currency: code,
                amount:   +(gbpAmount * info.rate).toFixed(2),
                rate:     info.rate,
                symbol:   info.symbol,
                code:     info.code,
            };
        }

        res.status(200).json({ success: true, quotes });
    } catch (err) {
        console.error("Error in getCurrencyQuotes:", err);
        res.status(500).json({ success: false, error: err.message });
    }
};

// ─── POST /api/payments/create-intent ─────────────────────────────────────
export const createPaymentIntent = async (req, res) => {
    try {
        const {
            amount,
            currency = "gbp",        // presentment currency chosen by customer
            presentmentCurrency,
            bookingData,
            bookingId,
            origin,
        } = req.body;

        if (!amount || amount <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment amount",
            });
        }

        // Determine test/live mode from request origin
        const isTestMode = isTestModeOrigin(origin);
        const stripe     = getStripe(isTestMode);

        console.log(`Payment mode: ${isTestMode ? "TEST" : "LIVE"} | Origin: ${origin}`);

        // Extract nested booking data
        const selectedVehicle  = bookingData?.selectedVehicle  || {};
        const passengerDetails = bookingData?.passengerDetails || {};
        const pricing          = selectedVehicle?.pricing      || {};

        // Child seat surcharge (still in base GBP)
        const numberOfChildren = passengerDetails?.numberOfChildren    || 0;
        const childSeatPrice   = pricing?.additionalCharges?.childSeatPrice || 0;
        const childSeatCharge  = numberOfChildren * childSeatPrice;

        let gbpTotal = amount;
        if (childSeatCharge > 0) {
            gbpTotal = amount + childSeatCharge;
            console.log(`Child seat: ${numberOfChildren} x £${childSeatPrice} = £${childSeatCharge}`);
            console.log(`Total: £${amount} + £${childSeatCharge} = £${gbpTotal}`);
        }

        // Convert GBP → customer's chosen currency
        const targetCurrency = (currency || presentmentCurrency || "gbp").toLowerCase();
        const conversion     = await convertAmount(gbpTotal, targetCurrency);
        const chargeCurrency = conversion.currency;
        const chargeAmount   = conversion.amount;

        console.log(
            `Stripe intent: ${chargeCurrency.toUpperCase()} ${chargeAmount}` +
            ` (from £${gbpTotal} @ rate ${conversion.rate})`
        );

        // Stripe Customer - create or update
        const customerName  = `${passengerDetails.firstName || ""} ${passengerDetails.lastName || ""}`.trim();
        const customerEmail = passengerDetails.email || "";
        const customerPhone = `${passengerDetails.countryCode || ""}${passengerDetails.phone || ""}`.trim();

        let customer = null;
        if (customerEmail) {
            try {
                const countryCodeMap = {
                    "+44": "GB", "+1": "US", "+91": "IN", "+33": "FR", "+49": "DE",
                    "+39": "IT", "+34": "ES", "+31": "NL", "+353": "IE", "+61": "AU",
                    "+971": "AE", "+966": "SA", "+86": "CN", "+81": "JP", "+82": "KR",
                    "+65": "SG", "+92": "PK", "+880": "BD", "+27": "ZA", "+234": "NG",
                };
                const customerCountry = countryCodeMap[passengerDetails.countryCode] || "GB";

                const existing = await stripe.customers.list({ email: customerEmail, limit: 1 });
                const customerData = {
                    name:    customerName,
                    phone:   customerPhone,
                    address: {
                        country: customerCountry,
                        city:    "",
                        line1:   bookingData?.pickup?.address || bookingData?.pickup || "",
                    },
                    metadata: {
                        firstName:            passengerDetails.firstName        || "",
                        lastName:             passengerDetails.lastName         || "",
                        numberOfPassengers:   String(passengerDetails.numberOfPassengers || 1),
                        numberOfChildren:     String(numberOfChildren             || 0),
                        numberOfSuitcases:    String(passengerDetails.numberOfSuitcases  || 0),
                    },
                };

                customer =
                    existing.data.length > 0
                        ? await stripe.customers.update(existing.data[0].id, customerData)
                        : await stripe.customers.create({ email: customerEmail, ...customerData });
            } catch (err) {
                console.error("Error creating/updating Stripe customer:", err);
                // Non-fatal - payment still proceeds without a customer record
            }
        }

        // Metadata (audit trail - included in Stripe dashboard)
        const metadata = {
            customer_name:    customerName,
            customer_email:   customerEmail,
            customer_phone:   customerPhone,
            site:             "uk",
            charge_currency:  chargeCurrency.toUpperCase(),
            charge_amount:    String(chargeAmount),
            gbp_amount:       String(gbpTotal),
            exchange_rate:    String(conversion.rate),
            ...(bookingId && { booking_id: String(bookingId) }),
        };
        // Strip empty fields so Stripe dashboard stays clean
        Object.keys(metadata).forEach((k) => { if (!metadata[k]) delete metadata[k]; });

        // Build PaymentIntent options
        const paymentIntentOptions = {
            amount:   Math.round(chargeAmount * 100), // smallest currency unit
            currency: chargeCurrency,
            automatic_payment_methods: { enabled: true },
            metadata,
            description:    `Booking: ${bookingData?.pickup?.address || bookingData?.pickup || "Pickup"} → ${bookingData?.dropoff?.address || bookingData?.dropoff || "Dropoff"}`,
            receipt_email:  customerEmail || undefined,
        };

        if (customer) paymentIntentOptions.customer = customer.id;

        // Enforce 3DS in LIVE mode for compliance
        if (!isTestMode) {
            paymentIntentOptions.payment_method_options = {
                card: { request_three_d_secure: "any" },
            };
        }

        const paymentIntent = await stripe.paymentIntents.create(paymentIntentOptions);

        res.status(200).json({
            success:         true,
            clientSecret:    paymentIntent.client_secret,
            paymentIntentId: paymentIntent.id,
            isTestMode,
            currency:        chargeCurrency,
            amount:          chargeAmount,
            gbpAmount:       gbpTotal,
            symbol:          conversion.symbol,
            exchangeRate:    conversion.rate,
        });
    } catch (error) {
        console.error("Error creating payment intent:", error);
        res.status(500).json({
            success: false,
            message: "Failed to create payment intent",
            error:   error.message,
        });
    }
};

// ─── GET /api/payments/status/:paymentIntentId ──────────────────────────────
export const getPaymentStatus = async (req, res) => {
    try {
        const { paymentIntentId } = req.params;
        const { origin }          = req.query;

        const isTestMode = isTestModeOrigin(origin);
        const stripe     = getStripe(isTestMode);

        const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

        res.status(200).json({
            success:    true,
            status:     paymentIntent.status,
            amount:     paymentIntent.amount / 100,
            currency:   paymentIntent.currency,
            isTestMode,
        });
    } catch (error) {
        console.error("Error getting payment status:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get payment status",
            error:   error.message,
        });
    }
};
