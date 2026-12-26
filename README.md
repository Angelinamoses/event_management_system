<div align="center">

# 🎟️ Event Management System

**A full-stack ticketing and registration platform for live events** — online booking, Razorpay payments verified server-side, early-bird reservations, an admin analytics dashboard, and post-event feedback.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![Razorpay](https://img.shields.io/badge/Payments-Razorpay-0C2451?logo=razorpay&logoColor=white)](https://razorpay.com/)
[![Google Apps Script](https://img.shields.io/badge/Google%20Apps%20Script-4285F4?logo=google&logoColor=white)](https://developers.google.com/apps-script)
[![Deployed on GitHub Pages](https://img.shields.io/badge/Frontend-GitHub%20Pages-222222?logo=github&logoColor=white)](https://pages.github.com/)

**[Live site →](https://angelinamoses.github.io/event_management_system/)**

</div>

---

## 📖 Overview

This project started as a simple registration form for a single live-music night and grew over several events into a small production system: a static frontend on GitHub Pages, a Node.js/Express payment backend, and Google Sheets (through Google Apps Script) as the booking database.

It was built for and used by the live-music band **Lunara**, and is designed to be reusable for student clubs, workshops, concerts, and community events.

The key design goal: **a booking is only recorded after the server has independently confirmed the payment with Razorpay** — never on the browser's word alone.

### Pages

| Page | Path | Purpose |
| --- | --- | --- |
| Registration | [`/registration/`](registration/) | Current event (*Lunara's Jam Night*): booking form, early-bird code, Razorpay Checkout |
| Admin dashboard | [`/admin/`](admin/) | Password-gated analytics: tickets sold, early-bird progress, daily chart, bookings table, CSV export |
| Feedback | [`/feedback/`](feedback/) | Star-rating feedback form for past events |
| Home | [`/`](index.html) | Closure page for *Moonlight Session 3.0* |
| Archive | [`/archive/booking/`](archive/booking/) | Preserved booking and lyrics pages from Moonlight Session 3.0 |

---

## ✨ Features

- 📝 **Online registration** — name, email, phone, party type (Family / Friends), 1–5 tickets per booking, validated on both client and server
- 💳 **Razorpay Checkout** — orders are created by the backend so the amount can't be tampered with in the browser
- 🔒 **Server-side payment verification** — checkout signature check, plus a re-fetch of the order and payment from Razorpay to confirm status, amount, currency and ticket quantity
- 🪝 **Webhook recovery** — a signed `payment.captured` webhook records bookings even if the customer closes the tab before the success screen
- 🐦 **Early-bird code (`JAM10`)** — 10% off the first 20 tickets, enforced with a reservation system (see below)
- 📊 **Admin dashboard** — signed expiring sessions, login lockout, daily ticket chart, family/friends split, early-bird progress, recent paid bookings, CSV export
- ⭐ **Feedback portal** — accessible star-rating widget, personalised via URL parameters, submits to Google Sheets
- 🗂️ **Google Sheets as the database** — organizers can watch bookings live without any extra tooling

---

## 🏗️ Architecture

```mermaid
flowchart LR
    U[Attendee browser] -->|static pages| GP[GitHub Pages]
    U -->|create order / verify payment| API[Express backend<br/>backend/server.js]
    U -->|pay| RZP[Razorpay Checkout]
    RZP -->|payment.captured webhook| API
    API -->|create / fetch orders and payments| RZP
    API -->|recordBooking, reservations, analytics| GAS[Google Apps Script web app]
    GAS --> GS[(Google Sheets)]
    GAS -->|confirmation emails| U
    A[Admin browser] -->|login + analytics| API
    U -->|feedback form| GAS
```

### Booking flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Express backend
    participant R as Razorpay
    participant G as Apps Script / Sheets

    B->>S: POST /api/create-order (details, optional JAM10)
    opt Early-bird code applied
        S->>G: reserveEarlyBird (hold tickets)
        S->>G: attachEarlyBirdOrder (bind hold to order)
    end
    S->>R: create order (amount computed server-side)
    S-->>B: orderId, keyId, amount
    B->>R: Razorpay Checkout
    alt Payment completed
        B->>S: POST /api/verify-payment (signature)
        S->>R: fetch order + payment, validate
        S->>G: recordBooking
        S-->>B: bookingConfirmed
    else Checkout dismissed
        B->>S: POST /api/release-early-bird
        S->>G: releaseEarlyBird
    end
    R-->>S: payment.captured webhook (backup path)
    S->>G: recordBooking (if not already recorded)
```

---

## 🛡️ Security & Reliability Design

- **Never trust the client for money.** Ticket price, discount and total are computed on the server; the order amount is checked again against price × quantity − discount before any booking is recorded.
- **Signature verification with timing-safe comparison.** Both the checkout signature and the webhook signature (HMAC-SHA256) are verified using `crypto.timingSafeEqual`. The webhook route reads the raw request body, before JSON parsing, as Razorpay requires.
- **Double validation.** After the signature check, the backend re-fetches the order and payment from Razorpay and requires: payment `captured`, order `paid`, matching order ID, amount and currency.
- **Early-bird overselling protection.** A discounted order first *reserves* tickets against the 20-ticket cap, the reservation is bound to the Razorpay order, and it is released if the customer dismisses Checkout or order creation fails.
- **Admin protection.** The admin page is static, but all data requires a signed bearer token (HMAC-signed, 6-hour expiry). Failed logins are rate-limited per client IP (8 failures → 15-minute lockout).
- **Locked-down CORS.** Only the GitHub Pages origin and `localhost:5500` can call the API.
- **Secrets stay server-side.** Razorpay secrets, the Apps Script token and admin credentials are read from environment variables; the server refuses to start if required ones are missing.

---

## 🛠️ Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, vanilla JavaScript |
| Backend | Node.js (≥ 20), Express 4, `cors`, `dotenv` |
| Payments | Razorpay (Orders API, Checkout, webhooks) |
| Data & email | Google Apps Script web app + Google Sheets |
| Hosting | GitHub Pages (frontend), Render (backend) |

---

## 📂 Project Structure

```
event_management_system/
├── index.html, style.css, script.js   # Home page (Moonlight Session 3.0 closure)
├── registration/                      # Current event booking page + Razorpay Checkout client
├── admin/                             # Admin login + analytics dashboard
├── feedback/                          # Post-event feedback form
├── archive/booking/                   # Archived Moonlight Session 3.0 pages
└── backend/
    ├── server.js                      # Express API: orders, verification, webhook, admin
    └── package.json
```

---

## 🔌 API Reference

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | — | Health check |
| `POST` | `/api/create-order` | — | Validates details, applies early-bird code, reserves tickets, creates the Razorpay order |
| `POST` | `/api/verify-payment` | Checkout signature | Verifies the payment and records the booking |
| `POST` | `/api/release-early-bird` | — | Releases an early-bird hold when Checkout is dismissed |
| `POST` | `/api/razorpay-webhook` | `x-razorpay-signature` | Handles `payment.captured`; Razorpay retries on non-2xx responses |
| `POST` | `/api/admin/login` | Admin password | Returns a signed session token; rate-limited |
| `GET` | `/api/admin/analytics` | `Bearer` token | Booking and early-bird analytics for the dashboard |

---

## ⚙️ Getting Started

### Prerequisites

- Node.js 20 or newer
- A [Razorpay](https://razorpay.com/) account (use **test mode** keys while developing)
- A Google account for Sheets and Apps Script

### 1. Clone and install

```bash
git clone https://github.com/Angelinamoses/event_management_system.git
cd event_management_system/backend
npm install
```

### 2. Configure environment variables

Create `backend/.env` (never commit this file):

```env
# Razorpay
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
RAZORPAY_KEY_SECRET=your_key_secret
RAZORPAY_WEBHOOK_SECRET=your_webhook_secret

# Google Apps Script web app (see "Apps Script contract" below)
APPS_SCRIPT_URL=https://script.google.com/macros/s/XXXX/exec
APPS_SCRIPT_TOKEN=a_long_random_shared_secret

# Admin dashboard
ADMIN_DASHBOARD_PASSWORD=choose_a_strong_password
ADMIN_SESSION_SECRET=at_least_32_random_characters_long

# Optional
PORT=3000
```

The server exits at startup if any Razorpay or Apps Script variable is missing. Admin login returns `503` until both admin variables are set (the session secret must be at least 32 characters).

### 3. Run the backend

```bash
npm start
```

### 4. Point the frontend at your backend

Set `API_BASE_URL` at the top of both [`registration/script.js`](registration/script.js) and [`admin/admin.js`](admin/admin.js), and add your frontend origin to the `cors` allow-list in [`backend/server.js`](backend/server.js).

### 5. Configure the Razorpay webhook

In the Razorpay dashboard, add a webhook pointing to `https://<your-backend>/api/razorpay-webhook`, subscribe to **`payment.captured`**, and use the same secret as `RAZORPAY_WEBHOOK_SECRET`.

### 6. Deploy

- **Frontend:** push to GitHub and enable *Settings → Pages* on the `main` branch.
- **Backend:** deploy `backend/` to any Node host (the live system uses Render) and set the environment variables there.

### Apps Script contract

The backend talks to a Google Apps Script web app with `POST` requests carrying a JSON body that includes `apiToken`. The Apps Script project is **not included in this repository**; it must implement these actions and reply with JSON containing `success: true/false`:

| Action | Purpose |
| --- | --- |
| `recordBooking` | Append a verified booking to the Sheet (and send the confirmation email) |
| `reserveEarlyBird` | Hold `quantity` tickets against the early-bird cap; return a `reservationId` or a failure with `remaining` |
| `attachEarlyBirdOrder` | Bind a reservation to a Razorpay `orderId` |
| `releaseEarlyBird` | Free a reservation |
| `getAdminAnalytics` | Return summary, daily totals, early-bird status and recent bookings |

---

## 🎛️ Adapting It to Your Own Event

Event details and pricing are constants at the top of [`backend/server.js`](backend/server.js):

```js
const TICKET_PRICE = 499;          // INR per ticket
const EVENT_NAME = "Lunara's Jam Night";
const EVENT_DATE = "2026-12-26";
const EVENT_VENUE = "Exotica, Magunta Layout, Nellore";
const EARLY_BIRD_CODE = "JAM10";
const EARLY_BIRD_LIMIT = 20;       // tickets eligible for the discount
const EARLY_BIRD_RATE = 0.10;      // 10% off
```

Update these, then the copy in `registration/index.html`.

---

## 🧭 Project History

| When | Milestone |
| --- | --- |
| Jul 2026 | **Moonlight Session 3.0** — first version: static registration page, Razorpay Checkout, Google Form/Sheets, lyrics and setlist pages, then archived and replaced with a closure page |
| Jul 2026 | Feedback portal added |
| Nov 2026 | **Snow Fall Session** — Node/Express backend introduced for server-side order creation and payment verification |
| Dec 2026 | **Jam Night** — early-bird reservation system, family/friends booking type, secured admin dashboard with analytics and CSV export |

---

## ⚠️ Known Limitations

- The Apps Script source lives outside this repo, so the full system can't be reproduced from the repository alone yet.
- Event details are hard-coded for one event at a time; there is no multi-event support.
- Admin login lockout is tracked in server memory, so it resets when the server restarts.
- Several frontend pages still link to the older `moonlight-session-3` site; update these if you fork the project.

---

## 🔮 Roadmap

**Done**

- [x] Admin dashboard and analytics
- [x] Booking data export (CSV)
- [x] Server-side payment verification and webhook recovery
- [x] Early-bird capacity control

**Planned**

- [ ] Add the Apps Script source to the repo
- [ ] QR code / PDF ticket generation
- [ ] Check-in system and attendance tracking
- [ ] General event capacity management
- [ ] SMS notifications
- [ ] Multi-event support
- [ ] Automated tests for the payment and reservation logic

---

## 🤝 Contributing

Contributions, issues and feature requests are welcome — see the [issues page](https://github.com/Angelinamoses/event_management_system/issues).

1. Fork the project
2. Create a feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## 👩‍💻 Author

**Angelina Moses** — M.Sc. Health Informatics & Analytics

Interested in: Health Informatics · AI in Healthcare · Machine Learning · Automation · Full-Stack Development

[![GitHub](https://img.shields.io/badge/GitHub-Angelinamoses-181717?logo=github&logoColor=white)](https://github.com/Angelinamoses)

---

## 📄 License

Released under the **MIT License**.

---

⭐ If you find this project useful, consider giving it a star!
