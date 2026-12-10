const API_BASE_URL = "https://lunara-snow-fall-backend.onrender.com";
const TOKEN_KEY = "lunara_jam_admin_session";

const loginView = document.getElementById("loginView");
const dashboardView = document.getElementById("dashboardView");
const loginForm = document.getElementById("loginForm");
const loginButton = document.getElementById("loginButton");
const loginMessage = document.getElementById("loginMessage");
const adminPassword = document.getElementById("adminPassword");
const dashboardMessage = document.getElementById("dashboardMessage");
const bookingRows = document.getElementById("bookingRows");
const bookingSearch = document.getElementById("bookingSearch");

let analyticsData = null;

const money = value => "₹" + Number(value || 0).toLocaleString("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

function showLogin(message = "") {
  loginView.hidden = false;
  dashboardView.hidden = true;
  loginMessage.textContent = message;
}

function showDashboard() {
  loginView.hidden = true;
  dashboardView.hidden = false;
}

async function login(password) {
  const response = await fetch(API_BASE_URL + "/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.token) {
    throw new Error(result.message || "Unable to sign in.");
  }
  sessionStorage.setItem(TOKEN_KEY, result.token);
  return result.token;
}

async function loadAnalytics() {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) {
    showLogin();
    return;
  }

  const response = await fetch(API_BASE_URL + "/api/admin/analytics", {
    headers: { "Authorization": "Bearer " + token }
  });

  if (response.status === 401) {
    sessionStorage.removeItem(TOKEN_KEY);
    showLogin("Your admin session expired. Please sign in again.");
    return;
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || "Analytics could not be loaded.");

  analyticsData = result;
  renderDashboard(result);
  showDashboard();
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function renderDashboard(data) {
  const summary = data.summary || {};
  const early = data.earlyBird || {};
  const familyTickets = Number(summary.familyTickets || 0);
  const friendsTickets = Number(summary.friendsTickets || 0);
  const groupTotal = familyTickets + friendsTickets;
  const daily = Array.isArray(data.dailyTickets) ? data.dailyTickets : [];

  setText("paidBookings", Number(summary.paidBookings || 0).toLocaleString("en-IN"));
  setText("ticketsSold", Number(summary.ticketsSold || 0).toLocaleString("en-IN"));
  setText("netRevenue", money(summary.netRevenue));
  setText("grossRevenue", money(summary.grossRevenue));
  setText("discountGiven", "−" + money(summary.discountGiven));
  setText("revenueTotal", money(summary.netRevenue));
  setText("earlyBirdRemaining", Number(early.remaining || 0).toLocaleString("en-IN"));
  setText("earlyBirdProgressText", (Number(early.paidTickets || 0) + Number(early.reservedTickets || 0)) + " / " + Number(early.limit || 20) + " allocated");
  setText("earlyBirdSubtext", Number(early.paidTickets || 0) + " paid · " + Number(early.reservedTickets || 0) + " temporarily held · 10% off");
  setText("familyTickets", familyTickets + " tickets");
  setText("familyBookings", Number(summary.familyBookings || 0) + " bookings");
  setText("friendsTickets", friendsTickets + " tickets");
  setText("friendsBookings", Number(summary.friendsBookings || 0) + " bookings");
  setText("groupTotal", groupTotal + " tickets");

  const allocated = Number(early.paidTickets || 0) + Number(early.reservedTickets || 0);
  const earlyPercent = Number(early.limit || 20) > 0 ? Math.min(100, allocated / Number(early.limit || 20) * 100) : 0;
  document.getElementById("earlyBirdProgress").style.width = earlyPercent + "%";

  const familyPercent = groupTotal ? familyTickets / groupTotal * 100 : 0;
  const friendsPercent = groupTotal ? friendsTickets / groupTotal * 100 : 0;
  document.getElementById("familyProgress").style.width = familyPercent + "%";
  document.getElementById("friendsProgress").style.width = friendsPercent + "%";

  const updatedAt = data.lastUpdated ? new Date(data.lastUpdated) : new Date();
  setText("lastUpdated", "Updated " + updatedAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }));

  renderDailyChart(daily);
  renderBookings(analyticsData.bookings || []);
  setText("bookingCountNote", "Showing " + (analyticsData.bookings || []).length + " most recent paid booking(s).");
}

function renderDailyChart(daily) {
  const chart = document.getElementById("dailyTicketsChart");
  chart.replaceChildren();

  if (!daily.length) {
    const empty = document.createElement("p");
    empty.className = "muted empty-note";
    empty.textContent = "No paid bookings yet.";
    chart.appendChild(empty);
    return;
  }

  const max = Math.max(1, ...daily.map(item => Number(item.tickets || 0)));
  daily.forEach(item => {
    const wrapper = document.createElement("div");
    wrapper.className = "daily-item";
    const barWrap = document.createElement("div");
    barWrap.className = "daily-bar-wrap";
    const bar = document.createElement("div");
    bar.className = "daily-bar";
    bar.style.height = Math.max(3, Number(item.tickets || 0) / max * 90) + "px";
    bar.title = Number(item.tickets || 0) + " tickets";
    const value = document.createElement("span");
    value.className = "daily-value";
    value.textContent = item.tickets;
    const date = document.createElement("span");
    date.className = "daily-date";
    date.textContent = item.date;
    barWrap.appendChild(bar);
    wrapper.append(barWrap, value, date);
    chart.appendChild(wrapper);
  });
}

function renderBookings(bookings) {
  const query = bookingSearch.value.trim().toLowerCase();
  const filtered = bookings.filter(item =>
    [item.name, item.email, item.bookingId, item.partyType]
      .some(value => String(value || "").toLowerCase().includes(query))
  );

  bookingRows.replaceChildren();
  if (!filtered.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 7;
    td.className = "empty-table";
    td.textContent = "No matching paid bookings.";
    tr.appendChild(td);
    bookingRows.appendChild(tr);
    return;
  }

  filtered.forEach(item => {
    const tr = document.createElement("tr");
    const attendee = document.createElement("td");
    const name = document.createElement("span");
    name.className = "attendee-name";
    name.textContent = item.name || "Unnamed";
    const email = document.createElement("span");
    email.className = "attendee-email";
    email.textContent = item.email || "";
    attendee.append(name, email);

    const group = document.createElement("td");
    const groupChip = document.createElement("span");
    groupChip.className = "group-chip " + (item.partyType === "Friends" ? "friends" : "");
    groupChip.textContent = item.partyType || "Unspecified";
    group.appendChild(groupChip);

    const quantity = document.createElement("td");
    quantity.textContent = String(item.quantity || 0);

    const coupon = document.createElement("td");
    const couponChip = document.createElement("span");
    couponChip.className = item.couponCode ? "coupon-chip" : "muted";
    couponChip.textContent = item.couponCode || "—";
    coupon.appendChild(couponChip);

    const amount = document.createElement("td");
    amount.textContent = money(item.amount);

    const emailStatus = document.createElement("td");
    const statusChip = document.createElement("span");
    statusChip.className = "status-chip";
    statusChip.textContent = item.emailStatus || "Pending";
    emailStatus.appendChild(statusChip);

    const booked = document.createElement("td");
    booked.textContent = item.bookingDate
      ? new Date(item.bookingDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })
      : "—";

    tr.append(attendee, group, quantity, coupon, amount, emailStatus, booked);
    bookingRows.appendChild(tr);
  });
}

function exportCsv() {
  const bookings = (analyticsData && analyticsData.bookings) || [];
  if (!bookings.length) {
    dashboardMessage.textContent = "There are no paid bookings to export yet.";
    return;
  }
  const headers = ["Booking ID", "Name", "Email", "Phone", "Group", "Tickets", "Coupon", "Subtotal", "Discount", "Amount Paid", "Booking Date", "Email Status"];
  const rows = bookings.map(item => [
    item.bookingId, item.name, item.email, item.phone, item.partyType, item.quantity,
    item.couponCode, item.subtotal, item.discount, item.amount, item.bookingDate, item.emailStatus
  ]);
  const csvCell = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
  const csv = [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "lunara-jam-night-bookings.csv";
  a.click();
  URL.revokeObjectURL(url);
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  loginButton.disabled = true;
  loginButton.textContent = "Signing in…";
  loginMessage.textContent = "";
  try {
    await login(adminPassword.value);
    adminPassword.value = "";
    await loadAnalytics();
  } catch (error) {
    loginMessage.textContent = error.message;
    sessionStorage.removeItem(TOKEN_KEY);
  } finally {
    loginButton.disabled = false;
    loginButton.innerHTML = 'Open dashboard <span>↗</span>';
  }
});

document.getElementById("logoutButton").addEventListener("click", () => {
  sessionStorage.removeItem(TOKEN_KEY);
  analyticsData = null;
  showLogin("You have signed out.");
});

document.getElementById("refreshButton").addEventListener("click", async () => {
  dashboardMessage.textContent = "";
  try { await loadAnalytics(); }
  catch (error) { dashboardMessage.textContent = error.message; }
});

document.getElementById("exportButton").addEventListener("click", exportCsv);
bookingSearch.addEventListener("input", () => renderBookings((analyticsData && analyticsData.bookings) || []));

if (sessionStorage.getItem(TOKEN_KEY)) {
  loadAnalytics().catch(error => {
    sessionStorage.removeItem(TOKEN_KEY);
    showLogin(error.message);
  });
} else {
  showLogin();
}
