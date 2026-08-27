"use strict";

/* ============================================================
   Flashcard — Telegram Mini App
   Spaced Repetition (Leitner) + 3 xil yodlash rejimi
   ============================================================ */

// ---------------- Telegram ----------------
const tg = (window.Telegram && window.Telegram.WebApp) || null;
if (tg) {
    try { tg.ready(); tg.expand(); } catch (e) { /* ignore */ }
}

const userId = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) || "default";
const userName = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.first_name) || "";

const KEYS = {
    cards: "fc_cards_" + userId,
    stats: "fc_stats_" + userId,
    sync: "fc_sync_" + userId,
};

// Spaced Repetition intervallari (kunlarda) — box darajasiga qarab
const INTERVALS = [0, 1, 2, 4, 7, 15, 30];
const LEVEL_LABELS = ["Yangi", "1 kun", "2 kun", "4 kun", "1 haf", "2 haf", "1 oy"];
const WEEKDAYS = ["Yak", "Du", "Se", "Cho", "Pay", "Jum", "Sha"];

// ---------------- State ----------------
const state = {
    cards: [],                    // {id, front, back, example, box, next, seen, correct, wrong, createdAt}
    stats: { streak: 0, lastStudy: null, daily: {}, totalAnswers: 0, totalCorrect: 0 },
    mode: "flip",                 // flip | test | write
    scope: "due",                 // due | new | all
    search: "",
    editingId: null,
    session: null,                // {queue, idx, answered, wrongs, flipped, checked, lastCorrect}
};

// ---------------- Yordamchilar ----------------
const $ = (id) => document.getElementById(id);

function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function todayStr(d) {
    const dt = d || new Date();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const day = String(dt.getDate()).padStart(2, "0");
    return dt.getFullYear() + "-" + m + "-" + day;
}

function addDaysStr(dateStr, n) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + n);
    return todayStr(dt);
}

function isDue(card) { return (card.next || todayStr()) <= todayStr(); }
function isNew(card) { return !card.seen; }
function isMastered(card) { return card.box >= 4; }

function normalizeText(s) {
    return String(s || "")
        .toLowerCase()
        .replace(/[.,!?;:'"()\-—–_]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
}

function haptic(kind) {
    try {
        if (!tg || !tg.HapticFeedback) return;
        if (kind === "ok" || kind === "error" || kind === "warning") {
            tg.HapticFeedback.notificationOccurred(kind);
        } else {
            tg.HapticFeedback.impactOccurred("light");
        }
    } catch (e) { /* ignore */ }
}

// ---------------- Toast ----------------
function toast(msg, type) {
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = msg;
    $("toastWrap").appendChild(el);
    setTimeout(() => el.remove(), 2600);
}

// ---------------- Telegram theme ----------------
function applyTheme() {
    const p = (tg && tg.themeParams) || {};
    const dark = (tg && tg.colorScheme) === "dark";
    const r = document.documentElement.style;

    r.setProperty("--bg", dark ? "#17181c" : "#eef1f6");
    r.setProperty("--card", dark ? "#222429" : "#ffffff");
    r.setProperty("--text", p.text_color || (dark ? "#f2f3f5" : "#1c1e21"));
    r.setProperty("--hint", p.hint_color || (dark ? "#8d949e" : "#8a929e"));
    r.setProperty("--accent", p.button_color || p.link_color || (dark ? "#63b0ff" : "#2481cc"));
    r.setProperty("--ok", dark ? "#3ec46d" : "#2eb85c");
    r.setProperty("--danger", dark ? "#ff6659" : "#e54d42");
    r.setProperty("--border", dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.08)");
    r.setProperty("--shadow", dark ? "0 2px 12px rgba(0,0,0,0.35)" : "0 2px 12px rgba(0,0,0,0.06)");

    // accent-ga bog'liq soft ranglar
    const accent = p.button_color || p.link_color || (dark ? "#63b0ff" : "#2481cc");
    r.setProperty("--accent-soft", hexToRgba(accent, 0.13));
    try {
        if (tg && tg.setHeaderColor) tg.setHeaderColor(dark ? "bg_color" : "secondary_bg_color");
        if (tg && tg.setBackgroundColor) tg.setBackgroundColor(dark ? "#17181c" : "#eef1f6");
    } catch (e) { /* ignore */ }
}

function hexToRgba(hex, a) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex));
    if (!m) return "rgba(51,144,236," + a + ")";
    return "rgba(" + parseInt(m[1], 16) + "," + parseInt(m[2], 16) + "," + parseInt(m[3], 16) + "," + a + ")";
}

// ---------------- Saqlash (localStorage + server) ----------------
function persistLocal() {
    try {
        localStorage.setItem(KEYS.cards, JSON.stringify(state.cards));
        localStorage.setItem(KEYS.stats, JSON.stringify(state.stats));
    } catch (e) { /* quota / private mode */ }
}

function loadLocal() {
    try {
        const c = localStorage.getItem(KEYS.cards);
        if (c) {
            const parsed = JSON.parse(c);
            if (Array.isArray(parsed)) state.cards = parsed.filter((x) => x && x.front && x.back);
        }
        const s = localStorage.getItem(KEYS.stats);
        if (s) {
            const parsed = JSON.parse(s);
            if (parsed && typeof parsed === "object") state.stats = Object.assign(state.stats, parsed);
        }
    } catch (e) { /* buzilgan ma'lumot — yangi boshlanadi */ }
}

function saveAll() {
    persistLocal();
    scheduleServerPush();
}

let pushTimer = null;
function scheduleServerPush() {
    if (!tg || !tg.initData) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(serverPush, 1500);
}

async function serverPush() {
    try {
        const res = await fetch("/api/cards/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                init_data: tg.initData,
                cards: state.cards,
                stats: state.stats,
            }),
        });
        const j = await res.json();
        if (j.ok && j.saved_at) localStorage.setItem(KEYS.sync, j.saved_at);
    } catch (e) { /* offline — localStorage bor */ }
}

async function serverPull() {
    if (!tg || !tg.initData) return;
    try {
        const res = await fetch("/api/cards/get", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ init_data: tg.initData }),
        });
        const j = await res.json();
        if (!j.ok || !j.data) return;
        const serverAt = new Date(j.data.saved_at || 0).getTime() || 0;
        const localAt = new Date(localStorage.getItem(KEYS.sync) || 0).getTime() || 0;
        if (serverAt > localAt) {
            if (Array.isArray(j.data.cards)) {
                state.cards = j.data.cards.filter((x) => x && x.front && x.back);
            }
            if (j.data.stats && typeof j.data.stats === "object") {
                state.stats = Object.assign({ streak: 0, lastStudy: null, daily: {}, totalAnswers: 0, totalCorrect: 0 }, j.data.stats);
            }
            localStorage.setItem(KEYS.sync, j.data.saved_at || "");
            persistLocal();
            renderAll();
        }
    } catch (e) { /* offline */ }
}

// ---------------- SRS (Spaced Repetition) ----------------
function applySRS(card, correct) {
    card.box = correct ? Math.min((card.box || 0) + 1, INTERVALS.length - 1) : 0;
    card.next = addDaysStr(todayStr(), INTERVALS[card.box]);
    card.seen = (card.seen || 0) + 1;
    if (correct) card.correct = (card.correct || 0) + 1;
    else card.wrong = (card.wrong || 0) + 1;
}

function touchDaily(correct) {
    const t = todayStr();
    const d = state.stats.daily[t] || { c: 0, t: 0 };
    d.t += 1;
    if (correct) d.c += 1;
    state.stats.daily[t] = d;
    state.stats.totalAnswers += 1;
    if (correct) state.stats.totalCorrect += 1;
}

function touchStreak() {
    const today = todayStr();
    if (state.stats.lastStudy === today) return;
    const yesterday = todayStr(new Date(Date.now() - 86400000));
    state.stats.streak = (state.stats.lastStudy === yesterday) ? (state.stats.streak || 0) + 1 : 1;
    state.stats.lastStudy = today;
}

// ---------------- Render: umumiy ----------------
function renderAll() {
    renderChips();
    renderCards();
    renderStudySetup();
    renderStats();
    $("streakNum").textContent = state.stats.streak || 0;
}

function filledCards() {
    return state.cards.filter((c) => c.front.trim() && c.back.trim());
}

function renderChips() {
    const cards = filledCards();
    $("chipTotal").textContent = cards.length;
    $("chipDue").textContent = cards.filter(isDue).length;
    $("chipMastered").textContent = cards.filter(isMastered).length;
}

// ---------------- Render: kartalar ro'yxati ----------------
function badgeOf(card) {
    if (isNew(card)) return '<span class="badge new">Yangi</span>';
    if (isMastered(card)) return '<span class="badge mastered">✓ ' + LEVEL_LABELS[card.box] + "</span>";
    return '<span class="badge learning">' + (LEVEL_LABELS[card.box] || "O'rganilmoqda") + "</span>";
}

function renderCards() {
    const list = $("cardsList");
    const q = state.search.trim().toLowerCase();
    const cards = filledCards().filter((c) =>
        !q ||
        (c.front || "").toLowerCase().includes(q) ||
        (c.back || "").toLowerCase().includes(q) ||
        (c.example || "").toLowerCase().includes(q)
    );

    $("emptyState").style.display = state.cards.length === 0 ? "block" : "none";
    list.innerHTML = "";

    if (cards.length === 0) {
        if (state.cards.length > 0) {
            list.innerHTML = '<div class="empty-text" style="text-align:center;padding:24px 0">🔍 Hech narsa topilmadi</div>';
        }
        return;
    }

    cards.forEach((card) => {
        const row = document.createElement("div");
        row.className = "card-row";
        row.innerHTML =
            '<div class="card-main">' +
            '<div class="card-front">' + escapeHtml(card.front) + "</div>" +
            '<div class="card-back">' + escapeHtml(card.back) + "</div>" +
            (card.example ? '<div class="card-example">' + escapeHtml(card.example) + "</div>" : "") +
            "</div>" +
            '<div class="card-side">' +
            badgeOf(card) +
            (isDue(card) ? '<div class="due-dot" title="Bugun takrorlash kerak"></div>' : "") +
            "</div>";

        // Tahrirlash — butun qatorga bosish
        row.addEventListener("click", () => {
            haptic("click");
            openCardModal(card);
        });

        list.appendChild(row);
    });
}

// ---------------- Render: yodlash sozlamalari ----------------
function queueFor(scope) {
    const cards = filledCards();
    if (scope === "new") return cards.filter(isNew);
    if (scope === "due") return cards.filter(isDue);
    return cards;
}

function renderStudySetup() {
    const due = queueFor("due").length;
    const fresh = queueFor("new").length;
    const all = queueFor("all").length;

    $("segDueCount").textContent = due;
    $("segNewCount").textContent = fresh;
    $("segAllCount").textContent = all;

    const queue = queueFor(state.scope);
    const btn = $("startSessionBtn");
    btn.disabled = queue.length === 0;
    btn.textContent = queue.length === 0 ? "🔒 Yodlash uchun so'z yo'q" : "▶️ Boshlash (" + queue.length + " so'z)";

    // Keyingi takrorlash haqida ma'lumot
    const nextDates = filledCards().filter((c) => c.next && c.next > todayStr()).map((c) => c.next).sort();
    if (due === 0 && nextDates.length > 0) {
        $("nextInfo").textContent = "🎉 Bugunga hamma so'z yodlandi! Keyingi takror: " + nextDates[0];
    } else if (due === 0 && all > 0) {
        $("nextInfo").textContent = "Yangi so'zlar qo'shsangiz — darhol yodlashni boshlaysiz.";
    } else {
        $("nextInfo").textContent = "Spaced Repetition: to'g'ri javoblar kamdan-kam, xatolar tez-tez takrorlanadi.";
    }
}

// ---------------- Render: statistika ----------------
function renderStats() {
    const cards = filledCards();
    $("statTotal").textContent = cards.length;
    $("statMastered").textContent = cards.filter(isMastered).length;
    $("statStreak").textContent = state.stats.streak || 0;
    $("statToday").textContent = (state.stats.daily[todayStr()] || { t: 0 }).t;

    // 7 kunlik grafik
    const chart = $("chart");
    chart.innerHTML = "";
    const days = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000);
        days.push({ key: todayStr(d), label: WEEKDAYS[d.getDay()], val: (state.stats.daily[todayStr(d)] || { t: 0 }).t });
    }
    const max = Math.max(...days.map((d) => d.val), 1);
    days.forEach((d, i) => {
        const col = document.createElement("div");
        col.className = "chart-col";
        const h = Math.max(d.val > 0 ? 6 : 3, Math.round((d.val / max) * 100));
        col.innerHTML =
            '<div class="chart-val">' + (d.val > 0 ? d.val : "") + "</div>" +
            '<div class="chart-bar' + (i === 6 ? " today" : "") + '" style="height:' + h + '%"></div>' +
            '<div class="chart-day">' + d.label + "</div>";
        chart.appendChild(col);
    });

    // Daraja taqsimoti
    const boxes = { new: 0, learning: 0, mastered: 0 };
    cards.forEach((c) => {
        if (isNew(c)) boxes.new += 1;
        else if (isMastered(c)) boxes.mastered += 1;
        else boxes.learning += 1;
    });
    const total = Math.max(cards.length, 1);
    const bars = [
        { name: "Yangi", cls: "new", n: boxes.new },
        { name: "O'rganilmoqda", cls: "learning", n: boxes.learning },
        { name: "O'rganilgan", cls: "mastered", n: boxes.mastered },
    ];
    $("levelBars").innerHTML = bars.map((b) =>
        '<div class="level-row">' +
        '<span class="level-name">' + b.name + "</span>" +
        '<div class="level-track"><div class="level-fill ' + b.cls + '" style="width:' + Math.round((b.n / total) * 100) + '%"></div></div>' +
        '<span class="level-count">' + b.n + "</span>" +
        "</div>"
    ).join("");
}

// ---------------- Sessiya ----------------
function startSession(queue, isRetry) {
    if (!queue || queue.length === 0) {
        toast("Yodlash uchun so'z yo'q", "bad");
        return;
    }
    state.session = {
        queue: shuffle(queue),
        idx: 0,
        answered: 0,
        correctCount: 0,
        wrongs: [],
        isRetry: !!isRetry,
    };
    haptic("click");
    openOverlay("sessionOverlay");
    showBackButton();
    displayCurrent();
}

function currentCard() {
    return state.session.queue[state.session.idx];
}

function displayCurrent() {
    const s = state.session;
    const card = currentCard();
    if (!card) { finishSession(); return; }

    $("sessCounter").textContent = (s.idx + 1) + " / " + s.queue.length;
    $("sessProgress").style.width = Math.round((s.idx / s.queue.length) * 100) + "%";

    // rejimlarni ko'rsatish
    $("modeFlip").style.display = state.mode === "flip" ? "flex" : "none";
    $("modeTest").style.display = state.mode === "test" ? "flex" : "none";
    $("modeWrite").style.display = state.mode === "write" ? "flex" : "none";

    if (state.mode === "flip") {
        s.flipped = false;
        $("flipInner").classList.remove("flipped");
        $("flipFront").textContent = card.front;
        $("flipBack").textContent = card.back;
        $("flipExample").textContent = card.example || "";
        $("flipExample").style.display = card.example ? "block" : "none";
    } else if (state.mode === "test") {
        buildTestOptions(card);
        $("testFront").textContent = card.front;
        $("testExample").textContent = card.example || "";
        $("testExample").style.display = card.example ? "block" : "none";
        $("testFeedback").textContent = "";
        $("testFeedback").className = "test-feedback";
    } else {
        $("writeFront").textContent = card.front;
        $("writeExample").textContent = card.example || "";
        $("writeExample").style.display = card.example ? "block" : "none";
        const input = $("writeInput");
        input.value = "";
        input.disabled = false;
        input.focus();
        $("writeFeedback").textContent = "";
        $("writeFeedback").className = "write-feedback";
        $("writeCheckBtn").textContent = "Tekshirish";
        $("writeCheckBtn").dataset.state = "check";
    }
}

function recordAnswer(card, correct) {
    const s = state.session;
    s.answered += 1;
    if (correct) s.correctCount += 1;
    else if (!s.wrongs.some((c) => c.id === card.id)) s.wrongs.push(card);

    applySRS(card, correct);
    touchDaily(correct);
    touchStreak();
    saveAll();
}

function advance() {
    const s = state.session;
    if (s.idx + 1 >= s.queue.length) finishSession();
    else { s.idx += 1; displayCurrent(); }
}

// -------- Flip rejimi --------
function onFlipAnswer(correct) {
    const card = currentCard();
    if (!card) return;
    recordAnswer(card, correct);
    haptic(correct ? "ok" : "error");
    advance();
}

// -------- Test rejimi --------
function buildTestOptions(card) {
    const others = shuffle(
        filledCards()
            .filter((c) => c.id !== card.id && normalizeText(c.back) !== normalizeText(card.back))
            .map((c) => c.back)
    ).slice(0, 3);

    const options = shuffle([card.back, ...others]);
    const wrap = $("testOptions");
    wrap.innerHTML = "";
    options.forEach((opt) => {
        const btn = document.createElement("button");
        btn.className = "option-btn";
        btn.textContent = opt;
        btn.addEventListener("click", () => {
            const correct = normalizeText(opt) === normalizeText(card.back);
            wrap.querySelectorAll(".option-btn").forEach((b) => {
                b.disabled = true;
                if (normalizeText(b.textContent) === normalizeText(card.back)) b.classList.add("correct");
            });
            if (!correct) btn.classList.add("wrong");
            const fb = $("testFeedback");
            fb.textContent = correct ? "✅ To'g'ri!" : "❌ To'g'ri javob: " + card.back;
            fb.className = "test-feedback " + (correct ? "ok" : "bad");
            haptic(correct ? "ok" : "error");
            recordAnswer(card, correct);
            setTimeout(advance, correct ? 700 : 1300);
        });
        wrap.appendChild(btn);
    });
}

// -------- Yozish rejimi --------
function onWriteCheck() {
    const s = state.session;
    const card = currentCard();
    if (!card) return;
    const btn = $("writeCheckBtn");

    if (btn.dataset.state === "next") {
        btn.dataset.state = "check";
        advance();
        return;
    }

    const given = $("writeInput").value;
    if (!given.trim()) {
        toast("Javobni yozing", "bad");
        return;
    }

    const correct = normalizeText(given) === normalizeText(card.back);
    $("writeInput").disabled = true;
    const fb = $("writeFeedback");
    fb.textContent = correct ? "✅ To'g'ri!" : "❌ To'g'ri javob: " + card.back;
    fb.className = "write-feedback " + (correct ? "ok" : "bad");
    btn.textContent = "Keyingi →";
    btn.dataset.state = "next";
    haptic(correct ? "ok" : "error");
    recordAnswer(card, correct);
}

// -------- Sessiya tugadi --------
function finishSession() {
    const s = state.session;
    if (!s) return;
    const total = s.answered;
    const pct = total > 0 ? Math.round((s.correctCount / total) * 100) : 0;

    $("resScore").textContent = pct + "%";
    $("resCorrect").textContent = s.correctCount;
    $("resWrong").textContent = total - s.correctCount;
    $("resStreak").textContent = state.stats.streak || 0;

    // Ring
    const ring = $("ringFill");
    const C = 2 * Math.PI * 52;
    ring.style.strokeDashoffset = String(C * (1 - pct / 100));
    ring.className.baseVal = "ring-fill" + (pct < 50 ? " low" : pct < 80 ? " mid" : "");

    // Xabar
    const msg = $("resMessage");
    if (pct === 100) { msg.textContent = "🎉 Ajoyib! Barcha so'zlarni bilasiz!"; msg.className = "message-box good"; }
    else if (pct >= 80) { msg.textContent = "👏 Zo'r natija! Ozgina mashq qilsangiz bo'ldi."; msg.className = "message-box good"; }
    else if (pct >= 50) { msg.textContent = "💪 Yaxshi! Xato so'zlarni takrorlab chiqing."; msg.className = "message-box mid"; }
    else { msg.textContent = "😕 Bu safar omad kelmadi. Xatolarni takrorlaymizmi?"; msg.className = "message-box bad"; }

    // Xatolar ro'yxati
    const wp = $("wrongPanel");
    if (s.wrongs.length > 0) {
        wp.style.display = "block";
        $("wrongList").innerHTML = s.wrongs.map((c) =>
            '<div class="wrong-item"><b>' + escapeHtml(c.front) + "</b> — <span>" + escapeHtml(c.back) + "</span></div>"
        ).join("");
        $("resRetryBtn").disabled = false;
    } else {
        wp.style.display = "none";
        $("resRetryBtn").disabled = true;
    }

    closeOverlay("sessionOverlay");
    openOverlay("resultsOverlay");
    haptic(pct >= 80 ? "ok" : "warning");
}

function endSession() {
    state.session = null;
    closeOverlay("sessionOverlay");
    closeOverlay("resultsOverlay");
    hideBackButton();
    renderAll();
}

// ---------------- Overlay / BackButton ----------------
function openOverlay(id) { $(id).classList.add("open"); }
function closeOverlay(id) { $(id).classList.remove("open"); }

function showBackButton() {
    try { if (tg && tg.BackButton) { tg.BackButton.show(); } } catch (e) { /* ignore */ }
}
function hideBackButton() {
    try { if (tg && tg.BackButton) { tg.BackButton.hide(); } } catch (e) { /* ignore */ }
}

// ---------------- Karta modali ----------------
function openCardModal(card) {
    state.editingId = card ? card.id : null;
    $("modalTitle").textContent = card ? "✏️ So'zni tahrirlash" : "➕ Yangi so'z";
    $("mFront").value = card ? card.front : "";
    $("mBack").value = card ? card.back : "";
    $("mExample").value = card ? (card.example || "") : "";
    $("modalBackdrop").classList.add("open");
    setTimeout(() => $("mFront").focus(), 250);
}

function closeCardModal() {
    state.editingId = null;
    $("modalBackdrop").classList.remove("open");
}

function saveCardFromModal() {
    const front = $("mFront").value.trim();
    const back = $("mBack").value.trim();
    const example = $("mExample").value.trim();

    if (!front || !back) {
        toast("So'z va tarjimani to'ldiring", "bad");
        return;
    }
    if (front.length > 120 || back.length > 200 || example.length > 200) {
        toast("Matn juda uzun", "bad");
        return;
    }

    if (state.editingId) {
        const card = state.cards.find((c) => c.id === state.editingId);
        if (card) { card.front = front; card.back = back; card.example = example; }
        toast("Saqlandi ✅", "ok");
    } else {
        state.cards.push({
            id: uid(), front, back, example,
            box: 0, next: todayStr(), seen: 0, correct: 0, wrong: 0,
            createdAt: new Date().toISOString(),
        });
        toast("So'z qo'shildi 🎉", "ok");
    }
    haptic("ok");
    closeCardModal();
    saveAll();
    renderAll();
}

// ---------------- Import / Export ----------------
function doImport() {
    const raw = $("importText").value.trim();
    if (!raw) { toast("JSON malumot kiriting", "bad"); return; }

    let items;
    try { items = JSON.parse(raw); } catch (e) { toast("JSON formati xato", "bad"); return; }
    if (items && Array.isArray(items.cards)) items = items.cards;
    if (!Array.isArray(items)) { toast("Massiv kutilgan edi", "bad"); return; }

    const existing = new Set(state.cards.map((c) => normalizeText(c.front) + "|" + normalizeText(c.back)));
    let added = 0, skipped = 0;

    items.forEach((it) => {
        const front = String((it && it.front) || "").trim();
        const back = String((it && it.back) || "").trim();
        if (!front || !back) { skipped += 1; return; }
        const key = normalizeText(front) + "|" + normalizeText(back);
        if (existing.has(key)) { skipped += 1; return; }
        existing.add(key);
        state.cards.push({
            id: uid(), front, back,
            example: String(it.example || "").trim().slice(0, 200),
            box: Number(it.box) || 0,
            next: String(it.next || todayStr()),
            seen: Number(it.seen) || 0,
            correct: Number(it.correct) || 0,
            wrong: Number(it.wrong) || 0,
            createdAt: new Date().toISOString(),
        });
        added += 1;
    });

    $("importText").value = "";
    $("importBackdrop").classList.remove("open");
    saveAll();
    renderAll();
    toast(added + " so'z import qilindi" + (skipped ? " (" + skipped + " o'tkazildi)" : ""), "ok");
}

function doExport() {
    if (state.cards.length === 0) { toast("Eksport qilish uchun so'z yo'q", "bad"); return; }
    const payload = {
        exported_at: new Date().toISOString(),
        cards: filledCards(),
    };
    try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "flashcards-" + todayStr() + ".json";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        toast("Fayl yuklab olindi 📤", "ok");
    } catch (e) {
        // Telegram ichida download bloklangan bo'lishi mumkin — clipboard orqali
        $("importText").value = JSON.stringify(payload);
        $("importBackdrop").classList.add("open");
        toast("Fayl yuklab bo'lmadi — JSON ochilgan oynada, nusxa oling");
    }
}

// ---------------- View almashtirish ----------------
function switchView(viewId) {
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === viewId));
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === viewId));
    $("fabBtn").classList.toggle("visible", viewId === "view-cards");
    haptic("click");
}

// ---------------- Hodisalar ----------------
function bindEvents() {
    // Nav
    document.querySelectorAll(".nav-btn").forEach((btn) => {
        btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // FAB / bo'sh holat
    $("fabBtn").addEventListener("click", () => { haptic("click"); openCardModal(null); });
    $("emptyAddBtn").addEventListener("click", () => openCardModal(null));

    // Qidiruv
    $("searchInput").addEventListener("input", (e) => {
        state.search = e.target.value;
        renderCards();
    });

    // Rejim tanlash
    document.querySelectorAll(".mode-card").forEach((card) => {
        card.addEventListener("click", () => {
            document.querySelectorAll(".mode-card").forEach((c) => c.classList.remove("selected"));
            card.classList.add("selected");
            state.mode = card.dataset.mode;
            haptic("click");
        });
    });

    // Scope tanlash
    document.querySelectorAll(".seg-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("selected"));
            btn.classList.add("selected");
            state.scope = btn.dataset.scope;
            renderStudySetup();
            haptic("click");
        });
    });

    // Sessiya
    $("startSessionBtn").addEventListener("click", () => startSession(queueFor(state.scope), false));
    $("sessExit").addEventListener("click", endSession);

    // Flip
    $("flipCard").addEventListener("click", () => {
        const inner = $("flipInner");
        inner.classList.toggle("flipped");
        haptic("click");
    });
    $("btnKnow").addEventListener("click", () => onFlipAnswer(true));
    $("btnDontKnow").addEventListener("click", () => onFlipAnswer(false));

    // Test options dinamik (buildTestOptions ichida)

    // Yozish
    $("writeCheckBtn").addEventListener("click", onWriteCheck);
    $("writeInput").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            onWriteCheck();
        }
    });

    // Natijalar
    $("resRetryBtn").addEventListener("click", () => {
        const wrongs = state.session ? state.session.wrongs : [];
        if (wrongs.length === 0) return;
        closeOverlay("resultsOverlay");
        openOverlay("sessionOverlay");
        startSession(wrongs, true);
    });
    $("resDoneBtn").addEventListener("click", endSession);

    // Telegram BackButton
    try {
        if (tg && tg.BackButton) tg.BackButton.onClick(endSession);
    } catch (e) { /* ignore */ }

    // Karta modali
    $("mSave").addEventListener("click", saveCardFromModal);
    $("mCancel").addEventListener("click", closeCardModal);
    $("modalBackdrop").addEventListener("click", (e) => {
        if (e.target === $("modalBackdrop")) closeCardModal();
    });
    $("mFront").addEventListener("keydown", (e) => { if (e.key === "Enter") $("mBack").focus(); });
    $("mBack").addEventListener("keydown", (e) => { if (e.key === "Enter") $("mExample").focus(); });
    $("mExample").addEventListener("keydown", (e) => { if (e.key === "Enter") saveCardFromModal(); });

    // Import / Export
    $("importBtn").addEventListener("click", () => $("importBackdrop").classList.add("open"));
    $("importCancel").addEventListener("click", () => $("importBackdrop").classList.remove("open"));
    $("importConfirm").addEventListener("click", doImport);
    $("importFile").addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => { $("importText").value = String(reader.result || ""); };
        reader.readAsText(file);
    });
    $("exportBtn").addEventListener("click", doExport);

    // Tozalash (ikki bosish bilan tasdiqlash)
    let clearArmed = false, clearTimer = null;
    $("clearAllBtn").addEventListener("click", () => {
        if (state.cards.length === 0) { toast("Allaqachon bo'sh", "ok"); return; }
        if (!clearArmed) {
            clearArmed = true;
            $("clearAllBtn").textContent = "⚠️ Rostdan o'chirish?";
            clearTimer = setTimeout(() => {
                clearArmed = false;
                $("clearAllBtn").textContent = "🗑️ Tozalash";
            }, 3000);
        } else {
            clearTimeout(clearTimer);
            clearArmed = false;
            $("clearAllBtn").textContent = "🗑️ Tozalash";
            state.cards = [];
            saveAll();
            renderAll();
            toast("Barcha so'zlar o'chirildi", "ok");
        }
    });
}

// ---------------- Boshlash ----------------
function init() {
    applyTheme();
    if (userName) $("subtitle").textContent = "Salom, " + userName + "! So'z yodlashga tayyormisiz?";
    loadLocal();
    bindEvents();
    renderAll();
    switchView("view-cards");
    serverPull();
}

document.addEventListener("DOMContentLoaded", init);
