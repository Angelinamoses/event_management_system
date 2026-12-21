/* Lunara's Jam Night — fixed-price Razorpay checkout. */
const TICKET_PRICE = 399;
const API_BASE_URL = "https://lunara-snow-fall-backend.onrender.com";
const form = document.getElementById("registrationForm");
const ticketSelect = document.getElementById("tickets");
const ticketPriceDisplay = document.getElementById("ticketPriceDisplay");
const subtotalDisplay = document.getElementById("subtotalDisplay");
const totalAmountDisplay = document.getElementById("totalAmountDisplay");
const successSavingsMessage = document.getElementById("successSavingsMessage");
const statusEl = document.getElementById("formStatus");
const payButton = document.getElementById("payButton");
const payButtonText = document.getElementById("payButtonText");
const successScreen = document.getElementById("successScreen");
const errorScreen = document.getElementById("errorScreen");
const errorMessage = document.getElementById("paymentErrorMessage");
const retryButton = document.getElementById("retryPaymentButton");
const offerModal = document.getElementById("offerModal");
const offerToast = document.getElementById("offerToast");
let lastPayload = null;

const money = value => "₹" + Number(value).toLocaleString("en-IN", {
  minimumFractionDigits: Number.isInteger(Number(value)) ? 0 : 2,
  maximumFractionDigits: 2
});

function updateTotal() {
  const quantity = Number(ticketSelect.value) || 1;
  const total = TICKET_PRICE * quantity;
  ticketPriceDisplay.textContent = money(TICKET_PRICE);
  subtotalDisplay.textContent = money(total);
  totalAmountDisplay.textContent = money(total);
}
ticketSelect.addEventListener("change", updateTotal);
updateTotal();

function setError(id, message) {
  const input = document.getElementById(id);
  const error = document.getElementById(id + "Error");
  input.closest(".field").classList.toggle("field--error", Boolean(message));
  error.textContent = message || "";
}
function validate() {
  const name = document.getElementById("fullName").value.trim();
  const email = document.getElementById("email").value.trim();
  const phone = document.getElementById("phone").value.replace(/\\D/g, "").replace(/^91/, "").replace(/^0/, "");
  const emailOK = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email);
  const phoneOK = /^[6-9]\\d{9}$/.test(phone);
  const partyType = document.getElementById("partyType").value;
  const partyTypeOK = ["Family", "Friends"].includes(partyType);
  setError("fullName", name.length >= 2 ? "" : "Please enter your full name.");
  setError("email", emailOK ? "" : "Please enter a valid email address.");
  setError("phone", phoneOK ? "" : "Enter a valid 10-digit Indian mobile number.");
  setError("partyType", partyTypeOK ? "" : "Please select Family or Friends.");
  return name.length >= 2 && emailOK && phoneOK && partyTypeOK;
}
function showError(message) {
  form.hidden = true;
  successScreen.hidden = true;
  errorScreen.hidden = false;
  errorMessage.textContent = message;
}
function resetPaymentPanels() {
  form.hidden = false;
  successScreen.hidden = true;
  errorScreen.hidden = true;
  statusEl.textContent = "";
  payButton.disabled = false;
  payButtonText.textContent = "Continue to payment";
}
retryButton.addEventListener("click", resetPaymentPanels);

async function postJSON(path, data) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || "Payment service is temporarily unavailable.");
  return result;
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  statusEl.textContent = "";
  if (!validate()) {
    statusEl.textContent = "Please correct the highlighted details.";
    return;
  }
  if (!window.Razorpay) {
    showError("Razorpay Checkout could not load. Please check your internet connection and try again.");
    return;
  }

  lastPayload = {
    event: "Lunara's Jam Night",
    eventDate: "2026-12-26",
    name: document.getElementById("fullName").value.trim(),
    email: document.getElementById("email").value.trim(),
    phone: document.getElementById("phone").value.trim(),
    partyType: document.getElementById("partyType").value,
    quantity: Number(ticketSelect.value)
  };

  payButton.disabled = true;
  payButtonText.textContent = "Opening secure checkout…";
  try {
    const order = await postJSON("/api/create-order", lastPayload);
    if (!order.orderId || !order.keyId || !order.amount || order.currency !== "INR") {
      throw new Error("The payment server returned incomplete order details.");
    }
    const expectedAmountPaise = TICKET_PRICE * lastPayload.quantity * 100;
    if (Number(order.amount) !== expectedAmountPaise) {
      throw new Error("The payment amount does not match the ₹399 ticket price. Please contact the event team.");
    }

    const checkout = new Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: "Lunara",
      description: "Lunara's Jam Night · 26 December 2026",
      order_id: order.orderId,
      prefill: { name: lastPayload.name, email: lastPayload.email, contact: lastPayload.phone },
      theme: { color: "#13d9f3" },
      modal: {
        ondismiss: () => {
          payButton.disabled = false;
          payButtonText.textContent = "Continue to payment";
          statusEl.textContent = "Checkout closed. No payment was completed.";
        }
      },
      handler: async payment => {
        try {
          statusEl.textContent = "Verifying your payment securely…";
          const verified = await postJSON("/api/verify-payment", {
            ...payment,
            registration: lastPayload
          });
          if (verified.verified === true && verified.bookingConfirmed === true) {
            form.hidden = true;
            errorScreen.hidden = true;
            successScreen.hidden = false;
            successSavingsMessage.textContent = "You got the Lunara Jam Night Special: ₹399 per ticket, saving ₹100 against the regular price.";
            successSavingsMessage.hidden = false;
          } else {
            throw new Error("Payment could not be verified. Please contact the event team before trying again.");
          }
        } catch (verificationError) {
          showError(verificationError.message || "Payment verification failed. If money was deducted, please contact the event team before paying again.");
        } finally {
          payButton.disabled = false;
          payButtonText.textContent = "Continue to payment";
        }
      }
    });
    checkout.on("payment.failed", response => {
      const description = response?.error?.description || "The payment was declined or interrupted.";
      showError(`${description} If money was deducted, please check the transaction status before retrying.`);
      payButton.disabled = false;
      payButtonText.textContent = "Continue to payment";
    });
    checkout.open();
  } catch (error) {
    payButton.disabled = false;
    payButtonText.textContent = "Continue to payment";
    statusEl.textContent = error.message || "Unable to start checkout. Please try again.";
  }
});

// Show the main offer once per browser session, with a persistent compact offer reminder.
function closeOffer() {
  offerModal.hidden = true;
  sessionStorage.setItem("lunaraJamOfferSeen", "1");
}
offerModal.querySelectorAll("[data-close-offer]").forEach(el => el.addEventListener("click", closeOffer));
offerModal.querySelector("#offerModalCta").addEventListener("click", closeOffer);
offerToast.addEventListener("click", () => document.getElementById("book").scrollIntoView({ behavior: "smooth" }));
window.addEventListener("load", () => {
  if (!sessionStorage.getItem("lunaraJamOfferSeen")) {
    window.setTimeout(() => { offerModal.hidden = false; }, 650);
  }
});

// Lightweight snowfall canvas. Respects reduced-motion preferences.
(() => {
  const canvas = document.getElementById("snowCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let flakes = [], width = 0, height = 0, frame;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth; height = window.innerHeight;
    canvas.width = width * dpr; canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    flakes = Array.from({ length: Math.min(85, Math.floor(width / 12)) }, () => ({
      x: Math.random() * width, y: Math.random() * height,
      r: Math.random() * 1.8 + .35, speed: Math.random() * .55 + .18,
      drift: (Math.random() - .5) * .35, alpha: Math.random() * .55 + .18
    }));
    if (reduceMotion) draw();
  }
  function draw() {
    ctx.clearRect(0, 0, width, height);
    for (const flake of flakes) {
      ctx.beginPath(); ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(218,243,255,${flake.alpha})`; ctx.fill();
      if (!reduceMotion) {
        flake.y += flake.speed; flake.x += flake.drift;
        if (flake.y > height + 4) { flake.y = -4; flake.x = Math.random() * width; }
        if (flake.x < -4) flake.x = width + 4;
        if (flake.x > width + 4) flake.x = -4;
      }
    }
    if (!reduceMotion) frame = requestAnimationFrame(draw);
  }
  window.addEventListener("resize", resize);
  resize();
  if (!reduceMotion) draw();
  window.addEventListener("pagehide", () => cancelAnimationFrame(frame));
})();
