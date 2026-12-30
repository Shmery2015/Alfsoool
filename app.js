const STORAGE_KEY = "finance_portal_state_v5";
const BIOMETRIC_KEY = "finance_portal_biometrics_v1";

const defaultState = {
  dbConnected: false,
  dbProvider: "Firebase Firestore",
  workspaceId: "default-org",
  orgName: "المؤسسة المالية",
  orgDetails: "الرياض - بيانات المنشأة والسجل المالي",
  logoDataUrl: "",
  primaryColor: "#4b1d7a",
  accentColor: "#d4a017",
  recoveryPhone: "00966506153778",
  firebaseConfig: "",
  users: [
    { username: "أدمن", role: "admin", passwordHash: btoa("0506153778") },
    { username: "user1", role: "user", passwordHash: btoa("1234") }
  ],
  categories: [
    { name: "تشغيل", color: "#4b1d7a" },
    { name: "مشتريات", color: "#d4a017" },
    { name: "صيانة", color: "#0f766e" }
  ],
  customFields: [
    { id: "vendor", label: "اسم البائع", type: "text" },
    { id: "invoiceNo", label: "رقم الفاتورة", type: "text" }
  ],
  transactions: []
};

let state = loadState();
let biometrics = loadBiometrics();
let sessionUser = null;
let cameraStream = null;
let currentReceiptImage = "";
let currentGps = null;
let pendingReset = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = { ...structuredClone(defaultState), ...JSON.parse(raw) };
    if (!parsed.users.some((u) => u.role === "admin")) {
      parsed.users.unshift({ username: "أدمن", role: "admin", passwordHash: btoa("0506153778") });
    }
    return parsed;
  } catch {
    return structuredClone(defaultState);
  }
}

function loadBiometrics() {
  try { return JSON.parse(localStorage.getItem(BIOMETRIC_KEY) || "{}"); }
  catch { return {}; }
}

function saveBiometrics() { localStorage.setItem(BIOMETRIC_KEY, JSON.stringify(biometrics)); }

function saveState(skipCloudPush = false) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  renderAll();
  if (!skipCloudPush && state.dbConnected && window.FirebaseBridge) {
    window.FirebaseBridge.pushState(state, setSyncLog).catch((e) => setSyncLog("تنبيه مزامنة: " + e.message));
  }
}

function setSyncLog(msg) {
  const el = document.getElementById("firebaseSyncLog");
  if (el) el.textContent = msg;
}

function selectLoginRole(role) {
  document.getElementById("loginRole").value = role;
  document.getElementById("roleBtnUser").classList.toggle("active", role === "user");
  document.getElementById("roleBtnAdmin").classList.toggle("active", role === "admin");
  const userInput = document.getElementById("loginUsername");
  if (role === "admin" && !userInput.value) userInput.value = "أدمن";
  if (role === "user" && userInput.value === "أدمن") userInput.value = "";
}

function applyTheme() {
  document.documentElement.style.setProperty("--primary", state.primaryColor || "#4b1d7a");
  document.documentElement.style.setProperty("--accent", state.accentColor || "#d4a017");
  document.getElementById("headerOrgName").textContent = state.orgName || "المؤسسة المالية";
  const el = document.getElementById("headerLogo");
  if (el) {
    if (state.logoDataUrl) el.innerHTML = `<img src="${state.logoDataUrl}" alt="شعار" />`;
    else el.textContent = (state.orgName || "م").slice(0, 1);
  }
  const badgeText = state.dbConnected
    ? `متصل بقاعدة البيانات (${state.dbProvider})`
    : "غير متصل بقاعدة بيانات سحابية (حفظ محلي)";
  const badgeClass = state.dbConnected ? "db-badge connected" : "db-badge local";
  ["loginDbBadge", "headerDbBadge"].forEach((id) => {
    const b = document.getElementById(id);
    if (b) { b.textContent = badgeText; b.className = badgeClass; }
  });
}

function completeLogin(foundUser) {
  document.getElementById("loginError").textContent = "";
  sessionUser = { username: foundUser.username, role: foundUser.role };
  document.getElementById("loginScreen").classList.add("hidden");
  document.getElementById("appScreen").classList.remove("hidden");
  document.getElementById("adminTabBtn").classList.toggle("hidden", sessionUser.role !== "admin");
  document.getElementById("currentUserLabel").textContent = `الدور: ${sessionUser.role === "admin" ? "أدمن" : "مستخدم"} (${sessionUser.username})`;
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById("txDate").value = today;
  document.getElementById("expDate").value = today;
  captureGpsLocation();
  renderAll();
}

function handleLogin() {
  const role = document.getElementById("loginRole").value;
  const username = document.getElementById("loginUsername").value.trim();
  const password = document.getElementById("loginPassword").value;
  const errEl = document.getElementById("loginError");
  const found = state.users.find((u) => u.username === username && u.role === role && u.passwordHash === btoa(password));
  if (!found) { errEl.textContent = "خطأ في بيانات الدخول أو الصلاحية."; return; }
  completeLogin(found);
}

async function enrollBiometricForAccount(role, username) {
  const found = state.users.find((u) => u.username === username && u.role === role);
  if (!found) return alert("تأكد من اسم المستخدم والدور الصحيح أولاً.");
  if (!window.PublicKeyCredential) return alert("هذا المتصفح لا يدعم بصمة الجوال (WebAuthn).");
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = new TextEncoder().encode(`${role}:${username}`);
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: state.orgName || "بوابة المالية" },
        user: { id: userId, name: username, displayName: username },
        pubKeyCredParams: [{ alg: -7, type: "public-key" }, { alg: -257, type: "public-key" }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
        timeout: 60000
      }
    });
    if (!cred) return;
    biometrics[`${role}:${username}`] = {
      credentialId: btoa(String.fromCharCode(...new Uint8Array(cred.rawId))),
      role, username, enrolledAt: new Date().toISOString()
    };
    saveBiometrics();
    document.getElementById("biometricStatusText").textContent = `تم تفعيل بصمة الجوال للحساب: ${username}.`;
    alert("تم تفعيل بصمة الجوال بنجاح.");
  } catch (err) { alert("تعذر تفعيل البصمة: " + (err.message || "تم الإلغاء")); }
}

function enrollBiometricForCurrentInput() {
  const role = document.getElementById("loginRole").value;
  const username = document.getElementById("loginUsername").value.trim() || (role === "admin" ? "أدمن" : "");
  enrollBiometricForAccount(role, username);
}

function enrollBiometricForSession() {
  if (sessionUser) enrollBiometricForAccount(sessionUser.role, sessionUser.username);
}

async function loginWithBiometric() {
  const role = document.getElementById("loginRole").value;
  const typedUser = document.getElementById("loginUsername").value.trim();
  const candidates = Object.values(biometrics).filter((b) => b.role === role && (!typedUser || b.username === typedUser));
  if (!candidates.length) return alert("لا توجد بصمة مفعّلة لهذا الدور على هذا الجهاز.");
  const target = candidates[0];
  if (!window.PublicKeyCredential) return alert("هذا المتصفح لا يدعم بصمة الجوال.");
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const allowId = Uint8Array.from(atob(target.credentialId), (c) => c.charCodeAt(0));
    const assertion = await navigator.credentials.get({
      publicKey: { challenge, allowCredentials: [{ id: allowId, type: "public-key" }], userVerification: "required", timeout: 60000 }
    });
    if (!assertion) return;
    const found = state.users.find((u) => u.username === target.username && u.role === target.role);
    if (!found) return alert("الحساب غير موجود.");
    completeLogin(found);
  } catch (err) { alert("فشل التحقق بالبصمة: " + (err.message || "تم الإلغاء")); }
}

function logout() {
  stopCamera();
  sessionUser = null;
  document.getElementById("appScreen").classList.add("hidden");
  document.getElementById("loginScreen").classList.remove("hidden");
}

function switchTab(tab) {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  ["portal", "stats", "ledger", "admin"].forEach((t) => document.getElementById("tab-" + t).classList.toggle("hidden", t !== tab));
  if (tab === "stats") renderStats();
  if (tab === "ledger") renderLedger();
  if (tab === "admin") renderAdmin();
}

function captureGpsLocation() {
  const el = document.getElementById("gpsStatusText");
  if (!navigator.geolocation) { el.textContent = "المتصفح لا يدعم GPS."; return; }
  el.textContent = "جاري تحديد الموقع...";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      currentGps = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), accuracy: Math.round(pos.coords.accuracy) };
      el.textContent = `الموقع: ${currentGps.lat}, ${currentGps.lng} (دقة ±${currentGps.accuracy}م)`;
    },
    () => { el.textContent = "تعذر جلب GPS (يمكن المتابعة أو إعادة المحاولة)."; },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function addNonExpenseTx() {
  const kind = document.getElementById("txKind").value;
  const amount = parseFloat(document.getElementById("txAmount").value);
  const date = document.getElementById("txDate").value;
  const note = document.getElementById("txNote").value.trim();
  if (!amount || amount <= 0 || !date) return alert("أدخل المبلغ والتاريخ بشكل صحيح.");
  state.transactions.unshift({
    id: Date.now(), kind, category: kind === "incoming" ? "حوالة واردة" : "سحب نقدي",
    amount, date, note, customData: {}, receiptImage: "",
    gps: currentGps ? { ...currentGps } : null, user: sessionUser.username
  });
  document.getElementById("txAmount").value = "";
  document.getElementById("txNote").value = "";
  saveState();
}

function addExpenseTx() {
  const category = document.getElementById("expCategory").value;
  const amount = parseFloat(document.getElementById("expAmount").value);
  const date = document.getElementById("expDate").value;
  if (!amount || amount <= 0 || !date) return alert("أدخل مبلغ المصروف والتاريخ.");
  const customData = {};
  state.customFields.forEach((f) => { const el = document.getElementById("dyn_" + f.id); if (el) customData[f.label] = el.value.trim(); });
  state.transactions.unshift({
    id: Date.now(), kind: "expense", category, amount, date, note: "",
    customData, receiptImage: currentReceiptImage || "",
    gps: currentGps ? { ...currentGps } : null, user: sessionUser.username
  });
  document.getElementById("expAmount").value = "";
  currentReceiptImage = "";
  document.getElementById("capturedPreview").classList.add("hidden");
  saveState();
}

function updateCropFrame() { document.querySelector(".crop-frame").style.inset = document.getElementById("cropInset").value + "%"; }

async function startCamera() {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const vid = document.getElementById("cameraVideo");
    vid.srcObject = cameraStream;
    vid.classList.remove("hidden");
    document.getElementById("scannerPlaceholder").classList.add("hidden");
  } catch { alert("تعذر تشغيل الكاميرا، يمكنك رفع صورة الفاتورة مباشرة."); }
}

function stopCamera() {
  if (cameraStream) { cameraStream.getTracks().forEach((t) => t.stop()); cameraStream = null; }
  document.getElementById("cameraVideo").classList.add("hidden");
}

function captureCroppedInvoice() {
  const vid = document.getElementById("cameraVideo"), preview = document.getElementById("capturedPreview"), canvas = document.getElementById("cropCanvas");
  const inset = parseInt(document.getElementById("cropInset").value, 10) / 100;
  const src = !vid.classList.contains("hidden") && vid.videoWidth ? vid : (!preview.classList.contains("hidden") ? preview : null);
  if (!src) return alert("شغّل الكاميرا أو اختر صورة أولاً.");
  const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
  const sx = w * inset, sy = h * inset, sw = w * (1 - 2 * inset), sh = h * (1 - 2 * inset);
  canvas.width = Math.min(900, sw); canvas.height = (canvas.width / sw) * sh;
  const ctx = canvas.getContext("2d");
  ctx.filter = "contrast(1.25) grayscale(0.35)";
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  currentReceiptImage = canvas.toDataURL("image/jpeg", 0.72);
  preview.src = currentReceiptImage; preview.classList.remove("hidden");
  stopCamera();
}

function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    currentReceiptImage = reader.result;
    const preview = document.getElementById("capturedPreview");
    preview.src = currentReceiptImage; preview.classList.remove("hidden");
    document.getElementById("scannerPlaceholder").classList.add("hidden");
  };
  reader.readAsDataURL(file);
}

function getTotals() {
  let inc = 0, exp = 0, wit = 0, rec = 0;
  state.transactions.forEach((t) => {
    if (t.kind === "incoming") inc += t.amount;
    if (t.kind === "expense") { exp += t.amount; if (t.receiptImage) rec++; }
    if (t.kind === "withdrawal") wit += t.amount;
  });
  return { inc, exp, wit, rec, rem: inc - exp - wit };
}

function renderKPIs() {
  const { inc, exp, wit, rec, rem } = getTotals();
  document.getElementById("remainingBalance").textContent = rem.toFixed(2);
  document.getElementById("kpiIncoming").textContent = inc.toFixed(2);
  document.getElementById("kpiExpenses").textContent = exp.toFixed(2);
  document.getElementById("kpiWithdrawals").textContent = wit.toFixed(2);
  document.getElementById("kpiReceipts").textContent = rec;
}

function renderDynamicForms() {
  document.getElementById("expCategory").innerHTML = state.categories.map((c) => `<option value="${c.name}">${c.name}</option>`).join("");
  document.getElementById("dynamicInvoiceFields").innerHTML = state.customFields.map((f) => `<div class="field"><label>${f.label}</label><input id="dyn_${f.id}" type="${f.type}" placeholder="${f.label}" /></div>`).join("");
}

function renderStats() {
  const month = document.getElementById("statsMonth").value;
  const filtered = state.transactions.filter((t) => t.kind === "expense" && (!month || t.date.startsWith(month)));
  const totals = {};
  state.categories.forEach((c) => (totals[c.name] = 0));
  filtered.forEach((t) => (totals[t.category] = (totals[t.category] || 0) + t.amount));
  const maxVal = Math.max(1, ...Object.values(totals));
  document.getElementById("capsuleChart").innerHTML = state.categories.map((c) => {
    const val = totals[c.name] || 0;
    const pct = Math.max(8, Math.round((val / maxVal) * 100));
    return `<div class="capsule-col"><strong>${val.toFixed(0)}</strong><div class="capsule-track"><div class="capsule-fill" style="height:${pct}%; background:${c.color};"></div></div><small>${c.name}</small></div>`;
  }).join("");
}

function renderLedger() {
  document.getElementById("ledgerBody").innerHTML = state.transactions.map((t) => {
    const kindLabel = t.kind === "incoming" ? "حوالة واردة" : t.kind === "expense" ? "مصروف" : "سحب نقدي";
    const extra = Object.entries(t.customData || {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(" | ");
    const imgHtml = t.receiptImage ? `<img class="thumb" src="${t.receiptImage}" alt="فاتورة" />` : `<span style="color:var(--muted); font-size:11px;">لا توجد</span>`;
    const gpsHtml = t.gps ? `<a href="https://maps.google.com/?q=${t.gps.lat},${t.gps.lng}" target="_blank" rel="noopener">${t.gps.lat}, ${t.gps.lng}</a>` : `<span style="color:var(--muted); font-size:11px;">غير متوفر</span>`;
    return `<tr><td>${t.date}</td><td>${kindLabel}</td><td>${t.category}</td><td>${t.amount.toFixed(2)}</td><td>${[extra, t.note].filter(Boolean).join(" — ") || "-"}</td><td>${gpsHtml}</td><td>${imgHtml}</td><td>${t.user}</td></tr>`;
  }).join("") || `<tr><td colspan="8" style="text-align:center;">لا توجد عمليات مسجلة</td></tr>`;
}

function renderAdmin() {
  document.getElementById("cfgOrgName").value = state.orgName;
  document.getElementById("cfgOrgDetails").value = state.orgDetails || "";
  document.getElementById("cfgPrimary").value = state.primaryColor;
  document.getElementById("cfgAccent").value = state.accentColor;
  document.getElementById("cfgWaPhone").value = state.recoveryPhone;
  document.getElementById("cfgFirebase").value = state.firebaseConfig;
  document.getElementById("cfgWorkspaceId").value = state.workspaceId || "default-org";
  document.getElementById("usersBody").innerHTML = state.users.map((u, idx) => {
    const bioOk = Boolean(biometrics[`${u.role}:${u.username}`]);
    return `<tr><td>${u.username}</td><td>${u.role === "admin" ? "أدمن" : "مستخدم"}</td><td><input type="text" value="${atob(u.passwordHash)}" onchange="updateUserPass(${idx}, this.value)" style="width:110px; padding:4px;" /></td><td>${bioOk ? "مفعّلة" : "لا"}</td><td>${u.role === "admin" ? "-" : `<button type="button" class="btn btn-danger" style="padding:4px 8px;" onclick="deleteUser(${idx})">حذف</button>`}</td></tr>`;
  }).join("");
  document.getElementById("categoriesList").innerHTML = state.categories.map((c, idx) => `<span class="db-badge" style="background:${c.color}22; color:${c.color};">${c.name} <button type="button" onclick="deleteCategory(${idx})" style="border:none; background:none; cursor:pointer; color:inherit;">×</button></span>`).join("");
  document.getElementById("customFieldsList").innerHTML = state.customFields.map((f, idx) => `<span class="db-badge local">${f.label} (${f.type}) <button type="button" onclick="deleteCustomField(${idx})" style="border:none; background:none; cursor:pointer;">×</button></span>`).join("");
}

function saveAdminSettings() {
  state.orgName = document.getElementById("cfgOrgName").value.trim() || "المؤسسة المالية";
  state.orgDetails = document.getElementById("cfgOrgDetails").value.trim();
  state.primaryColor = document.getElementById("cfgPrimary").value;
  state.accentColor = document.getElementById("cfgAccent").value;
  state.recoveryPhone = document.getElementById("cfgWaPhone").value.trim() || "00966506153778";
  state.firebaseConfig = document.getElementById("cfgFirebase").value.trim();
  state.workspaceId = document.getElementById("cfgWorkspaceId").value.trim() || "default-org";
  saveState();
  alert("تم حفظ إعدادات المنشأة.");
}

async function connectAndSyncFirebase() {
  state.firebaseConfig = document.getElementById("cfgFirebase").value.trim();
  state.workspaceId = document.getElementById("cfgWorkspaceId").value.trim() || "default-org";
  if (!window.FirebaseBridge) return alert("جسر Firebase غير جاهز بعد، أعد تحميل الصفحة.");
  try {
    await window.FirebaseBridge.connectAndSync(state, (remotePatch) => {
      state = { ...state, ...remotePatch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      renderAll();
    }, setSyncLog);
    state.dbConnected = true;
    saveState();
    alert("تم الاتصال بـ Firebase Firestore وتفعيل المزامنة.");
  } catch (err) {
    state.dbConnected = false;
    saveState(true);
    alert("تعذر الاتصال بـ Firebase: " + err.message);
  }
}

async function disconnectFirebase() {
  state.dbConnected = false;
  if (window.FirebaseBridge) await window.FirebaseBridge.disconnect(setSyncLog);
  saveState(true);
}

async function syncFromFirebaseNow() {
  if (!state.dbConnected) return alert("النظام غير متصل بـ Firebase حالياً.");
  await window.FirebaseBridge.pushState(state, setSyncLog);
  alert("تمت المزامنة مع قاعدة البيانات.");
}

function handleLogoUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => { state.logoDataUrl = reader.result; saveState(); };
  reader.readAsDataURL(file);
}

function addUser() {
  const username = document.getElementById("newUserName").value.trim(), pass = document.getElementById("newUserPass").value;
  if (!username || !pass) return alert("أدخل اسم المستخدم وكلمة المرور.");
  if (state.users.some((u) => u.username === username)) return alert("اسم المستخدم موجود مسبقاً.");
  state.users.push({ username, role: "user", passwordHash: btoa(pass) });
  document.getElementById("newUserName").value = ""; document.getElementById("newUserPass").value = "";
  saveState();
}

function updateUserPass(idx, newPass) { if (!newPass) return; state.users[idx].passwordHash = btoa(newPass); saveState(); }
function deleteUser(idx) { state.users.splice(idx, 1); saveState(); }
function addCategory() { const name = document.getElementById("newCatName").value.trim(), color = document.getElementById("newCatColor").value; if (!name) return; state.categories.push({ name, color }); document.getElementById("newCatName").value = ""; saveState(); }
function deleteCategory(idx) { state.categories.splice(idx, 1); saveState(); }
function addCustomField() { const label = document.getElementById("newFieldLabel").value.trim(), type = document.getElementById("newFieldType").value; if (!label) return; state.customFields.push({ id: "f_" + Date.now(), label, type }); document.getElementById("newFieldLabel").value = ""; saveState(); }
function deleteCustomField(idx) { state.customFields.splice(idx, 1); saveState(); }

function previewPurge() {
  const from = document.getElementById("purgeFrom").value, to = document.getElementById("purgeTo").value;
  const matches = state.transactions.filter((t) => t.receiptImage && (!from || t.date >= from) && (!to || t.date <= to));
  document.getElementById("purgeSummary").textContent = `عدد صور الفواتير المطابقة: ${matches.length} (سيبقى السجل المالي محفوظاً).`;
}

function purgeImagesByDate() {
  const from = document.getElementById("purgeFrom").value, to = document.getElementById("purgeTo").value;
  let count = 0;
  state.transactions.forEach((t) => { if (t.receiptImage && (!from || t.date >= from) && (!to || t.date <= to)) { t.receiptImage = ""; count++; } });
  if (!count) return alert("لا توجد صور ضمن الفترة المحددة.");
  if (!confirm(`سيتم حذف ${count} صورة فاتورة فقط مع الإبقاء على الأرقام. متابعة؟`)) return;
  saveState(); previewPurge();
}

function openExportPdfModal() {
  const isAdmin = sessionUser && sessionUser.role === "admin";
  document.getElementById("optUsers").parentElement.classList.toggle("hidden", !isAdmin);
  if (!isAdmin) document.getElementById("optUsers").checked = false;
  document.getElementById("exportPdfModal").classList.remove("hidden");
}

function buildTxTableHtml(title, list) {
  const rows = list.map((t) => {
    const extra = Object.entries(t.customData || {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(" | ");
    const gps = t.gps ? `${t.gps.lat}, ${t.gps.lng}` : "-";
    return `<tr><td>${t.date}</td><td>${t.category}</td><td>${t.amount.toFixed(2)}</td><td>${[extra, t.note].filter(Boolean).join(" — ") || "-"}</td><td>${gps}</td><td>${t.user}</td></tr>`;
  }).join("") || `<tr><td colspan="6" style="text-align:center;">لا توجد بيانات</td></tr>`;
  return `<div class="print-section-title">${title}</div><table><thead><tr><th>التاريخ</th><th>التبويب</th><th>المبلغ</th><th>البيانات</th><th>GPS</th><th>المستخدم</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function runCustomA4PdfPrint() {
  const { inc, exp, wit, rem } = getTotals();
  document.getElementById("printOrgName").textContent = state.orgName || "المؤسسة المالية";
  document.getElementById("printOrgDetails").textContent = state.orgDetails || "";
  document.getElementById("printDate").textContent = new Date().toLocaleDateString("ar-SA");
  document.getElementById("printLogoBox").innerHTML = state.logoDataUrl ? `<img src="${state.logoDataUrl}" alt="شعار" />` : (state.orgName || "م").slice(0, 1);

  document.getElementById("printSummaryBlock").innerHTML = document.getElementById("optSummary").checked
    ? `<div class="print-kpi"><small>المتبقي</small><strong>${rem.toFixed(2)}</strong></div>
       <div class="print-kpi"><small>الوارد</small><strong>${inc.toFixed(2)}</strong></div>
       <div class="print-kpi"><small>المصروفات</small><strong>${exp.toFixed(2)}</strong></div>
       <div class="print-kpi"><small>السحب النقدي</small><strong>${wit.toFixed(2)}</strong></div>`
    : "";

  let html = "";
  if (document.getElementById("optIncoming").checked) html += buildTxTableHtml("الحوالات الواردة", state.transactions.filter((t) => t.kind === "incoming"));
  if (document.getElementById("optExpenses").checked) html += buildTxTableHtml("المصروفات والفواتير", state.transactions.filter((t) => t.kind === "expense"));
  if (document.getElementById("optWithdrawals").checked) html += buildTxTableHtml("السحب النقدي", state.transactions.filter((t) => t.kind === "withdrawal"));
  if (document.getElementById("optCategoryStats").checked) {
    const totals = {};
    state.categories.forEach((c) => (totals[c.name] = 0));
    state.transactions.filter((t) => t.kind === "expense").forEach((t) => (totals[t.category] = (totals[t.category] || 0) + t.amount));
    const rows = state.categories.map((c) => `<tr><td>${c.name}</td><td>${(totals[c.name] || 0).toFixed(2)}</td></tr>`).join("");
    html += `<div class="print-section-title">إحصائيات المصروفات حسب التبويب</div><table><thead><tr><th>التبويب</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  if (sessionUser && sessionUser.role === "admin" && document.getElementById("optUsers").checked) {
    const rows = state.users.map((u) => `<tr><td>${u.username}</td><td>${u.role === "admin" ? "أدمن" : "مستخدم"}</td></tr>`).join("");
    html += `<div class="print-section-title">المستخدمون</div><table><thead><tr><th>المستخدم</th><th>الدور</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  document.getElementById("printSectionsContainer").innerHTML = html || "<p>لم يتم اختيار أي جدول.</p>";
  closeModal("exportPdfModal");
  setTimeout(() => window.print(), 120);
}

function openChangePasswordModal() { document.getElementById("pwdModal").classList.remove("hidden"); }
function openForgotAdminModal() { document.getElementById("forgotModal").classList.remove("hidden"); }
function closeModal(id) { document.getElementById(id).classList.add("hidden"); }

function submitChangePassword() {
  const cur = document.getElementById("pwdCurrent").value, nw = document.getElementById("pwdNew").value;
  const u = state.users.find((x) => x.username === sessionUser.username);
  if (!u || u.passwordHash !== btoa(cur)) return alert("كلمة المرور الحالية غير صحيحة.");
  if (!nw) return alert("أدخل كلمة المرور الجديدة.");
  u.passwordHash = btoa(nw); saveState(); closeModal("pwdModal"); alert("تم تحديث كلمة المرور.");
}

function sendAdminResetWhatsApp() {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  pendingReset = { code, expiresAt: Date.now() + 10 * 60 * 1000 };
  const msg = encodeURIComponent(`رمز استعادة كلمة سر الأدمن: ${code}\nصالح لمدة 10 دقائق.`);
  window.open(`https://wa.me/${state.recoveryPhone}?text=${msg}`, "_blank");
}

function applyAdminReset() {
  const code = document.getElementById("resetCodeInput").value.trim(), pass = document.getElementById("resetNewPassInput").value;
  if (!pendingReset || Date.now() > pendingReset.expiresAt) return alert("انتهت صلاحية الرمز، أرسل رمزاً جديداً.");
  if (code !== pendingReset.code) return alert("رمز التحقق غير صحيح.");
  if (!pass) return alert("أدخل كلمة السر الجديدة.");
  const admin = state.users.find((u) => u.role === "admin");
  admin.passwordHash = btoa(pass); pendingReset = null; saveState(); closeModal("forgotModal"); alert("تم تعيين كلمة سر الأدمن الجديدة.");
}

function buildSummaryText() {
  const { inc, exp, wit, rem } = getTotals();
  return `${state.orgName} - ملخص مالي\nالمتبقي: ${rem.toFixed(2)}\nالوارد: ${inc.toFixed(2)}\nالمصروفات: ${exp.toFixed(2)}\nالسحب النقدي: ${wit.toFixed(2)}`;
}

function sendUserSummaryWhatsApp() { window.open(`https://wa.me/?text=${encodeURIComponent(buildSummaryText())}`, "_blank"); }
function sendAdminReportWhatsApp() { window.open(`https://wa.me/${state.recoveryPhone}?text=${encodeURIComponent(buildSummaryText())}`, "_blank"); }

function renderAll() {
  applyTheme(); renderKPIs(); renderDynamicForms(); renderStats(); renderLedger();
  if (sessionUser && sessionUser.role === "admin") renderAdmin();
}

applyTheme();