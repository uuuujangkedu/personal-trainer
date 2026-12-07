const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { URL } = require("url");

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = path.join(ROOT_DIR, "data");
const TOKENS_FILE = path.join(DATA_DIR, "tokens.json");
const PLAN_FILE = path.join(DATA_DIR, "plan.json");
const CUSTOM_SCHEDULE_FILE = path.join(DATA_DIR, "schedule.json");
const NOTIFICATIONS_FILE = path.join(DATA_DIR, "notifications.json");
const COACH_HISTORY_FILE = path.join(DATA_DIR, "coach-history.json");
const COACH_SETTINGS_FILE = path.join(DATA_DIR, "coach-settings.json");
const GOALS_FILE = path.join(DATA_DIR, "goals.json");
const SCHEDULE_FILE = path.join(ROOT_DIR, "schedule.json");

loadEnv(path.join(ROOT_DIR, ".env"));

const PORT = Number(process.env.PORT) || 3000;
const CLIENT_ID = process.env.STRAVA_CLIENT_ID || "";
const CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET || "";
const BASE_URL = (process.env.BASE_URL || "").replace(/\/+$/, "");
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const AVAILABLE_GEMINI_MODELS = [
  { id: "gemini-4-neon", label: "Gemini 4 Neon" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite" },
];
const APP_USERNAME = process.env.APP_USERNAME || "riszki";
const APP_PASSWORD = process.env.APP_PASSWORD || "";
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHash("sha256").update(`${CLIENT_SECRET}:${APP_PASSWORD}:pt-coach`).digest("hex");
const CONTACT_NAME = process.env.CONTACT_NAME || "Riszki Fadhillah";
const CONTACT_URL =
  process.env.CONTACT_URL ||
  "mailto:riszkifadhillah22@gmail.com?subject=Tertarik%20Personal%20Trainer%20AI";
const CONTACT_LABEL = process.env.CONTACT_LABEL || "Hubungi Saya";
const ZEPP_MCP_DIR = process.env.ZEPP_MCP_DIR || path.join(os.homedir(), "zepp-mcp");
const ZEPP_BRIDGE_SCRIPT = path.join(ROOT_DIR, "scripts", "zepp-bridge.py");
const SESSION_COOKIE_NAME = "pt_session";
const OAUTH_STATE_COOKIE = "pt_oauth_state";
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const loginAttempts = new Map();

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const DEFAULT_PLAN = {
  autoProgress: true,
  weeklyDistanceKm: 18,
  weeklyElevationM: 200,
  weeklySessions: 4,
  goalName: "Ultra Trail 57 km D+6.405 (5 Jun 2027)",
  preferredLongRunDay: "Sesuai Shift OFF",
};

const DEFAULT_NOTIFICATIONS = {
  browserEnabled: false,
  reminderTime: "04:15",
  telegramEnabled: false,
  telegramBotToken: "",
  telegramChatId: "",
  lastSentDate: "",
};

const DEFAULT_GOALS = [
  {
    id: "g-w4-base",
    title: "5 km Stabil Pace 5:45/km (Kalibrasi Base)",
    horizon: "short",
    targetDate: "2027-01-10",
    targetDistanceKm: 5,
    targetPaceSec: 345,
    notes: "Bangun efisiensi aerobik & turunkan HR sebelum blok Build 1.",
    manualDone: false,
  },
  {
    id: "g-5k-p5",
    title: "5 km Pace 5:00/km (Sub-25 Menit)",
    horizon: "mid",
    targetDate: "2027-02-28",
    targetDistanceKm: 5,
    targetPaceSec: 300,
    notes: "Tes kecepatan di minggu Deload W12 setelah sesi tempo & interval Build 1.",
    manualDone: false,
  },
  {
    id: "g-10k-p5",
    title: "10 km Pace 5:00/km (Sub-50 Menit)",
    horizon: "mid",
    targetDate: "2027-03-28",
    targetDistanceKm: 10,
    targetPaceSec: 300,
    notes: "Tes opsional di akhir Build 2 (W16) jika pemulihan aman & tidak mengganggu long run.",
    manualDone: false,
  },
  {
    id: "g-ultra-57k",
    title: "A-Goal: Finish Kuat Ultra Trail 57 km D+6.405",
    horizon: "long",
    targetDate: "2027-06-05",
    targetDistanceKm: 57,
    targetPaceSec: null,
    notes: "Prioritas utama (W26). Fokus daya tahan, tanjakan, fueling, dan manajemen shift.",
    manualDone: false,
  },
  {
    id: "g-5k-p4",
    title: "Post-Race: 5 km & 10 km Menuju Pace 4:xx",
    horizon: "long",
    targetDate: "2027-10-31",
    targetDistanceKm: 5,
    targetPaceSec: 270,
    notes: "Blok road speed khusus 12-16 minggu setelah pulih penuh dari Ultra Trail 5 Jun.",
    manualDone: false,
  },
];

let dashboardCache = {
  timestamp: 0,
  data: null,
};

let zeppCache = {
  timestamp: 0,
  data: null,
  authBlockedUntil: 0,
};

function loadEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data, sensitive = false) {
  ensureDataDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), {
    encoding: "utf8",
    ...(sensitive ? { mode: 0o600 } : {}),
  });
}

function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) return { allowed: true, retryAfterSec: 0 };
  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogin(ip) {
  loginAttempts.delete(ip);
}

function getSecurityHeaders() {
  return {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
  };
}

function isSameOriginPost(req) {
  if (req.method !== "POST") return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const reqHost = req.headers.host;
    const baseHost = BASE_URL ? new URL(BASE_URL).host : null;
    return originHost === reqHost || (baseHost && originHost === baseHost);
  } catch {
    return false;
  }
}

function isAuthEnabled() {
  return Boolean(APP_PASSWORD && APP_PASSWORD !== "ganti_password_aman_anda");
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function createSessionToken(username) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC;
  const payload = Buffer.from(JSON.stringify({ u: username, exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  if (!safeEqual(sig, expectedSig)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

function isOwnerAuthenticated(req) {
  if (!isAuthEnabled()) return true;
  const cookies = parseCookies(req);
  return Boolean(verifySessionToken(cookies[SESSION_COOKIE_NAME]));
}

function requireOwner(req, res) {
  if (isOwnerAuthenticated(req)) return true;
  sendJson(res, 401, { error: "auth_required", message: "Silakan login sebagai Owner terlebih dahulu." });
  return false;
}

function isZeppConfigured() {
  const envPath = path.join(ZEPP_MCP_DIR, ".env");
  if (!fs.existsSync(envPath)) return false;
  try {
    const content = fs.readFileSync(envPath, "utf8");
    const emailMatch = content.match(/^ZEPP_EMAIL=(.+)$/m);
    const passMatch = content.match(/^ZEPP_PASSWORD=(.+)$/m);
    if (!emailMatch || !passMatch) return false;
    const email = emailMatch[1].trim().replace(/^["']|["']$/g, "");
    const pass = passMatch[1].trim().replace(/^["']|["']$/g, "");
    return Boolean(email && pass && !email.includes("example.com") && !pass.includes("your-password"));
  } catch {
    return false;
  }
}

function getDemoZeppSummary() {
  const todayStr = getJakartaDateStr();
  return {
    ok: true,
    demo: true,
    configured: true,
    latest: {
      date: todayStr,
      sleepHours: 6.4,
      deepMin: 78,
      remMin: 92,
      lightMin: 214,
      efficiency: 89,
      readiness: 76,
      hrvMs: 54,
      restingHr: 53,
      bodyCharge: 71,
      stressAvg: 34,
      spo2: 97,
      steps: 6420,
    },
    recentNights: [
      { date: todayStr, sleepHours: 6.4, deepMin: 78, remMin: 92, readiness: 76, hrvMs: 54 },
    ],
    fetchedAt: new Date().toISOString(),
  };
}

function fetchZeppSummary(forceRefresh = false) {
  if (!isZeppConfigured()) {
    return Promise.resolve({
      ok: false,
      configured: false,
      error: "Zepp belum dikonfigurasi (isi ZEPP_EMAIL & ZEPP_PASSWORD di ~/zepp-mcp/.env).",
    });
  }
  const now = Date.now();
  if (zeppCache.authBlockedUntil > now) {
    return Promise.resolve(zeppCache.data);
  }
  if (!forceRefresh && zeppCache.data && now - zeppCache.timestamp < 15 * 60 * 1000) {
    return Promise.resolve(zeppCache.data);
  }

  const localBin = path.join(os.homedir(), ".local", "bin");
  const uvBin = fs.existsSync(path.join(localBin, "uv")) ? path.join(localBin, "uv") : "uv";
  const childEnv = {
    ...process.env,
    PATH: `${localBin}${path.delimiter}${process.env.PATH || ""}`,
  };

  return new Promise((resolve) => {
    execFile(
      uvBin,
      ["--directory", ZEPP_MCP_DIR, "run", "python", ZEPP_BRIDGE_SCRIPT],
      { env: childEnv, timeout: 25000, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const fallback = {
            ok: false,
            configured: true,
            error: `Gagal menjalankan zepp-mcp: ${String(stderr || err.message || "").slice(0, 220)}`,
          };
          zeppCache = { timestamp: Date.now(), data: fallback, authBlockedUntil: 0 };
          return resolve(fallback);
        }
        try {
          const parsed = JSON.parse(String(stdout || "").trim());
          zeppCache = {
            timestamp: Date.now(),
            data: parsed,
            authBlockedUntil: parsed.authError ? Date.now() + 60 * 60 * 1000 : 0,
          };
          return resolve(parsed);
        } catch {
          const fallback = { ok: false, configured: true, error: "Output zepp-bridge tidak valid." };
          zeppCache = { timestamp: Date.now(), data: fallback, authBlockedUntil: 0 };
          return resolve(fallback);
        }
      }
    );
  });
}

function getAvailableGeminiModels() {
  const list = [...AVAILABLE_GEMINI_MODELS];
  if (GEMINI_MODEL && !list.some((m) => m.id === GEMINI_MODEL)) {
    list.unshift({ id: GEMINI_MODEL, label: GEMINI_MODEL });
  }
  return list;
}

function getActiveGeminiModel() {
  const saved = readJson(COACH_SETTINGS_FILE, null);
  const allowed = new Set(getAvailableGeminiModels().map((m) => m.id));
  if (saved && typeof saved.model === "string" && allowed.has(saved.model)) {
    return saved.model;
  }
  return GEMINI_MODEL;
}

function isAiConfigured() {
  return Boolean(GEMINI_API_KEY && GEMINI_API_KEY !== "your_gemini_api_key_here");
}

function isConfigured() {
  return Boolean(
    CLIENT_ID &&
      CLIENT_SECRET &&
      CLIENT_ID !== "your_client_id_here" &&
      CLIENT_SECRET !== "your_client_secret_here"
  );
}

function getLanUrls(port) {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

function getRequestBaseUrl(req) {
  if (BASE_URL) return BASE_URL;
  const proto = req.headers["x-forwarded-proto"] || "http";
  const host = req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...getSecurityHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

async function getValidAccessToken() {
  const tokens = readJson(TOKENS_FILE);
  if (!tokens || !tokens.access_token) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (tokens.expires_at && tokens.expires_at - nowSec > 120) {
    return tokens.access_token;
  }

  if (!tokens.refresh_token || !isConfigured()) {
    return tokens.access_token;
  }

  const response = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gagal refresh token Strava (${response.status}): ${errText}`);
  }

  const refreshed = await response.json();
  const updated = {
    ...tokens,
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || tokens.refresh_token,
    expires_at: refreshed.expires_at,
  };
  writeJson(TOKENS_FILE, updated, true);
  return updated.access_token;
}

async function stravaGet(endpoint, accessToken) {
  const response = await fetch(`https://www.strava.com/api/v3${endpoint}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const text = await response.text();
    const err = new Error(`Strava API error (${response.status}): ${text}`);
    err.status = response.status;
    throw err;
  }
  return response.json();
}

function getJakartaTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${map.hour}:${map.minute}`,
  };
}

function getJakartaDateStr(date = new Date()) {
  return getJakartaTimeParts(date).dateStr;
}

function loadGoals(useDefaultOnly = false) {
  if (useDefaultOnly) return DEFAULT_GOALS.map((g) => ({ ...g }));
  const saved = readJson(GOALS_FILE, null);
  if (Array.isArray(saved) && saved.length > 0) return saved;
  return DEFAULT_GOALS.map((g) => ({ ...g }));
}

function parsePaceToSec(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  const str = String(raw).trim();
  const match = str.match(/^(\d{1,2}):(\d{2})$/);
  if (match) {
    const mins = Number(match[1]);
    const secs = Number(match[2]);
    if (secs < 60 && mins > 0) return mins * 60 + secs;
  }
  const asNum = Number(str);
  if (Number.isFinite(asNum) && asNum > 0) {
    return asNum < 30 ? Math.round(asNum * 60) : Math.round(asNum);
  }
  return null;
}

function evaluateGoals(goals, activities) {
  const runs = (activities || []).filter(
    (a) => /run/i.test(a.sport_type || a.type || "") && a.distance > 0 && a.average_speed > 0
  );

  return goals.map((g) => {
    const distKm = Number(g.targetDistanceKm) || 0;
    const targetPaceSec = g.targetPaceSec ? Number(g.targetPaceSec) : null;
    let bestPaceSec = null;
    let bestActivityName = null;
    let bestActivityDate = null;
    let maxDistKm = 0;

    for (const r of runs) {
      const rKm = (r.distance || 0) / 1000;
      if (rKm > maxDistKm) maxDistKm = rKm;
      if (distKm > 0 && rKm >= distKm * 0.96) {
        const paceSec = Math.round(1000 / r.average_speed);
        if (bestPaceSec === null || paceSec < bestPaceSec) {
          bestPaceSec = paceSec;
          bestActivityName = r.name || "Run";
          bestActivityDate = String(r.start_date_local || r.start_date || "").slice(0, 10);
        }
      }
    }

    let autoAchieved = false;
    if (distKm > 0 && targetPaceSec) {
      autoAchieved = bestPaceSec !== null && bestPaceSec <= targetPaceSec;
    } else if (distKm > 0 && !targetPaceSec) {
      autoAchieved = bestPaceSec !== null;
    }

    const achieved = Boolean(g.manualDone || autoAchieved);
    const gapSec =
      targetPaceSec && bestPaceSec !== null ? bestPaceSec - targetPaceSec : null;

    return {
      ...g,
      achieved,
      autoAchieved,
      bestPaceSec,
      bestActivityName,
      bestActivityDate,
      gapSec,
    };
  });
}

function loadSchedule(useBundledOnly = false) {
  const bundled = readJson(SCHEDULE_FILE, {
    raceName: "Ultra Trail 57 km D+6.405",
    raceDate: "2027-06-05",
    totalWeeks: 26,
    weeklyTargets: {},
    days: [],
  });
  if (!useBundledOnly) {
    const custom = readJson(CUSTOM_SCHEDULE_FILE);
    if (custom && Array.isArray(custom.days) && custom.days.length > 0) {
      return {
        ...custom,
        weeklyTargets: custom.weeklyTargets || bundled.weeklyTargets || {},
        isCustom: true,
      };
    }
  }
  return { ...bundled, isCustom: false };
}

const ID_MONTHS = {
  jan: "01", feb: "02", mar: "03", apr: "04", mei: "05", may: "05",
  jun: "06", jul: "07", agu: "08", aug: "08", sep: "09", okt: "10",
  oct: "10", nov: "11", des: "12", dec: "12",
};

function parseFlexibleDate(raw) {
  const val = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const parts = val.split(/\s+/);
  if (parts.length >= 3) {
    const day = parts[0].padStart(2, "0");
    const mon = ID_MONTHS[parts[1].slice(0, 3).toLowerCase()];
    const year = parts[2];
    if (mon && /^\d{4}$/.test(year)) return `${year}-${mon}-${day}`;
  }
  return "";
}

function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseScheduleUpload({ filename, content, raceName, raceDate }) {
  const text = String(content || "").trim();
  if (!text) throw new Error("File kosong.");

  if (/\.json$/i.test(filename || "") || text.startsWith("{") || text.startsWith("[")) {
    const parsed = JSON.parse(text);
    const days = Array.isArray(parsed) ? parsed : parsed.days;
    if (!Array.isArray(days) || days.length === 0) {
      throw new Error("Format JSON harus memiliki array 'days' yang tidak kosong.");
    }
    const weeks = new Set(days.map((d) => d.week).filter(Boolean));
    return {
      raceName: raceName || parsed.raceName || "Training Plan Kustom",
      raceDate: raceDate || parsed.raceDate || days[days.length - 1].date || "2027-06-05",
      totalWeeks: parsed.totalWeeks || weeks.size || 1,
      days,
    };
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const days = [];
  for (const line of lines) {
    const cols = parseCsvLine(line);
    if (cols.length < 8) continue;
    const week = (cols[2] || "").trim();
    const isoDate = parseFlexibleDate(cols[0]);
    if (!isoDate || !/^W\d+/i.test(week)) continue;
    const clean = (v) => {
      const s = String(v || "").trim();
      return s === "-" ? "" : s;
    };
    days.push({
      date: isoDate,
      dateLabel: cols[0].trim(),
      day: (cols[1] || "").trim(),
      week: week.toUpperCase(),
      phase: clean(cols[3]) || "DELOAD / CHECKPOINT",
      shift: clean(cols[4]) || "OFF",
      longRun: clean(cols[5]),
      quality: clean(cols[6]),
      easy: clean(cols[7]),
      strength: clean(cols[8]),
      notes: clean(cols[9]),
    });
  }

  if (days.length === 0) {
    throw new Error("Tidak ditemukan baris jadwal valid (pastikan format CSV sesuai kolom Training Plan).");
  }
  const weeks = new Set(days.map((d) => d.week));
  return {
    raceName: raceName || "Training Plan (Upload CSV)",
    raceDate: raceDate || days[days.length - 1].date,
    totalWeeks: weeks.size,
    days,
  };
}

function buildDailyNotificationMessage() {
  const schedule = loadSchedule();
  const todayStr = getJakartaDateStr();
  const entry = schedule.days.find((d) => d.date === todayStr) || schedule.days[0];
  if (!entry) {
    return {
      title: "Personal Trainer — Pengingat Harian",
      body: "Belum ada jadwal latihan untuk hari ini. Cek Strava dan tetap aktif!",
    };
  }
  const workout = describeScheduleWorkout(entry);
  const strength = entry.strength ? ` + ${entry.strength}` : "";
  const title = `${entry.week} (${entry.phase}) • Shift ${entry.shift}`;
  const lines = [
    `Jadwal ${entry.day}, ${entry.dateLabel}:`,
    `${workout}${strength}`,
  ];
  if (entry.notes) lines.push(`Catatan: ${entry.notes}`);
  return { title, body: lines.join("\n") };
}

async function sendTelegramMessage(botToken, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Telegram API error (${res.status}): ${errText}`);
  }
  return res.json();
}

async function getCoachContext() {
  const plan = readJson(PLAN_FILE, DEFAULT_PLAN);
  const schedule = loadSchedule();
  const todayStr = getJakartaDateStr();
  const todayEntry = schedule.days.find((d) => d.date === todayStr) || schedule.days[0] || null;
  const currentWeek = todayEntry ? todayEntry.week : "W1";
  const weekDays = schedule.days.filter((d) => d.week === currentWeek);

  let recentActivities = [];
  if (dashboardCache.data?.activities) {
    recentActivities = dashboardCache.data.activities.slice(0, 12);
  } else {
    try {
      const token = await getValidAccessToken();
      if (token) {
        recentActivities = await stravaGet("/athlete/activities?per_page=12", token);
      }
    } catch {
      // Fallback to empty activities if Strava unreachable
    }
  }

  const compactActivities = recentActivities.map((a) => ({
    date: String(a.start_date_local || a.start_date || "").slice(0, 10),
    name: a.name,
    type: a.sport_type || a.type,
    km: Number(((a.distance || 0) / 1000).toFixed(2)),
    movingMin: Math.round((a.moving_time || 0) / 60),
    elevM: Math.round(a.total_elevation_gain || 0),
    avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    maxHr: a.max_heartrate ? Math.round(a.max_heartrate) : null,
  }));

  const zepp = isZeppConfigured() ? await fetchZeppSummary(false) : null;
  const goals = evaluateGoals(loadGoals(false), recentActivities);

  return {
    todayStr,
    currentWeek,
    raceName: schedule.raceName,
    raceDate: schedule.raceDate,
    plan,
    goals,
    todayEntry,
    weekDays,
    recentActivities: compactActivities,
    zeppRecovery: zepp && zepp.ok ? { latest: zepp.latest, recentNights: zepp.recentNights } : null,
  };
}

async function callGemini({ systemInstruction, contents, jsonMode = false, model = null }) {
  if (!isAiConfigured()) {
    const err = new Error("GEMINI_API_KEY belum diisi di file .env server.");
    err.status = 400;
    throw err;
  }

  const activeModel = model || getActiveGeminiModel();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    activeModel
  )}:generateContent`;

  const payload = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: jsonMode ? 0.3 : 0.6,
      ...(jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`Gemini API error (${res.status}): ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const replyText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (!replyText) {
    throw new Error("Respons AI kosong.");
  }
  return replyText;
}

function describeScheduleWorkout(entry) {
  if (!entry) return "Belum ada jadwal";
  const parts = [];
  if (entry.longRun) parts.push(entry.longRun);
  if (entry.quality) parts.push(entry.quality);
  if (entry.easy) parts.push(entry.easy);
  return parts.join(" • ") || "Rest / Recovery";
}

function getMondayStart(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diff);
  return d;
}

function buildCoachingInsights(activities, plan, options = {}) {
  const now = new Date();
  const weekStart = getMondayStart(now);
  const prevWeekStart = new Date(weekStart);
  prevWeekStart.setDate(prevWeekStart.getDate() - 7);

  const runs = activities.filter((a) => /run/i.test(a.sport_type || a.type || ""));

  let thisWeekDistM = 0;
  let thisWeekTimeS = 0;
  let thisWeekElevM = 0;
  let thisWeekSessions = 0;
  let prevWeekDistM = 0;

  const dailyBuckets = [0, 0, 0, 0, 0, 0, 0];

  for (const act of activities) {
    const actDate = new Date(act.start_date_local || act.start_date);
    if (actDate >= weekStart) {
      thisWeekSessions += 1;
      thisWeekTimeS += act.moving_time || 0;
      thisWeekElevM += act.total_elevation_gain || 0;
      if (/run/i.test(act.sport_type || act.type || "")) {
        thisWeekDistM += act.distance || 0;
        const jsDay = actDate.getDay();
        const monIdx = jsDay === 0 ? 6 : jsDay - 1;
        dailyBuckets[monIdx] += (act.distance || 0) / 1000;
      }
    } else if (actDate >= prevWeekStart && actDate < weekStart) {
      if (/run/i.test(act.sport_type || act.type || "")) {
        prevWeekDistM += act.distance || 0;
      }
    }
  }

  const thisWeekKm = Number((thisWeekDistM / 1000).toFixed(2));
  const prevWeekKm = Number((prevWeekDistM / 1000).toFixed(2));
  const todayStr = getJakartaDateStr(now);
  const schedule = loadSchedule(Boolean(options.useBundledSchedule));
  const todayEntry = schedule.days.find((d) => d.date === todayStr) || schedule.days[0] || null;
  const currentWeek = todayEntry ? todayEntry.week : "W1";
  const weekTarget = schedule.weeklyTargets?.[currentWeek] || null;
  const useAutoTarget = plan.autoProgress !== false && Boolean(weekTarget);
  const targetKm = useAutoTarget ? Number(weekTarget.km) : Number(plan.weeklyDistanceKm) || 18;
  const targetElevM = useAutoTarget ? Number(weekTarget.elevM) : Number(plan.weeklyElevationM) || 200;
  const targetSessions = useAutoTarget ? Number(weekTarget.sessions) : Number(plan.weeklySessions) || 4;
  const remainingKm = Math.max(0, Number((targetKm - thisWeekKm).toFixed(1)));
  const progressPct = Math.min(100, Math.round((thisWeekKm / Math.max(1, targetKm)) * 100));
  const elevProgressPct = Math.min(100, Math.round((thisWeekElevM / Math.max(1, targetElevM)) * 100));

  const lastActivity = activities[0] || null;
  const lastRun = runs[0] || null;
  const lastActivityDateStr = lastActivity
    ? String(lastActivity.start_date_local || lastActivity.start_date || "").slice(0, 10)
    : null;
  const daysSinceLast = lastActivityDateStr
    ? Math.max(
        0,
        Math.round(
          (new Date(`${todayStr}T00:00:00+07:00`).getTime() -
            new Date(`${lastActivityDateStr}T00:00:00+07:00`).getTime()) /
            86400000
        )
      )
    : null;

  const recentRunsWithHr = runs.slice(0, 6).filter((r) => r.average_heartrate);
  const avgHr = recentRunsWithHr.length
    ? Math.round(
        recentRunsWithHr.reduce((sum, r) => sum + r.average_heartrate, 0) / recentRunsWithHr.length
      )
    : null;

  const recentRunsWithSpeed = runs.slice(0, 6).filter((r) => r.average_speed > 0);
  const avgPaceSec = recentRunsWithSpeed.length
    ? Math.round(
        1000 /
          (recentRunsWithSpeed.reduce((sum, r) => sum + r.average_speed, 0) /
            recentRunsWithSpeed.length)
      )
    : null;

  // Build Strava activity lookup by local date (YYYY-MM-DD)
  const activityByDate = new Map();
  for (const act of activities) {
    const dateKey = String(act.start_date_local || act.start_date || "").slice(0, 10);
    if (!dateKey) continue;
    if (!activityByDate.has(dateKey)) activityByDate.set(dateKey, []);
    activityByDate.get(dateKey).push(act);
  }

  const weekDays = schedule.days
    .filter((d) => d.week === currentWeek)
    .map((d) => {
      const dayActs = activityByDate.get(d.date) || [];
      const totalKm = dayActs.reduce((sum, a) => sum + (a.distance || 0) / 1000, 0);
      return {
        ...d,
        workoutSummary: describeScheduleWorkout(d),
        completed: dayActs.length > 0,
        loggedKm: Number(totalKm.toFixed(2)),
        loggedCount: dayActs.length,
        isToday: d.date === todayStr,
      };
    });

  const raceDateMs = new Date(`${schedule.raceDate}T00:00:00+07:00`).getTime();
  const todayMs = new Date(`${todayStr}T00:00:00+07:00`).getTime();
  const raceCountdownDays = Math.max(0, Math.round((raceDateMs - todayMs) / 86400000));

  // Determine next workout recommendation (prioritize 26-week shift-aware schedule)
  let nextWorkout;
  const todayActs = activityByDate.get(todayStr) || [];

  if (todayEntry) {
    const workoutText = describeScheduleWorkout(todayEntry);
    const strengthText = todayEntry.strength ? ` + ${todayEntry.strength}` : "";
    const isCompletedToday = todayActs.length > 0;
    const todayIndex = schedule.days.findIndex((d) => d.date === todayEntry.date);
    const tomorrowEntry = todayIndex >= 0 ? schedule.days[todayIndex + 1] : null;

    if (isCompletedToday && tomorrowEntry) {
      nextWorkout = {
        title: `Selesai Hari Ini! Besok (${tomorrowEntry.day}): ${describeScheduleWorkout(tomorrowEntry)}`,
        badge: `${todayEntry.week} • ${todayEntry.phase}`,
        duration: `${todayEntry.shift} (Tercatat ${(todayActs.reduce((s, a) => s + (a.distance || 0), 0) / 1000).toFixed(2)} km)`,
        intensity: tomorrowEntry.strength || `Shift besok: ${tomorrowEntry.shift}`,
        reason: tomorrowEntry.notes || todayEntry.notes,
      };
    } else {
      nextWorkout = {
        title: `${workoutText}${strengthText}`,
        badge: `${todayEntry.week} • ${todayEntry.phase}`,
        duration: todayEntry.shift || "-",
        intensity: todayEntry.strength || "Tidak ada sesi strength",
        reason: todayEntry.notes || "Ikuti aturan shift dan jaga usaha di zona target.",
      };
    }
  } else {
    const lastRunKm = lastRun ? (lastRun.distance || 0) / 1000 : 0;
    const lastRunHr = lastRun?.average_heartrate || 0;

    if (!lastActivity || daysSinceLast >= 4) {
      nextWorkout = {
        title: "Easy Shakeout Run 3–5 km",
        badge: "Mulai Kembali",
        duration: "25–35 menit",
        intensity: "Zona 2 (HR santai, bisa ngobrol)",
        reason:
          daysSinceLast === null
            ? "Belum ada aktivitas tercatat baru-baru ini. Mulai dengan lari ringan untuk membangun ritme."
            : `Sudah ${daysSinceLast} hari sejak aktivitas terakhir Anda. Lari ringan membantu adaptasi sendi dan kardio tanpa stres berlebih.`,
      };
    } else if (lastRunKm >= 12 || lastRunHr >= 170) {
      nextWorkout = {
        title: "Recovery Walk / Easy Jog 20–30 menit",
        badge: "Pemulihan",
        duration: "20–30 menit",
        intensity: "Zona 1–2 (< 140 bpm)",
        reason: `Sesi lari terakhir cukup intens (${lastRunKm.toFixed(1)} km${
          lastRunHr ? `, avg HR ${Math.round(lastRunHr)} bpm` : ""
        }). Fokus pemulihan aktif agar otot siap untuk sesi berikutnya.`,
      };
    } else if (progressPct >= 100) {
      nextWorkout = {
        title: "Cross-Training / Core & Mobility 25 menit",
        badge: "Target Tercapai",
        duration: "25 menit",
        intensity: "Ringan – Sedang",
        reason: `Target mingguan ${targetKm} km sudah tercapai (${thisWeekKm} km). Jaga kebugaran dengan latihan kekuatan inti atau mobilitas.`,
      };
    } else {
      nextWorkout = {
        title: "Steady Aerobic Run 5 km + 4x Strides",
        badge: "Bangun Konsistensi",
        duration: "30–40 menit",
        intensity: "Zona 2–3 + sprint ringan 15 detik di akhir",
        reason: `Volume minggu ini ${thisWeekKm} dari ${targetKm} km. Lari aerobik terukur menjaga ritme sekaligus melatih efisiensi langkah.`,
      };
    }
  }

  let loadNote = "Volume mingguan terjaga dengan baik.";
  if (prevWeekKm > 0) {
    const ratio = thisWeekKm / prevWeekKm;
    if (ratio > 1.3) {
      loadNote = `Volume minggu ini (${thisWeekKm} km) naik >30% dibanding minggu lalu (${prevWeekKm} km). Pertimbangkan menjaga intensitas tetap ringan.`;
    } else if (ratio < 0.5 && now.getDay() >= 4) {
      loadNote = `Volume minggu ini (${thisWeekKm} km) masih lebih rendah dari minggu lalu (${prevWeekKm} km). Masih ada waktu untuk 1–2 sesi ringan.`;
    }
  }

  const evaluatedGoals = evaluateGoals(loadGoals(Boolean(options.useBundledSchedule)), activities);

  return {
    weekly: {
      distanceKm: thisWeekKm,
      prevWeekDistanceKm: prevWeekKm,
      targetKm,
      targetElevM,
      elevProgressPct,
      remainingKm,
      progressPct,
      sessions: thisWeekSessions,
      targetSessions,
      autoProgress: useAutoTarget,
      targetWeek: currentWeek,
      targetPhase: weekTarget?.phase || todayEntry?.phase || "",
      movingTimeSec: thisWeekTimeS,
      elevationM: Math.round(thisWeekElevM),
      dailyRunKm: dailyBuckets.map((v) => Number(v.toFixed(2))),
    },
    metrics: {
      daysSinceLast,
      avgHr,
      avgPaceSec,
    },
    nextWorkout,
    loadNote,
    goals: evaluatedGoals,
    schedule: {
      raceName: schedule.raceName,
      raceDate: schedule.raceDate,
      raceCountdownDays,
      totalWeeks: schedule.totalWeeks,
      currentWeek,
      today: todayEntry,
      weekDays,
    },
  };
}

function getDemoDashboard(plan) {
  const now = Date.now();
  const day = 86400000;
  const activities = [
    {
      id: 101,
      name: "Afternoon Run (Demo)",
      type: "Run",
      sport_type: "Run",
      start_date_local: new Date(now - 1 * day).toISOString(),
      distance: 5060.8,
      moving_time: 2021,
      elapsed_time: 2024,
      total_elevation_gain: 60,
      average_speed: 2.504,
      max_speed: 4.82,
      average_heartrate: 160.3,
      max_heartrate: 188,
      kilojoules: 514.4,
    },
    {
      id: 102,
      name: "Evening Run (Demo)",
      type: "Run",
      sport_type: "Run",
      start_date_local: new Date(now - 3 * day).toISOString(),
      distance: 5061.1,
      moving_time: 1866,
      elapsed_time: 1885,
      total_elevation_gain: 41,
      average_speed: 2.712,
      max_speed: 5.94,
      average_heartrate: 157.6,
      max_heartrate: 173,
      kilojoules: 527.1,
    },
    {
      id: 103,
      name: "Morning Trail Run (Demo)",
      type: "Run",
      sport_type: "TrailRun",
      start_date_local: new Date(now - 6 * day).toISOString(),
      distance: 14018.5,
      moving_time: 10608,
      elapsed_time: 11432,
      total_elevation_gain: 538.3,
      average_speed: 1.322,
      max_speed: 4.06,
      average_heartrate: 126.5,
      max_heartrate: 160,
    },
    {
      id: 104,
      name: "Night Workout (Demo)",
      type: "Workout",
      sport_type: "Workout",
      start_date_local: new Date(now - 8 * day).toISOString(),
      distance: 0,
      moving_time: 1800,
      elapsed_time: 1800,
      total_elevation_gain: 0,
      average_speed: 0,
      average_heartrate: 118,
      max_heartrate: 135,
    },
  ];

  return {
    demo: true,
    athlete: {
      id: 0,
      firstname: "Demo",
      lastname: "Athlete",
      username: "demo_runner",
      city: "Jakarta",
      country: "Indonesia",
      premium: true,
    },
    stats: {
      recent_run_totals: { count: 6, distance: 19792.2, moving_time: 9025, elevation_gain: 165 },
      ytd_run_totals: { count: 154, distance: 1112507, moving_time: 547182, elevation_gain: 18067.8 },
      all_run_totals: { count: 168, distance: 1192604.1, moving_time: 583342, elevation_gain: 18339.8 },
    },
    activities,
    plan,
    coaching: buildCoachingInsights(activities, plan, { useBundledSchedule: true }),
    fetchedAt: new Date().toISOString(),
  };
}

function serveStatic(req, res, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  } catch {
    res.writeHead(400, getSecurityHeaders());
    res.end("Bad Request");
    return;
  }
  if (decodedPath.includes("\0")) {
    res.writeHead(400, getSecurityHeaders());
    res.end("Bad Request");
    return;
  }
  const fullPath = path.resolve(PUBLIC_DIR, `.${decodedPath}`);
  const publicPrefix = PUBLIC_DIR.endsWith(path.sep) ? PUBLIC_DIR : PUBLIC_DIR + path.sep;
  if (!fullPath.startsWith(publicPrefix)) {
    res.writeHead(403, getSecurityHeaders());
    res.end("Forbidden");
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(err.code === "ENOENT" ? 404 : 500, getSecurityHeaders());
      res.end(err.code === "ENOENT" ? "Not found" : "Server error");
      return;
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, {
      ...getSecurityHeaders(),
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, getRequestBaseUrl(req));
  const pathname = reqUrl.pathname;

  try {
    if (!isSameOriginPost(req)) {
      return sendJson(res, 403, { error: "Cross-origin POST tidak diizinkan." });
    }
    if (pathname === "/api/status" && req.method === "GET") {
      const authenticated = isOwnerAuthenticated(req);
      const tokens = authenticated ? readJson(TOKENS_FILE) : null;
      return sendJson(res, 200, {
        authEnabled: isAuthEnabled(),
        authenticated,
        configured: isConfigured(),
        connected: Boolean(tokens && tokens.access_token),
        aiConfigured: isAiConfigured(),
        aiModel: getActiveGeminiModel(),
        zeppConfigured: isZeppConfigured(),
        athlete: authenticated ? tokens?.athlete || null : null,
        lanUrls: authenticated ? getLanUrls(PORT) : [],
        port: PORT,
        contact: {
          name: CONTACT_NAME,
          url: CONTACT_URL,
          label: CONTACT_LABEL,
        },
      });
    }

    if (pathname === "/api/auth/login" && req.method === "POST") {
      if (!isAuthEnabled()) {
        return sendJson(res, 200, { ok: true, authenticated: true });
      }
      const ip = getClientIp(req);
      const limit = checkLoginRateLimit(ip);
      if (!limit.allowed) {
        return sendJson(res, 429, {
          error: `Terlalu banyak percobaan login. Coba lagi dalam ${Math.ceil(limit.retryAfterSec / 60)} menit.`,
        });
      }
      const body = await readBody(req);
      const inputUser = String(body.username || "").trim();
      const inputPass = String(body.password || "");
      const userOk = Boolean(inputUser) && safeEqual(inputUser.toLowerCase(), APP_USERNAME.toLowerCase());
      const passOk = safeEqual(inputPass, APP_PASSWORD);
      if (!userOk || !passOk) {
        recordFailedLogin(ip);
        return sendJson(res, 401, { error: "Username atau password salah." });
      }
      clearFailedLogin(ip);
      const token = createSessionToken(APP_USERNAME);
      const isHttps =
        req.headers["x-forwarded-proto"] === "https" || BASE_URL.startsWith("https://");
      const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(
        token
      )}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}${
        isHttps ? "; Secure" : ""
      }`;
      res.writeHead(200, {
        ...getSecurityHeaders(),
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": cookie,
        "Cache-Control": "no-store",
      });
      return res.end(JSON.stringify({ ok: true, authenticated: true }));
    }

    if (pathname === "/api/auth/logout" && req.method === "POST") {
      res.writeHead(200, {
        ...getSecurityHeaders(),
        "Content-Type": "application/json; charset=utf-8",
        "Set-Cookie": `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
        "Cache-Control": "no-store",
      });
      return res.end(JSON.stringify({ ok: true, authenticated: false }));
    }

    if (pathname === "/auth/strava" && req.method === "GET") {
      if (!requireOwner(req, res)) return;
      if (!isConfigured()) {
        res.writeHead(400, { ...getSecurityHeaders(), "Content-Type": "text/plain; charset=utf-8" });
        return res.end("STRAVA_CLIENT_ID dan STRAVA_CLIENT_SECRET belum diisi di file .env");
      }
      const oauthState = crypto.randomBytes(24).toString("hex");
      const isHttps =
        req.headers["x-forwarded-proto"] === "https" || BASE_URL.startsWith("https://");
      const stateCookie = `${OAUTH_STATE_COOKIE}=${oauthState}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${
        isHttps ? "; Secure" : ""
      }`;
      const redirectUri = `${getRequestBaseUrl(req)}/auth/callback`;
      const authUrl = new URL("https://www.strava.com/oauth/authorize");
      authUrl.searchParams.set("client_id", CLIENT_ID);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("approval_prompt", "force");
      authUrl.searchParams.set("scope", "read,activity:read_all");
      authUrl.searchParams.set("state", oauthState);
      res.writeHead(302, {
        ...getSecurityHeaders(),
        "Set-Cookie": stateCookie,
        Location: authUrl.toString(),
      });
      return res.end();
    }

    if (pathname === "/auth/callback" && req.method === "GET") {
      if (!requireOwner(req, res)) return;
      const code = reqUrl.searchParams.get("code");
      const error = reqUrl.searchParams.get("error");
      const queryState = reqUrl.searchParams.get("state") || "";
      const cookieState = parseCookies(req)[OAUTH_STATE_COOKIE] || "";
      const clearStateCookie = `${OAUTH_STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
      if (!cookieState || !safeEqual(cookieState, queryState)) {
        res.writeHead(302, {
          ...getSecurityHeaders(),
          "Set-Cookie": clearStateCookie,
          Location: "/?auth_error=invalid_oauth_state",
        });
        return res.end();
      }
      if (error || !code) {
        res.writeHead(302, {
          ...getSecurityHeaders(),
          "Set-Cookie": clearStateCookie,
          Location: `/?auth_error=${encodeURIComponent(error || "missing_code")}`,
        });
        return res.end();
      }
      const tokenRes = await fetch("https://www.strava.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          code,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) {
        res.writeHead(302, {
          ...getSecurityHeaders(),
          "Set-Cookie": clearStateCookie,
          Location: "/?auth_error=strava_token_exchange_failed",
        });
        return res.end();
      }
      const tokenData = await tokenRes.json();
      writeJson(
        TOKENS_FILE,
        {
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          expires_at: tokenData.expires_at,
          athlete: tokenData.athlete,
        },
        true
      );
      dashboardCache = { timestamp: 0, data: null };
      res.writeHead(302, {
        ...getSecurityHeaders(),
        "Set-Cookie": clearStateCookie,
        Location: "/?connected=1",
      });
      return res.end();
    }

    if (pathname === "/api/disconnect" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      if (fs.existsSync(TOKENS_FILE)) fs.unlinkSync(TOKENS_FILE);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/plan" && req.method === "GET") {
      if (!requireOwner(req, res)) return;
      const plan = readJson(PLAN_FILE, DEFAULT_PLAN);
      return sendJson(res, 200, plan);
    }

    if (pathname === "/api/goals" && req.method === "GET") {
      if (!requireOwner(req, res)) return;
      const acts = dashboardCache.data?.activities || [];
      return sendJson(res, 200, { goals: evaluateGoals(loadGoals(false), acts) });
    }

    if (pathname === "/api/goals" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const title = String(body.title || "").trim().slice(0, 100);
      if (!title) return sendJson(res, 400, { error: "Nama target wajib diisi." });
      const horizon = ["short", "mid", "long"].includes(body.horizon) ? body.horizon : "short";
      const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate || "") ? body.targetDate : "";
      const targetDistanceKm = body.targetDistanceKm ? Math.max(0, Number(body.targetDistanceKm)) : null;
      const targetPaceSec = parsePaceToSec(body.targetPace);
      const notes = String(body.notes || "").trim().slice(0, 200);

      const current = loadGoals(false);
      const newGoal = {
        id: `g-${Date.now().toString(36)}`,
        title,
        horizon,
        targetDate,
        targetDistanceKm: targetDistanceKm || null,
        targetPaceSec,
        notes,
        manualDone: false,
      };
      const next = [...current, newGoal];
      writeJson(GOALS_FILE, next);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, { ok: true, goal: newGoal, goals: next });
    }

    if (pathname === "/api/goals/toggle" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const id = String(body.id || "");
      const next = loadGoals(false).map((g) => (g.id === id ? { ...g, manualDone: !g.manualDone } : g));
      writeJson(GOALS_FILE, next);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, { ok: true, goals: next });
    }

    if (pathname === "/api/goals/delete" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const id = String(body.id || "");
      const next = loadGoals(false).filter((g) => g.id !== id);
      writeJson(GOALS_FILE, next);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, { ok: true, goals: next });
    }

    if (pathname === "/api/goals/reset" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      if (fs.existsSync(GOALS_FILE)) fs.unlinkSync(GOALS_FILE);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, { ok: true, goals: DEFAULT_GOALS });
    }

    if (pathname === "/api/schedule" && req.method === "GET") {
      const schedule = isOwnerAuthenticated(req)
        ? loadSchedule()
        : readJson(SCHEDULE_FILE, {
            raceName: "Ultra Trail 57 km D+6.405",
            raceDate: "2027-06-05",
            totalWeeks: 26,
            days: [],
          });
      const weekFilter = reqUrl.searchParams.get("week");
      const days = weekFilter ? schedule.days.filter((d) => d.week === weekFilter) : schedule.days;
      return sendJson(res, 200, {
        raceName: schedule.raceName,
        raceDate: schedule.raceDate,
        totalWeeks: schedule.totalWeeks,
        isCustom: Boolean(schedule.isCustom),
        days,
      });
    }

    if (pathname === "/api/schedule/upload" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const parsed = parseScheduleUpload(body);
      writeJson(CUSTOM_SCHEDULE_FILE, parsed);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, {
        ok: true,
        count: parsed.days.length,
        totalWeeks: parsed.totalWeeks,
        firstDate: parsed.days[0].date,
        lastDate: parsed.days[parsed.days.length - 1].date,
        raceName: parsed.raceName,
      });
    }

    if (pathname === "/api/schedule/reset" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      if (fs.existsSync(CUSTOM_SCHEDULE_FILE)) fs.unlinkSync(CUSTOM_SCHEDULE_FILE);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/schedule/template.csv" && req.method === "GET") {
      const templatePath = path.join(PUBLIC_DIR, "training-plan-template.csv");
      const content = fs.readFileSync(templatePath, "utf8");
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="training-plan-template.csv"',
        "Cache-Control": "no-store",
      });
      return res.end(content);
    }

    if (pathname === "/api/notifications" && req.method === "GET") {
      if (!requireOwner(req, res)) return;
      const cfg = readJson(NOTIFICATIONS_FILE, DEFAULT_NOTIFICATIONS);
      return sendJson(res, 200, {
        browserEnabled: Boolean(cfg.browserEnabled),
        reminderTime: cfg.reminderTime || "04:15",
        telegramEnabled: Boolean(cfg.telegramEnabled),
        telegramChatId: cfg.telegramChatId || "",
        hasTelegramToken: Boolean(cfg.telegramBotToken),
        lastSentDate: cfg.lastSentDate || "",
        preview: buildDailyNotificationMessage(),
      });
    }

    if (pathname === "/api/notifications" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const current = readJson(NOTIFICATIONS_FILE, DEFAULT_NOTIFICATIONS);
      const updated = {
        ...current,
        browserEnabled: Boolean(body.browserEnabled),
        reminderTime: /^\d{2}:\d{2}$/.test(body.reminderTime || "") ? body.reminderTime : current.reminderTime,
        telegramEnabled: Boolean(body.telegramEnabled),
        telegramChatId: String(body.telegramChatId ?? current.telegramChatId).trim(),
        telegramBotToken: body.telegramBotToken ? String(body.telegramBotToken).trim() : current.telegramBotToken,
      };
      writeJson(NOTIFICATIONS_FILE, updated, true);
      return sendJson(res, 200, {
        ok: true,
        browserEnabled: updated.browserEnabled,
        reminderTime: updated.reminderTime,
        telegramEnabled: updated.telegramEnabled,
        telegramChatId: updated.telegramChatId,
        hasTelegramToken: Boolean(updated.telegramBotToken),
      });
    }

    if (pathname === "/api/notifications/test" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const cfg = readJson(NOTIFICATIONS_FILE, DEFAULT_NOTIFICATIONS);
      if (!cfg.telegramBotToken || !cfg.telegramChatId) {
        return sendJson(res, 400, { error: "Isi Telegram Bot Token dan Chat ID terlebih dahulu." });
      }
      const msg = buildDailyNotificationMessage();
      await sendTelegramMessage(cfg.telegramBotToken, cfg.telegramChatId, `🏃 ${msg.title}\n\n${msg.body}`);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/zepp" && req.method === "GET") {
      if (reqUrl.searchParams.get("demo") === "1") {
        return sendJson(res, 200, getDemoZeppSummary());
      }
      if (!requireOwner(req, res)) return;
      const forceRefresh = reqUrl.searchParams.get("refresh") === "1";
      const zepp = await fetchZeppSummary(forceRefresh);
      return sendJson(res, 200, zepp);
    }

    if (pathname === "/api/coach/history" && req.method === "GET") {
      if (!requireOwner(req, res)) return;
      const history = readJson(COACH_HISTORY_FILE, []);
      return sendJson(res, 200, {
        aiConfigured: isAiConfigured(),
        model: getActiveGeminiModel(),
        availableModels: getAvailableGeminiModels(),
        history,
      });
    }

    if (pathname === "/api/coach/model" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const requested = String(body.model || "").trim();
      const allowed = new Set(getAvailableGeminiModels().map((m) => m.id));
      if (!allowed.has(requested)) {
        return sendJson(res, 400, { error: "Model AI tidak valid." });
      }
      writeJson(COACH_SETTINGS_FILE, { model: requested });
      return sendJson(res, 200, { ok: true, model: requested });
    }

    if (pathname === "/api/coach/clear" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      writeJson(COACH_HISTORY_FILE, []);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/coach/chat" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const userMessage = String(body.message || "").trim();
      if (!userMessage) return sendJson(res, 400, { error: "Pesan tidak boleh kosong." });

      const ctx = await getCoachContext();
      const history = readJson(COACH_HISTORY_FILE, []);
      const systemInstruction = [
        "Kamu adalah AI Personal Running & Ultra-Trail Coach pribadi dalam Bahasa Indonesia.",
        "Jawab ringkas, praktis, empatik, dan berbasis data Strava serta aturan kerja shift 2-2-2 (PAGI 08-20, MALAM 20-08, OFF).",
        "Aturan shift penting: H+1 pasca malam = pemulihan ringan/mobilitas; OFF ke-2 = Long Run/Key Day; MALAM 2 = Z1 sangat ringan atau REST.",
        `Konteks hari ini (${ctx.todayStr} WIB), target race: ${ctx.raceName} (${ctx.raceDate}), minggu berjalan: ${ctx.currentWeek}.`,
        `Pengaturan target mingguan aktif (auto/manual): ${JSON.stringify(ctx.plan)}`,
        `Target Short/Mid/Long-Term & progres Strava saat ini: ${JSON.stringify(ctx.goals)}`,
        `Jadwal minggu ini: ${JSON.stringify(ctx.weekDays)}`,
        `Aktivitas Strava terakhir: ${JSON.stringify(ctx.recentActivities)}`,
        ctx.zeppRecovery
          ? `Data pemulihan Zepp/Amazfit (tidur, HRV, readiness, resting HR, body charge): ${JSON.stringify(ctx.zeppRecovery)}`
          : "Data Zepp/Amazfit belum terhubung.",
      ].join("\n");

      const recentHistory = history.slice(-10).map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.text }],
      }));
      recentHistory.push({ role: "user", parts: [{ text: userMessage }] });

      const reply = await callGemini({ systemInstruction, contents: recentHistory });
      const updatedHistory = [
        ...history,
        { role: "user", text: userMessage, at: new Date().toISOString() },
        { role: "assistant", text: reply, at: new Date().toISOString() },
      ].slice(-30);
      writeJson(COACH_HISTORY_FILE, updatedHistory);

      return sendJson(res, 200, { reply, history: updatedHistory });
    }

    if (pathname === "/api/coach/adapt-week" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const conditionNote = String(body.note || "Sesuaikan jadwal minggu ini berdasarkan aktivitas Strava terakhir.").trim();
      const ctx = await getCoachContext();

      const systemInstruction = [
        "Kamu adalah AI Ultra-Trail Running Coach yang menyesuaikan jadwal latihan minggu berjalan secara realistis dan aman.",
        "WAJIB patuhi aturan shift kerja 2-2-2: PAGI 08-20 (lari 04:30-06:00), MALAM 20-08 hari ke-1 (sore 16:00-17:30), MALAM hari ke-2 (Z1 ringan/REST), OFF ke-1 pasca malam (recovery/mobilitas), OFF ke-2 (Long Run/Key Day).",
        "Jangan mengubah tanggal atau shift. Hanya sesuaikan kolom longRun, quality, easy, strength, dan notes untuk hari-hari dari hari ini sampai akhir minggu berjalan.",
        'Kembalikan HANYA JSON valid dengan format: {"summary": "penjelasan singkat perubahan dalam Bahasa Indonesia", "updates": [{"date": "YYYY-MM-DD", "longRun": "", "quality": "", "easy": "", "strength": "", "notes": ""}]}',
      ].join("\n");

      const prompt = [
        `Tanggal hari ini (WIB): ${ctx.todayStr}`,
        `Target race: ${ctx.raceName} (${ctx.raceDate})`,
        `Pengaturan target mingguan aktif (auto/manual): ${JSON.stringify(ctx.plan)}`,
        `Target Short/Mid/Long-Term (jaga keseimbangan dengan A-Goal ultra trail): ${JSON.stringify(ctx.goals)}`,
        `Catatan/kondisi atlet: ${conditionNote}`,
        `Jadwal minggu ${ctx.currentWeek} saat ini: ${JSON.stringify(ctx.weekDays)}`,
        `Aktivitas Strava terakhir: ${JSON.stringify(ctx.recentActivities)}`,
        ctx.zeppRecovery
          ? `Data pemulihan Zepp/Amazfit (tidur, HRV, readiness, resting HR): ${JSON.stringify(ctx.zeppRecovery)}`
          : "Data Zepp/Amazfit belum terhubung.",
      ].join("\n");

      const rawJson = await callGemini({
        systemInstruction,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        jsonMode: true,
      });

      const parsed = JSON.parse(rawJson);
      if (!parsed || !Array.isArray(parsed.updates)) {
        throw new Error("Format penyesuaian jadwal dari AI tidak valid.");
      }

      const schedule = loadSchedule();
      const allowedDates = new Set(ctx.weekDays.filter((d) => d.date >= ctx.todayStr).map((d) => d.date));
      const updateMap = new Map();
      for (const u of parsed.updates) {
        if (u && allowedDates.has(u.date)) {
          updateMap.set(u.date, u);
        }
      }

      const nextDays = schedule.days.map((d) => {
        const u = updateMap.get(d.date);
        if (!u) return d;
        return {
          ...d,
          longRun: typeof u.longRun === "string" ? u.longRun : d.longRun,
          quality: typeof u.quality === "string" ? u.quality : d.quality,
          easy: typeof u.easy === "string" ? u.easy : d.easy,
          strength: typeof u.strength === "string" ? u.strength : d.strength,
          notes: typeof u.notes === "string" ? u.notes : d.notes,
        };
      });

      const updatedSchedule = {
        raceName: schedule.raceName,
        raceDate: schedule.raceDate,
        totalWeeks: schedule.totalWeeks,
        days: nextDays,
      };
      writeJson(CUSTOM_SCHEDULE_FILE, updatedSchedule);
      dashboardCache = { timestamp: 0, data: null };

      const history = readJson(COACH_HISTORY_FILE, []);
      const summaryText = parsed.summary || `Jadwal minggu ${ctx.currentWeek} berhasil disesuaikan (${updateMap.size} hari diperbarui).`;
      const updatedHistory = [
        ...history,
        { role: "user", text: `[Sesuaikan Jadwal ${ctx.currentWeek}] ${conditionNote}`, at: new Date().toISOString() },
        { role: "assistant", text: `✅ ${summaryText}`, at: new Date().toISOString() },
      ].slice(-30);
      writeJson(COACH_HISTORY_FILE, updatedHistory);

      return sendJson(res, 200, {
        ok: true,
        updatedCount: updateMap.size,
        summary: summaryText,
        history: updatedHistory,
      });
    }

    if (pathname === "/api/plan" && req.method === "POST") {
      if (!requireOwner(req, res)) return;
      const body = await readBody(req);
      const current = readJson(PLAN_FILE, DEFAULT_PLAN);
      const updated = {
        autoProgress: typeof body.autoProgress === "boolean" ? body.autoProgress : current.autoProgress !== false,
        weeklyDistanceKm: Math.max(1, Number(body.weeklyDistanceKm) || current.weeklyDistanceKm),
        weeklyElevationM: Math.max(0, Number(body.weeklyElevationM ?? current.weeklyElevationM) || 0),
        weeklySessions: Math.max(1, Number(body.weeklySessions) || current.weeklySessions),
        goalName: String(body.goalName || current.goalName).slice(0, 80),
        preferredLongRunDay: String(body.preferredLongRunDay || current.preferredLongRunDay).slice(0, 20),
      };
      writeJson(PLAN_FILE, updated);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, updated);
    }

    if (pathname === "/api/dashboard" && req.method === "GET") {
      const plan = readJson(PLAN_FILE, DEFAULT_PLAN);
      const isDemo = reqUrl.searchParams.get("demo") === "1";
      if (isDemo) {
        return sendJson(res, 200, getDemoDashboard(DEFAULT_PLAN));
      }
      if (!requireOwner(req, res)) return;

      const accessToken = await getValidAccessToken();
      if (!accessToken) {
        return sendJson(res, 401, { error: "not_connected", message: "Akun Strava belum terhubung." });
      }

      const forceRefresh = reqUrl.searchParams.get("refresh") === "1";
      if (!forceRefresh && dashboardCache.data && Date.now() - dashboardCache.timestamp < 5 * 60 * 1000) {
        return sendJson(res, 200, dashboardCache.data);
      }

      const athlete = await stravaGet("/athlete", accessToken);
      const [stats, activities] = await Promise.all([
        stravaGet(`/athletes/${athlete.id}/stats`, accessToken),
        stravaGet("/athlete/activities?per_page=30", accessToken),
      ]);

      const payload = {
        demo: false,
        athlete,
        stats,
        activities,
        plan,
        coaching: buildCoachingInsights(activities, plan),
        fetchedAt: new Date().toISOString(),
      };
      dashboardCache = { timestamp: Date.now(), data: payload };
      return sendJson(res, 200, payload);
    }

    if (pathname.startsWith("/api/activities/") && req.method === "GET") {
      if (!requireOwner(req, res)) return;
      const id = pathname.split("/").pop();
      if (!/^\d+$/.test(id)) {
        return sendJson(res, 400, { error: "Invalid activity ID" });
      }
      const accessToken = await getValidAccessToken();
      if (!accessToken) {
        return sendJson(res, 401, { error: "not_connected" });
      }
      const detail = await stravaGet(`/activities/${id}`, accessToken);
      return sendJson(res, 200, detail);
    }

    serveStatic(req, res, pathname);
  } catch (err) {
    console.error("Server error:", err);
    sendJson(res, err.status || 500, { error: err.message || "Internal server error" });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`\nPersonal Trainer App berjalan di:`);
  console.log(`  - Lokal (PC/Web):   http://localhost:${PORT}`);
  for (const url of getLanUrls(PORT)) {
    console.log(`  - Smartphone (WiFi): ${url}`);
  }
  console.log(`\nStatus .env Strava: ${isConfigured() ? "Siap" : "Belum diisi (isi STRAVA_CLIENT_ID & STRAVA_CLIENT_SECRET di .env)"}\n`);

  setInterval(async () => {
    try {
      const cfg = readJson(NOTIFICATIONS_FILE, DEFAULT_NOTIFICATIONS);
      if (!cfg.telegramEnabled || !cfg.telegramBotToken || !cfg.telegramChatId) return;
      const { dateStr, timeStr } = getJakartaTimeParts();
      if (cfg.lastSentDate === dateStr || timeStr !== cfg.reminderTime) return;
      const msg = buildDailyNotificationMessage();
      await sendTelegramMessage(cfg.telegramBotToken, cfg.telegramChatId, `🏃 ${msg.title}\n\n${msg.body}`);
      writeJson(NOTIFICATIONS_FILE, { ...cfg, lastSentDate: dateStr });
      console.log(`Daily Telegram reminder sent for ${dateStr} at ${timeStr} WIB`);
    } catch (err) {
      console.error("Daily reminder error:", err.message);
    }
  }, 60 * 1000);
});
