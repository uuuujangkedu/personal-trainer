const { spawn } = require("child_process");
const assert = require("assert");
const path = require("path");

const TEST_PORT = 3456;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function waitForServer(retries = 20) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/status`);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Server did not start in time");
}

async function run() {
  const serverPath = path.join(__dirname, "..", "server.js");
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(TEST_PORT), APP_PASSWORD: "smoke-secret-password" },
    stdio: "pipe",
  });

  try {
    await waitForServer();

    const homeRes = await fetch(`${BASE_URL}/`);
    assert.strictEqual(homeRes.status, 200, "GET / should return 200");
    assert.strictEqual(homeRes.headers.get("x-content-type-options"), "nosniff");
    assert.strictEqual(homeRes.headers.get("x-frame-options"), "DENY");

    // Malformed cookie must not crash server
    const malformedCookieRes = await fetch(`${BASE_URL}/api/status`, {
      headers: { Cookie: "broken=%E0%A4%A" },
    });
    assert.strictEqual(malformedCookieRes.status, 200);

    // Cross-origin POST must be blocked (403)
    const crossOriginPost = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ username: "riszki", password: "smoke-secret-password" }),
    });
    assert.strictEqual(crossOriginPost.status, 403);

    // Empty username must be rejected (401)
    const emptyUserLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "", password: "smoke-secret-password" }),
    });
    assert.strictEqual(emptyUserLogin.status, 401);

    const statusRes = await fetch(`${BASE_URL}/api/status`);
    assert.strictEqual(statusRes.status, 200, "GET /api/status should return 200");
    const statusJson = await statusRes.json();
    assert.strictEqual(typeof statusJson.configured, "boolean");
    assert.strictEqual(typeof statusJson.connected, "boolean");
    assert.strictEqual(statusJson.authEnabled, true);
    assert.strictEqual(statusJson.authenticated, false);
    assert.ok(statusJson.contact && statusJson.contact.url);

    // Unauthenticated guest should be blocked from private routes
    const unauthCoach = await fetch(`${BASE_URL}/api/coach/history`);
    assert.strictEqual(unauthCoach.status, 401, "Guest should get 401 on /api/coach/history");

    const unauthZepp = await fetch(`${BASE_URL}/api/zepp`);
    assert.strictEqual(unauthZepp.status, 401, "Guest should get 401 on /api/zepp");

    const demoZepp = await fetch(`${BASE_URL}/api/zepp?demo=1`);
    assert.strictEqual(demoZepp.status, 200, "GET /api/zepp?demo=1 should return 200");
    const demoZeppJson = await demoZepp.json();
    assert.strictEqual(demoZeppJson.demo, true);
    assert.ok(demoZeppJson.latest && typeof demoZeppJson.latest.sleepHours === "number");

    // Demo dashboard should still be public
    const demoRes = await fetch(`${BASE_URL}/api/dashboard?demo=1`);
    assert.strictEqual(demoRes.status, 200, "GET /api/dashboard?demo=1 should return 200");
    const demoJson = await demoRes.json();
    assert.strictEqual(demoJson.demo, true);
    assert.ok(Array.isArray(demoJson.activities) && demoJson.activities.length > 0);
    assert.ok(demoJson.coaching && demoJson.coaching.nextWorkout);
    assert.strictEqual(demoJson.coaching.weekly.autoProgress, true);
    assert.strictEqual(demoJson.coaching.weekly.targetKm, 18);
    assert.strictEqual(demoJson.coaching.weekly.targetElevM, 200);
    assert.ok(Array.isArray(demoJson.coaching.goals) && demoJson.coaching.goals.length >= 5);
    const goal5k = demoJson.coaching.goals.find((g) => g.id === "g-5k-p5");
    assert.ok(goal5k && typeof goal5k.bestPaceSec === "number", "5K goal should auto-track bestPaceSec from runs");
    assert.ok(demoJson.coaching.schedule && demoJson.coaching.schedule.weekDays.length === 7);

    // Wrong password should fail
    const badLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "riszki", password: "wrong" }),
    });
    assert.strictEqual(badLogin.status, 401);

    // Correct owner login should return session cookie
    const goodLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "riszki", password: "smoke-secret-password" }),
    });
    assert.strictEqual(goodLogin.status, 200);
    const setCookie = goodLogin.headers.get("set-cookie");
    assert.ok(setCookie && setCookie.includes("pt_session="), "Login should set pt_session cookie");
    const cookieHeader = { Cookie: setCookie.split(";")[0] };

    const schedRes = await fetch(`${BASE_URL}/api/schedule?week=W1`);
    assert.strictEqual(schedRes.status, 200, "GET /api/schedule?week=W1 should return 200");
    const schedJson = await schedRes.json();
    assert.strictEqual(schedJson.days.length, 7);

    const notifRes = await fetch(`${BASE_URL}/api/notifications`, { headers: cookieHeader });
    assert.strictEqual(notifRes.status, 200, "GET /api/notifications should return 200");
    const notifJson = await notifRes.json();
    assert.ok(notifJson.preview && notifJson.preview.title);

    const tplRes = await fetch(`${BASE_URL}/api/schedule/template.csv`);
    assert.strictEqual(tplRes.status, 200, "GET /api/schedule/template.csv should return 200");
    const tplText = await tplRes.text();
    assert.ok(tplText.includes("TANGGAL,HARI,MINGGU"), "Template CSV should have expected header");

    const uploadRes = await fetch(`${BASE_URL}/api/schedule/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookieHeader },
      body: JSON.stringify({ filename: "training-plan-template.csv", content: tplText }),
    });
    assert.strictEqual(uploadRes.status, 200, "POST /api/schedule/upload should return 200");
    const uploadJson = await uploadRes.json();
    assert.strictEqual(uploadJson.count, 7);

    const disableNotifRes = await fetch(`${BASE_URL}/api/notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookieHeader },
      body: JSON.stringify({ browserEnabled: false, telegramEnabled: false, reminderTime: "04:15" }),
    });
    assert.strictEqual(disableNotifRes.status, 200);
    const disableNotifJson = await disableNotifRes.json();
    assert.strictEqual(disableNotifJson.browserEnabled, false);
    assert.strictEqual(disableNotifJson.telegramEnabled, false);

    const resetRes = await fetch(`${BASE_URL}/api/schedule/reset`, { method: "POST", headers: cookieHeader });
    assert.strictEqual(resetRes.status, 200, "POST /api/schedule/reset should return 200");

    const coachRes = await fetch(`${BASE_URL}/api/coach/history`, { headers: cookieHeader });
    assert.strictEqual(coachRes.status, 200, "GET /api/coach/history should return 200");
    const coachJson = await coachRes.json();
    assert.strictEqual(typeof coachJson.aiConfigured, "boolean");
    assert.ok(Array.isArray(coachJson.history));
    assert.ok(
      Array.isArray(coachJson.availableModels) &&
        coachJson.availableModels.some((m) => m.id === "gemini-4-neon"),
      "availableModels should include gemini-4-neon"
    );

    const setModelRes = await fetch(`${BASE_URL}/api/coach/model`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookieHeader },
      body: JSON.stringify({ model: "gemini-4-neon" }),
    });
    assert.strictEqual(setModelRes.status, 200);
    const setModelJson = await setModelRes.json();
    assert.strictEqual(setModelJson.model, "gemini-4-neon");

    const badModelRes = await fetch(`${BASE_URL}/api/coach/model`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookieHeader },
      body: JSON.stringify({ model: "invalid-model-xyz" }),
    });
    assert.strictEqual(badModelRes.status, 400);

    const addGoalRes = await fetch(`${BASE_URL}/api/goals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...cookieHeader },
      body: JSON.stringify({
        title: "Test 5K Pace 4:50",
        horizon: "mid",
        targetDistanceKm: 5,
        targetPace: "4:50",
      }),
    });
    assert.strictEqual(addGoalRes.status, 200);
    const addGoalJson = await addGoalRes.json();
    assert.strictEqual(addGoalJson.goal.targetPaceSec, 290);

    const resetGoalsRes = await fetch(`${BASE_URL}/api/goals/reset`, {
      method: "POST",
      headers: cookieHeader,
    });
    assert.strictEqual(resetGoalsRes.status, 200);

    console.log("Smoke test passed: auth gate, demo mode, owner login, schedule, notifications, coach");
  } finally {
    child.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
