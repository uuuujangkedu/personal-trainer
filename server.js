const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { URL } = require("url");

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = path.join(ROOT_DIR, "data");
const TOKENS_FILE = path.join(DATA_DIR, "tokens.json");
const PLAN_FILE = path.join(DATA_DIR, "plan.json");

loadEnv(path.join(ROOT_DIR, ".env"));

const PORT = Number(process.env.PORT) || 3000;
const CLIENT_ID = process.env.STRAVA_CLIENT_ID || "";
const CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET || "";
const BASE_URL = (process.env.BASE_URL || "").replace(/\/+$/, "");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const DEFAULT_PLAN = {
  weeklyDistanceKm: 25,
  weeklySessions: 4,
  goalName: "Konsistensi & Daya Tahan Lari",
  preferredLongRunDay: "Minggu",
};

let dashboardCache = {
  timestamp: 0,
  data: null,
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

function writeJson(filePath, data) {
  ensureDataDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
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
  writeJson(TOKENS_FILE, updated);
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

function getMondayStart(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diff);
  return d;
}

function buildCoachingInsights(activities, plan) {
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
  const targetKm = Number(plan.weeklyDistanceKm) || 25;
  const remainingKm = Math.max(0, Number((targetKm - thisWeekKm).toFixed(1)));
  const progressPct = Math.min(100, Math.round((thisWeekKm / targetKm) * 100));

  const lastActivity = activities[0] || null;
  const lastRun = runs[0] || null;
  const daysSinceLast = lastActivity
    ? Math.floor((now - new Date(lastActivity.start_date_local || lastActivity.start_date)) / 86400000)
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

  // Determine next workout recommendation
  let nextWorkout;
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
  } else if (thisWeekSessions >= 2 && remainingKm >= 8) {
    nextWorkout = {
      title: `Long Run ${Math.min(12, Math.max(6, Math.round(remainingKm * 0.7)))} km`,
      badge: "Daya Tahan",
      duration: "45–75 menit",
      intensity: "Zona 2 stabil (pace nyaman)",
      reason: `Masih ada sisa ${remainingKm} km menuju target minggu ini. Cocok untuk sesi long run dengan pace terkontrol.`,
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

  let loadNote = "Volume mingguan terjaga dengan baik.";
  if (prevWeekKm > 0) {
    const ratio = thisWeekKm / prevWeekKm;
    if (ratio > 1.3) {
      loadNote = `Volume minggu ini (${thisWeekKm} km) naik >30% dibanding minggu lalu (${prevWeekKm} km). Pertimbangkan menjaga intensitas tetap ringan.`;
    } else if (ratio < 0.5 && now.getDay() >= 4) {
      loadNote = `Volume minggu ini (${thisWeekKm} km) masih lebih rendah dari minggu lalu (${prevWeekKm} km). Masih ada waktu untuk 1–2 sesi ringan.`;
    }
  }

  return {
    weekly: {
      distanceKm: thisWeekKm,
      prevWeekDistanceKm: prevWeekKm,
      targetKm,
      remainingKm,
      progressPct,
      sessions: thisWeekSessions,
      targetSessions: Number(plan.weeklySessions) || 4,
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
      id: 133213688,
      firstname: "Riszki",
      lastname: "Fadhillah",
      username: "riszki_fadhillah",
      city: "North Jakarta",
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
    coaching: buildCoachingInsights(activities, plan),
    fetchedAt: new Date().toISOString(),
  };
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const fullPath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(err.code === "ENOENT" ? 404 : 500);
      res.end(err.code === "ENOENT" ? "Not found" : "Server error");
      return;
    }
    const ext = path.extname(fullPath);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, getRequestBaseUrl(req));
  const pathname = reqUrl.pathname;

  try {
    if (pathname === "/api/status" && req.method === "GET") {
      const tokens = readJson(TOKENS_FILE);
      return sendJson(res, 200, {
        configured: isConfigured(),
        connected: Boolean(tokens && tokens.access_token),
        athlete: tokens?.athlete || null,
        lanUrls: getLanUrls(PORT),
        port: PORT,
      });
    }

    if (pathname === "/auth/strava" && req.method === "GET") {
      if (!isConfigured()) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("STRAVA_CLIENT_ID dan STRAVA_CLIENT_SECRET belum diisi di file .env");
      }
      const redirectUri = `${getRequestBaseUrl(req)}/auth/callback`;
      const authUrl = new URL("https://www.strava.com/oauth/authorize");
      authUrl.searchParams.set("client_id", CLIENT_ID);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("approval_prompt", "force");
      authUrl.searchParams.set("scope", "read,activity:read_all");
      res.writeHead(302, { Location: authUrl.toString() });
      return res.end();
    }

    if (pathname === "/auth/callback" && req.method === "GET") {
      const code = reqUrl.searchParams.get("code");
      const error = reqUrl.searchParams.get("error");
      if (error || !code) {
        res.writeHead(302, { Location: `/?auth_error=${encodeURIComponent(error || "missing_code")}` });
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
        const msg = await tokenRes.text();
        res.writeHead(302, { Location: `/?auth_error=${encodeURIComponent(msg)}` });
        return res.end();
      }
      const tokenData = await tokenRes.json();
      writeJson(TOKENS_FILE, {
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token,
        expires_at: tokenData.expires_at,
        athlete: tokenData.athlete,
      });
      dashboardCache = { timestamp: 0, data: null };
      res.writeHead(302, { Location: "/?connected=1" });
      return res.end();
    }

    if (pathname === "/api/disconnect" && req.method === "POST") {
      if (fs.existsSync(TOKENS_FILE)) fs.unlinkSync(TOKENS_FILE);
      dashboardCache = { timestamp: 0, data: null };
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/plan" && req.method === "GET") {
      const plan = readJson(PLAN_FILE, DEFAULT_PLAN);
      return sendJson(res, 200, plan);
    }

    if (pathname === "/api/plan" && req.method === "POST") {
      const body = await readBody(req);
      const current = readJson(PLAN_FILE, DEFAULT_PLAN);
      const updated = {
        weeklyDistanceKm: Math.max(1, Number(body.weeklyDistanceKm) || current.weeklyDistanceKm),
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
        return sendJson(res, 200, getDemoDashboard(plan));
      }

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
});
