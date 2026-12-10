
const express = require("express");
const cors = require("cors");
const Razorpay = require("razorpay");
const crypto = require("crypto");
require("dotenv").config();

const app = express();

const PORT = process.env.PORT || 3000;
const TICKET_PRICE = 499;
const EVENT_NAME = "Lunara's Jam Night";
const EVENT_DATE = "2026-12-26";
const EVENT_TIME = "6 PM onwards";
const EVENT_VENUE = "Exotica, Magunta Layout, Nellore";
const EARLY_BIRD_CODE = "JAM10";
const EARLY_BIRD_LIMIT = 20;
const EARLY_BIRD_RATE = 0.10;
const ADMIN_SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const ADMIN_LOGIN_MAX_FAILURES = 8;
const ADMIN_LOGIN_LOCK_MS = 15 * 60 * 1000;
const adminLoginAttempts = new Map();

// Required environment variables
const requiredEnv = [
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
    "APPS_SCRIPT_URL",
    "APPS_SCRIPT_TOKEN"
];

for (const key of requiredEnv) {
    if (!process.env[key]) {
        console.error(`Missing environment variable: ${key}`);
        process.exit(1);
    }
}

// Request logging
app.use((req, res, next) => {
    const startTime = Date.now();

    console.log(
        `[REQUEST] ${new Date().toISOString()} ${req.method} ${req.path}`
    );

    res.on("finish", () => {
        console.log(
            `[RESPONSE] ${req.method} ${req.path} | ${res.statusCode} | ${Date.now() - startTime}ms`
        );
    });

    next();
});

// CORS
app.use(cors({
    origin: [
        "https://angelinamoses.github.io",
        "http://localhost:5500"
    ],
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

// Razorpay
const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
});

// Verify a hexadecimal HMAC signature safely
function verifyHexSignature(receivedSignature, expectedSignature) {
    if (
        typeof receivedSignature !== "string" ||
        !/^[a-f0-9]{64}$/i.test(receivedSignature)
    ) {
        return false;
    }

    const received = Buffer.from(receivedSignature, "hex");
    const expected = Buffer.from(expectedSignature, "hex");

    return (
        received.length === expected.length &&
        crypto.timingSafeEqual(received, expected)
    );
}

// Call the trusted Google Apps Script endpoint.
async function appsScriptRequest(payload) {
    const response = await fetch(process.env.APPS_SCRIPT_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
            ...payload,
            apiToken: process.env.APPS_SCRIPT_TOKEN
        })
    });

    const responseText = await response.text();
    let result;

    try {
        result = JSON.parse(responseText);
    } catch {
        throw new Error(`Apps Script returned an invalid response (HTTP ${response.status}).`);
    }

    if (!response.ok) {
        throw new Error(result.message || `Apps Script HTTP ${response.status}`);
    }

    return result;
}

// Fetch and validate a captured Razorpay payment.
// This function is shared by Checkout and the webhook.
async function getVerifiedBooking(orderId, paymentId) {
    const [order, payment] = await Promise.all([
        razorpay.orders.fetch(orderId),
        razorpay.payments.fetch(paymentId)
    ]);

    console.log("[PAYMENT] Transaction checked:", {
        orderId: order.id,
        paymentId: payment.id,
        orderStatus: order.status,
        paymentStatus: payment.status
    });

    if (
        payment.order_id !== order.id ||
        payment.status !== "captured" ||
        payment.amount !== order.amount ||
        payment.currency !== order.currency ||
        order.status !== "paid"
    ) {
        throw new Error("Razorpay payment/order validation failed.");
    }

    const notes = order.notes || {};
    if (notes.event !== EVENT_NAME) return null;

    const quantity = Number(notes.quantity);
    const couponCode = String(notes.couponCode || "").trim().toUpperCase();
    const reservationId = String(notes.reservationId || "");

    if (couponCode && couponCode !== EARLY_BIRD_CODE) {
        throw new Error("Invalid early-bird coupon.");
    }
    if (couponCode === EARLY_BIRD_CODE && !reservationId) {
        throw new Error("Early-bird reservation reference is missing.");
    }
    if (!couponCode && reservationId) {
        throw new Error("Unexpected early-bird reservation reference.");
    }

    const subtotalPaise = TICKET_PRICE * quantity * 100;
    const discountPaise = couponCode === EARLY_BIRD_CODE
        ? Math.round(subtotalPaise * EARLY_BIRD_RATE)
        : 0;
    const expectedAmountPaise = subtotalPaise - discountPaise;

    if (
        !order.receipt ||
        !notes.name ||
        !notes.email ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notes.email) ||
        !/^\d{10}$/.test(notes.phone || "") ||
        !["Family", "Friends"].includes(String(notes.partyType || "")) ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 5 ||
        order.amount !== expectedAmountPaise ||
        order.currency !== "INR"
    ) {
        throw new Error("Registration details or early-bird pricing could not be validated.");
    }

    return {
        bookingId: order.receipt,
        orderId: order.id,
        name: notes.name,
        email: notes.email,
        phone: notes.phone,
        partyType: notes.partyType,
        quantity,
        couponCode,
        reservationId,
        subtotal: subtotalPaise / 100,
        discountAmount: discountPaise / 100,
        amount: order.amount / 100,
        paymentId: payment.id,
        paymentStatus: "PAID"
    };
}

// Record booking in Google Sheets through Apps Script
async function recordBookingInSheet(booking) {
    console.log("[SHEETS] Sending booking:", booking.bookingId);

    const result = await appsScriptRequest({
        action: "recordBooking",
        booking
    });

    if (result.success !== true) {
        throw new Error(`Apps Script rejected booking: ${result.message || "unknown error"}`);
    }

    console.log("[SHEETS] Booking recorded:", booking.bookingId);

    return result;
}

// IMPORTANT: Webhook route must be BEFORE express.json().
// Razorpay signature verification requires the original raw body.
app.post(
    "/api/razorpay-webhook",
    express.raw({ type: "application/json" }),
    async (req, res) => {
        try {
            const signature = req.get("x-razorpay-signature");

            if (!Buffer.isBuffer(req.body)) {
                return res.status(400).json({
                    received: false,
                    message: "Invalid webhook body."
                });
            }

            const expectedSignature = crypto
                .createHmac(
                    "sha256",
                    process.env.RAZORPAY_WEBHOOK_SECRET
                )
                .update(req.body)
                .digest("hex");

            if (!verifyHexSignature(signature, expectedSignature)) {
                console.error("[WEBHOOK] Signature verification failed.");

                return res.status(401).json({
                    received: false,
                    message: "Invalid webhook signature."
                });
            }

            // Parse only AFTER validating the raw body.
            const event = JSON.parse(req.body.toString("utf8"));

            console.log("[WEBHOOK] Verified event:", event.event);

            // We subscribe to payment.captured.
            if (event.event !== "payment.captured") {
                return res.status(200).json({
                    received: true,
                    ignored: true
                });
            }

            const payment = event.payload?.payment?.entity;

            if (!payment?.id || !payment?.order_id) {
                return res.status(400).json({
                    received: false,
                    message: "Payment details missing."
                });
            }

            // Verify with Razorpay's API before recording.
            const booking = await getVerifiedBooking(
                payment.order_id,
                payment.id
            );

            if (!booking) {
                return res.status(200).json({
                    received: true,
                    ignored: true
                });
            }

            await recordBookingInSheet(booking);

            console.log(
                "[WEBHOOK] Booking recovery successful:",
                booking.bookingId
            );

            return res.status(200).json({
                received: true,
                bookingRecorded: true
            });

        } catch (error) {
            console.error("[WEBHOOK] Processing failed:", error.message);

            // Non-2xx lets Razorpay retry delivery.
            return res.status(500).json({
                received: false,
                message: "Webhook processing failed."
            });
        }
    }
);

// Parse normal API JSON after the webhook route.
app.use(express.json({ limit: "100kb" }));


// ---------------- ADMIN AUTHENTICATION ----------------
// The static admin page is public, but all analytics data requires a signed server session.
function safeStringEqual(left, right) {
    const a = Buffer.from(String(left || ""));
    const b = Buffer.from(String(right || ""));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createAdminSession() {
    const payload = Buffer.from(JSON.stringify({
        role: "admin",
        expiresAt: Date.now() + ADMIN_SESSION_TTL_MS
    })).toString("base64url");
    const signature = crypto
        .createHmac("sha256", process.env.ADMIN_SESSION_SECRET)
        .update(payload)
        .digest("base64url");
    return payload + "." + signature;
}

function isValidAdminSession(token) {
    if (!process.env.ADMIN_SESSION_SECRET || typeof token !== "string") return false;
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const expected = crypto
        .createHmac("sha256", process.env.ADMIN_SESSION_SECRET)
        .update(parts[0])
        .digest();
    const received = Buffer.from(parts[1], "base64url");

    if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
        return false;
    }

    try {
        const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
        return payload.role === "admin" && Number(payload.expiresAt) > Date.now();
    } catch {
        return false;
    }
}

function requireAdmin(req, res, next) {
    const authorization = req.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";

    if (!isValidAdminSession(token)) {
        return res.status(401).json({
            success: false,
            message: "Admin session expired. Please sign in again."
        });
    }
    next();
}

app.post("/api/admin/login", (req, res) => {
    const configuredPassword = process.env.ADMIN_DASHBOARD_PASSWORD;
    const configuredSecret = process.env.ADMIN_SESSION_SECRET;

    if (!configuredPassword || !configuredSecret || configuredSecret.length < 32) {
        return res.status(503).json({
            success: false,
            message: "Admin access has not been configured on the server."
        });
    }

    const clientKey = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const attempt = adminLoginAttempts.get(clientKey);

    if (attempt?.lockedUntil && attempt.lockedUntil > now) {
        return res.status(429).json({
            success: false,
            message: "Too many unsuccessful attempts. Try again in 15 minutes."
        });
    }

    const suppliedPassword = typeof req.body.password === "string" ? req.body.password : "";
    if (!safeStringEqual(suppliedPassword, configuredPassword)) {
        const sameWindow = Boolean(attempt && attempt.windowStarted > now - ADMIN_LOGIN_LOCK_MS);
        const nextCount = sameWindow ? attempt.count + 1 : 1;
        adminLoginAttempts.set(clientKey, {
            count: nextCount,
            windowStarted: sameWindow ? attempt.windowStarted : now,
            lockedUntil: nextCount >= ADMIN_LOGIN_MAX_FAILURES
                ? now + ADMIN_LOGIN_LOCK_MS
                : 0
        });

        return res.status(nextCount >= ADMIN_LOGIN_MAX_FAILURES ? 429 : 401).json({
            success: false,
            message: nextCount >= ADMIN_LOGIN_MAX_FAILURES
                ? "Too many unsuccessful attempts. Try again in 15 minutes."
                : "Incorrect admin password."
        });
    }

    adminLoginAttempts.delete(clientKey);
    res.setHeader("Cache-Control", "no-store");
    return res.json({
        success: true,
        token: createAdminSession(),
        expiresIn: ADMIN_SESSION_TTL_MS
    });
});

app.get("/api/admin/analytics", requireAdmin, async (req, res) => {
    try {
        const result = await appsScriptRequest({ action: "getAdminAnalytics" });
        if (!result.success || !result.data) {
            throw new Error(result.message || "Analytics data unavailable.");
        }
        res.setHeader("Cache-Control", "no-store");
        return res.json(result.data);
    } catch (error) {
        console.error("[ADMIN] Analytics request failed:", error.message);
        return res.status(502).json({
            success: false,
            message: "Unable to load Jam Night analytics."
        });
    }
});

// Health check
app.get("/", (req, res) => {
    res.send("Lunara Jam Night payment backend is running.");
});

// CREATE ORDER
app.post("/api/create-order", async (req, res) => {
    let reservationId = "";

    try {
        const { name, email, phone, quantity, partyType } = req.body;
        const requestedCoupon = typeof req.body.couponCode === "string"
            ? req.body.couponCode.trim().toUpperCase()
            : "";

        const cleanName = typeof name === "string" ? name.trim() : "";
        const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        const cleanPhone = String(phone || "").replace(/\D/g, "")
            .replace(/^91(?=\d{10}$)/, "")
            .replace(/^0(?=\d{10}$)/, "");
        const cleanQuantity = Number(quantity);

        if (
            !cleanName ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
            !/^[6-9]\d{9}$/.test(cleanPhone) ||
            !["Family", "Friends"].includes(String(partyType || "")) ||
            !Number.isInteger(cleanQuantity) ||
            cleanQuantity < 1 ||
            cleanQuantity > 5
        ) {
            return res.status(400).json({
                success: false,
                message: "Please enter valid registration details."
            });
        }

        if (requestedCoupon && requestedCoupon !== EARLY_BIRD_CODE) {
            return res.status(400).json({
                success: false,
                message: "That early-bird code is not valid."
            });
        }

        const subtotalPaise = TICKET_PRICE * cleanQuantity * 100;
        const discountPaise = requestedCoupon === EARLY_BIRD_CODE
            ? Math.round(subtotalPaise * EARLY_BIRD_RATE)
            : 0;
        const finalAmountPaise = subtotalPaise - discountPaise;

        // Reserve from the first 20 ticket quota before issuing a discounted order.
        if (requestedCoupon === EARLY_BIRD_CODE) {
            const reservation = await appsScriptRequest({
                action: "reserveEarlyBird",
                quantity: cleanQuantity,
                couponCode: EARLY_BIRD_CODE
            });

            if (!reservation.success) {
                return res.status(409).json({
                    success: false,
                    message: reservation.message ||
                        "The first 20 early-bird tickets have been claimed. You can still book at the regular price.",
                    earlyBirdRemaining: Number(reservation.remaining || 0)
                });
            }

            reservationId = reservation.reservationId;
            if (!reservationId) {
                throw new Error("Early-bird reservation could not be created.");
            }
        }

        const order = await razorpay.orders.create({
            amount: finalAmountPaise,
            currency: "INR",
            receipt: `jamnight_${Date.now()}`,
            notes: {
                event: EVENT_NAME,
                eventDate: EVENT_DATE,
                eventTime: EVENT_TIME,
                eventVenue: EVENT_VENUE,
                name: cleanName,
                email: cleanEmail,
                phone: cleanPhone,
                partyType: String(partyType),
                quantity: String(cleanQuantity),
                couponCode: requestedCoupon,
                reservationId,
                subtotal: (subtotalPaise / 100).toFixed(2),
                discountAmount: (discountPaise / 100).toFixed(2)
            }
        });

        if (reservationId) {
            const attached = await appsScriptRequest({
                action: "attachEarlyBirdOrder",
                reservationId,
                orderId: order.id
            });

            if (!attached.success) {
                throw new Error("Could not link the early-bird reservation to the payment order.");
            }
        }

        console.log("[ORDER] Created:", order.id, {
            quantity: cleanQuantity,
            couponCode: requestedCoupon || "NONE",
            earlyBirdReservation: Boolean(reservationId),
            amountPaise: order.amount
        });

        return res.json({
            success: true,
            orderId: order.id,
            keyId: process.env.RAZORPAY_KEY_ID,
            amount: order.amount,
            currency: order.currency,
            couponCode: requestedCoupon,
            reservationId,
            subtotal: subtotalPaise / 100,
            discountAmount: discountPaise / 100
        });

    } catch (error) {
        if (reservationId) {
            try {
                await appsScriptRequest({
                    action: "releaseEarlyBird",
                    reservationId
                });
            } catch (releaseError) {
                console.error("[EARLY BIRD] Reservation release after order error failed:", releaseError.message);
            }
        }

        console.error("[ORDER] Creation failed:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to create payment order. Please try again."
        });
    }
});

// Release an early-bird hold when the customer closes Checkout without completing payment.
app.post("/api/release-early-bird", async (req, res) => {
    try {
        const reservationId = String(req.body.reservationId || "");

        if (!reservationId) {
            return res.status(400).json({
                success: false,
                message: "Reservation reference is required."
            });
        }

        const result = await appsScriptRequest({
            action: "releaseEarlyBird",
            reservationId
        });

        return res.json({
            success: result.success === true,
            message: result.message || "Reservation release processed."
        });
    } catch (error) {
        console.error("[EARLY BIRD] Release failed:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to release early-bird reservation."
        });
    }
});

// CHECKOUT PAYMENT VERIFICATION
app.post("/api/verify-payment", async (req, res) => {
    try {
        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature
        } = req.body;

        if (
            typeof razorpay_order_id !== "string" ||
            typeof razorpay_payment_id !== "string" ||
            typeof razorpay_signature !== "string"
        ) {
            return res.status(400).json({
                verified: false,
                message: "Missing payment verification details."
            });
        }

        const expectedSignature = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        if (!verifyHexSignature(razorpay_signature, expectedSignature)) {
            return res.status(400).json({
                verified: false,
                message: "Payment signature verification failed."
            });
        }

        console.log("[VERIFY] Checkout signature verified.");

        const booking = await getVerifiedBooking(
            razorpay_order_id,
            razorpay_payment_id
        );

        if (!booking) {
            return res.status(400).json({
                verified: false,
                message: "This payment does not belong to this event."
            });
        }

        await recordBookingInSheet(booking);

        return res.json({
            verified: true,
            bookingConfirmed: true
        });

    } catch (error) {
        console.error("[VERIFY] Failed:", error.message);

        return res.status(502).json({
            verified: false,
            bookingConfirmed: false,
            message: "Payment received or verification pending. Please do not pay again."
        });
    }
});

// Handle unexpected errors
app.use((error, req, res, next) => {
    console.error("[SERVER] Unexpected error:", error.message);

    if (res.headersSent) {
        return next(error);
    }

    return res.status(error.status || 500).json({
        success: false,
        message: "An unexpected server error occurred."
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`Lunara backend running on port ${PORT}`);
});
