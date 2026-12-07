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
    env: { ...process.env, PORT: String(TEST_PORT) },
    stdio: "pipe",
  });

  try {
    await waitForServer();

    const homeRes = await fetch(`${BASE_URL}/`);
    assert.strictEqual(homeRes.status, 200, "GET / should return 200");

    const statusRes = await fetch(`${BASE_URL}/api/status`);
    assert.strictEqual(statusRes.status, 200, "GET /api/status should return 200");
    const statusJson = await statusRes.json();
    assert.strictEqual(typeof statusJson.configured, "boolean");
    assert.strictEqual(typeof statusJson.connected, "boolean");

    const demoRes = await fetch(`${BASE_URL}/api/dashboard?demo=1`);
    assert.strictEqual(demoRes.status, 200, "GET /api/dashboard?demo=1 should return 200");
    const demoJson = await demoRes.json();
    assert.strictEqual(demoJson.demo, true);
    assert.ok(Array.isArray(demoJson.activities) && demoJson.activities.length > 0);
    assert.ok(demoJson.coaching && demoJson.coaching.nextWorkout);
    assert.ok(demoJson.coaching.schedule && demoJson.coaching.schedule.weekDays.length === 7);

    const schedRes = await fetch(`${BASE_URL}/api/schedule?week=W1`);
    assert.strictEqual(schedRes.status, 200, "GET /api/schedule?week=W1 should return 200");
    const schedJson = await schedRes.json();
    assert.strictEqual(schedJson.days.length, 7);

    const notifRes = await fetch(`${BASE_URL}/api/notifications`);
    assert.strictEqual(notifRes.status, 200, "GET /api/notifications should return 200");
    const notifJson = await notifRes.json();
    assert.ok(notifJson.preview && notifJson.preview.title);

    const sampleCsv = [
      "TANGGAL,HARI,MINGGU,FASE,SHIFT KERJA,LONG RUN / KEY,SESI KUALITAS,EASY / LAINNYA,STRENGTH,CATATAN & ATURAN SHIFT",
      "7 Des 2026,Senin,W1,RE-ENTRY,MALAM 20-08,-,-,Easy 30' Z1-Z2,-,Test catatan",
    ].join("\n");
    const uploadRes = await fetch(`${BASE_URL}/api/schedule/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "test.csv", content: sampleCsv }),
    });
    assert.strictEqual(uploadRes.status, 200, "POST /api/schedule/upload should return 200");
    const uploadJson = await uploadRes.json();
    assert.strictEqual(uploadJson.count, 1);

    const resetRes = await fetch(`${BASE_URL}/api/schedule/reset`, { method: "POST" });
    assert.strictEqual(resetRes.status, 200, "POST /api/schedule/reset should return 200");

    console.log("Smoke test passed: /, /api/status, /api/dashboard?demo=1, /api/schedule?week=W1, /api/notifications, /api/schedule/upload");
  } finally {
    child.kill("SIGTERM");
  }
}

run().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
