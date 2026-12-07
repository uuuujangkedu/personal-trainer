const state = {
  status: null,
  dashboard: null,
  demoMode: false,
  activeTab: "coach",
  filterType: "ALL",
  notifBrowserEnabled: false,
  scheduleView: "table",
  allScheduleDays: [],
  calYear: 2026,
  calMonth: 11,
};

const DAY_LABELS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const MONTH_NAMES_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function formatDuration(sec) {
  if (!sec || sec <= 0) return "-";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}j ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(s).padStart(2, "0")}d`;
}

function formatPace(speedMs) {
  if (!speedMs || speedMs <= 0) return "-";
  const secPerKm = 1000 / speedMs;
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  if (secs === 60) return `${mins + 1}:00 /km`;
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

function formatPaceFromSec(secPerKm) {
  if (!secPerKm || secPerKm <= 0) return "-";
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

function formatDate(isoStr) {
  if (!isoStr) return "-";
  const d = new Date(isoStr);
  return d.toLocaleDateString("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function animateMetricNumber(el, targetValue, formatter, duration = 420) {
  if (!el) return;
  const end = Number(targetValue) || 0;
  if (REDUCED_MOTION) {
    el.textContent = formatter(end);
    return;
  }
  const start = Number(el.dataset.animVal || 0);
  el.dataset.animVal = String(end);
  const startTime = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const current = start + (end - start) * eased;
    el.textContent = formatter(current);
    if (t < 1) requestAnimationFrame(tick);
    else el.textContent = formatter(end);
  }
  requestAnimationFrame(tick);
}

function openModalAnimated() {
  const modal = document.getElementById("detail-modal");
  if (!modal) return;
  modal.classList.remove("hidden");
  requestAnimationFrame(() => {
    modal.classList.add("is-open");
  });
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".tab-panel").forEach((el) => {
    el.classList.toggle("active", el.id === `tab-${tabName}`);
  });
  document.querySelectorAll(".nav-btn, .mobile-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  window.scrollTo({ top: 0, behavior: REDUCED_MOTION ? "auto" : "smooth" });
}

function renderDailyBars(dailyKm) {
  const container = document.getElementById("daily-bars");
  const maxKm = Math.max(5, ...dailyKm);
  container.innerHTML = dailyKm
    .map((km, idx) => {
      const pct = km > 0 ? Math.max(14, Math.round((km / maxKm) * 100)) : 8;
      return `
        <div class="day-col" title="${DAY_LABELS[idx]}: ${km.toFixed(1)} km">
          <div class="day-bar ${km === 0 ? "empty" : ""}" style="height: ${pct}%; animation-delay: ${idx * 40}ms"></div>
          <span class="day-label">${DAY_LABELS[idx]}</span>
        </div>
      `;
    })
    .join("");
}

function renderActivityRow(act) {
  const distKm = act.distance ? `${(act.distance / 1000).toFixed(2)} km` : formatDuration(act.moving_time);
  const pace = act.distance > 0 && /run/i.test(act.sport_type || act.type) ? formatPace(act.average_speed) : act.sport_type || act.type;
  const hr = act.average_heartrate ? ` • ${Math.round(act.average_heartrate)} bpm` : "";

  return `
    <button class="activity-item" type="button" data-activity-id="${act.id}">
      <div>
        <div class="activity-title">${escapeHtml(act.name)}</div>
        <div class="activity-meta">${formatDate(act.start_date_local)} • ${escapeHtml(act.sport_type || act.type)}${hr}</div>
      </div>
      <div class="activity-metrics">
        <div class="activity-dist">${distKm}</div>
        <div class="activity-sub">${formatDuration(act.moving_time)} • ${pace}</div>
      </div>
    </button>
  `;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderDashboard(data) {
  state.dashboard = data;
  const { athlete, stats, activities, plan, coaching, demo } = data;

  document.getElementById("demo-bar").classList.toggle("hidden", !demo);
  document.getElementById("athlete-subtitle").textContent = athlete
    ? `${athlete.firstname} ${athlete.lastname}${demo ? " (Demo)" : ""}`
    : "Personal Trainer";

  // Next workout recommendation
  document.getElementById("next-badge").textContent = coaching.nextWorkout.badge;
  document.getElementById("next-title").textContent = coaching.nextWorkout.title;
  document.getElementById("next-reason").textContent = coaching.nextWorkout.reason;
  document.getElementById("next-duration").textContent = coaching.nextWorkout.duration;
  document.getElementById("next-intensity").textContent = coaching.nextWorkout.intensity;

  const days = coaching.metrics.daysSinceLast;
  document.getElementById("days-since-chip").textContent =
    days === null
      ? "Belum ada aktivitas"
      : days === 0
      ? "Aktivitas terakhir: hari ini"
      : `Aktivitas terakhir: ${days} hari lalu`;

  // Weekly progress (GPU-smooth scaleX + number tween)
  animateMetricNumber(document.getElementById("week-km"), coaching.weekly.distanceKm, (v) => v.toFixed(1));
  document.getElementById("week-target-km").textContent = coaching.weekly.targetKm;
  animateMetricNumber(document.getElementById("week-pct"), coaching.weekly.progressPct, (v) => `${Math.round(v)}%`);
  const modeEl = document.getElementById("week-target-mode");
  if (modeEl) {
    modeEl.textContent = coaching.weekly.autoProgress
      ? `Target otomatis ${coaching.weekly.targetWeek} · ${coaching.weekly.targetPhase}`
      : "Target manual (override)";
  }
  const fillEl = document.getElementById("week-progress-fill");
  const scaleRatio = Math.min(1, Math.max(0, (coaching.weekly.progressPct || 0) / 100));
  fillEl.style.transform = `scaleX(${scaleRatio})`;
  document.getElementById("load-note").textContent = coaching.loadNote;
  renderDailyBars(coaching.weekly.dailyRunKm);

  // Summary stat cards
  document.getElementById("stat-sessions").textContent = `${coaching.weekly.sessions} / ${coaching.weekly.targetSessions}`;
  document.getElementById("stat-elev").textContent = `${coaching.weekly.elevationM || 0} / ${coaching.weekly.targetElevM || 200} m`;
  document.getElementById("stat-pace").textContent = formatPaceFromSec(coaching.metrics.avgPaceSec);
  document.getElementById("stat-hr").textContent = coaching.metrics.avgHr ? `Avg HR ${coaching.metrics.avgHr} bpm` : "Belum ada data HR";
  const ytdKm = stats?.ytd_run_totals?.distance ? `${(stats.ytd_run_totals.distance / 1000).toFixed(0)} km` : "-";
  document.getElementById("stat-race").textContent = coaching.schedule
    ? `${coaching.schedule.raceCountdownDays} hari`
    : "-";
  document.getElementById("stat-ytd").textContent = `YTD ${ytdKm}`;

  if (coaching.schedule) {
    populateWeekSelector(coaching.schedule.currentWeek, coaching.schedule.totalWeeks || 26);
    renderWeekSchedule(coaching.schedule.weekDays, coaching.schedule.currentWeek);
  }

  renderGoalsLists(coaching.goals || []);

  // Recent 5 activities on Coach tab
  const coachList = document.getElementById("coach-recent-list");
  coachList.innerHTML = activities.length
    ? activities.slice(0, 5).map(renderActivityRow).join("")
    : `<p class="muted">Belum ada aktivitas tercatat.</p>`;

  // Filtered activities on Activities tab
  renderActivitiesList();

  // Plan form
  const autoChecked = plan.autoProgress !== false;
  document.getElementById("plan-auto-progress").checked = autoChecked;
  document.getElementById("plan-goal").value = plan.goalName || "";
  document.getElementById("plan-km").value = autoChecked ? coaching.weekly.targetKm : plan.weeklyDistanceKm || 18;
  document.getElementById("plan-elev").value = autoChecked ? coaching.weekly.targetElevM || 200 : plan.weeklyElevationM || 200;
  document.getElementById("plan-sessions").value = autoChecked ? coaching.weekly.targetSessions : plan.weeklySessions || 4;
  document.getElementById("plan-day").value = plan.preferredLongRunDay || "Sesuai Shift OFF";
  syncPlanAutoInputs(autoChecked, coaching.weekly);
}

function syncPlanAutoInputs(autoChecked, weekly) {
  ["plan-km", "plan-elev", "plan-sessions"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = autoChecked;
  });
  const hintEl = document.getElementById("plan-auto-hint");
  if (hintEl) {
    hintEl.textContent = autoChecked && weekly
      ? `Aktif otomatis mengikuti ${weekly.targetWeek} (${weekly.targetPhase}): ${weekly.targetKm} km · D+ ${weekly.targetElevM} m · ${weekly.targetSessions} sesi. Hilangkan centang untuk override manual.`
      : "Mode manual aktif: angka di bawah akan dipakai menggantikan target otomatis W1–W26.";
  }
}

function formatGapPace(gapSec) {
  if (gapSec === null || gapSec === undefined) return "";
  const abs = Math.abs(Math.round(gapSec));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  const formatted = `${m}:${String(s).padStart(2, "0")}`;
  return gapSec <= 0 ? `lebih cepat ${formatted}/km` : `selisih +${formatted}/km lagi`;
}

function renderGoalItem(g, editable = false) {
  const horizonMap = {
    short: ["Short-Term", "horizon-short"],
    mid: ["Mid-Term", "horizon-mid"],
    long: ["Long-Term", "horizon-long"],
  };
  const [hLabel, hClass] = horizonMap[g.horizon] || horizonMap.short;
  const targetParts = [];
  if (g.targetDistanceKm) targetParts.push(`${g.targetDistanceKm} km`);
  if (g.targetPaceSec) targetParts.push(`Target ${formatPaceFromSec(g.targetPaceSec)}`);
  if (g.targetDate) targetParts.push(`Target ${g.targetDate}`);

  let progressText = "";
  if (g.achieved) {
    progressText = g.bestPaceSec
      ? `✓ Tercapai! Best Strava: ${formatPaceFromSec(g.bestPaceSec)} (${g.bestActivityDate || ""})`
      : "✓ Ditandai selesai";
  } else if (g.targetDistanceKm && g.targetPaceSec) {
    progressText = g.bestPaceSec
      ? `Best Strava (${g.targetDistanceKm} km): ${formatPaceFromSec(g.bestPaceSec)} • ${formatGapPace(g.gapSec)}`
      : `Belum ada lari ≥ ${g.targetDistanceKm} km di 30 aktivitas terakhir`;
  } else if (g.targetDistanceKm) {
    progressText = `Target jarak ${g.targetDistanceKm} km`;
  }

  const actionHtml = editable
    ? `
      <div class="goal-actions">
        <button class="btn btn-secondary btn-sm" type="button" data-goal-toggle="${escapeHtml(g.id)}">${
          g.manualDone ? "Batal" : "Tandai ✓"
        }</button>
        <button class="btn btn-ghost btn-sm" type="button" data-goal-delete="${escapeHtml(g.id)}">Hapus</button>
      </div>
    `
    : g.achieved
    ? `<span class="badge badge-ok">✓ Tercapai</span>`
    : `<span class="chip">Berjalan</span>`;

  return `
    <div class="goal-card ${g.achieved ? "is-achieved" : ""}">
      <div class="goal-main">
        <div class="goal-head">
          <span class="badge ${hClass}">${hLabel}</span>
          ${targetParts.length ? `<span class="subtitle">${escapeHtml(targetParts.join(" · "))}</span>` : ""}
        </div>
        <div class="goal-title">${escapeHtml(g.title)}</div>
        ${progressText ? `<div class="goal-progress-line">${escapeHtml(progressText)}</div>` : ""}
        ${g.notes ? `<div class="schedule-note">${escapeHtml(g.notes)}</div>` : ""}
      </div>
      ${actionHtml}
    </div>
  `;
}

function renderGoalsLists(goals) {
  const coachEl = document.getElementById("coach-goals-list");
  const planEl = document.getElementById("plan-goals-list");
  const isOwner = Boolean(state.status?.authenticated);
  if (coachEl) {
    coachEl.innerHTML = goals.length
      ? goals.map((g) => renderGoalItem(g, false)).join("")
      : `<p class="muted">Belum ada target. Tambahkan di tab Target &amp; Setup.</p>`;
  }
  if (planEl) {
    planEl.innerHTML = goals.length
      ? goals.map((g) => renderGoalItem(g, isOwner)).join("")
      : `<p class="muted">Belum ada target tersimpan.</p>`;
  }
}

function populateWeekSelector(currentWeek, totalWeeks) {
  const select = document.getElementById("week-selector");
  if (!select) return;
  if (select.options.length === 0) {
    for (let i = 1; i <= totalWeeks; i++) {
      const opt = document.createElement("option");
      opt.value = `W${i}`;
      opt.textContent = `Minggu W${i}`;
      select.appendChild(opt);
    }
  }
  select.value = currentWeek;
}

function getActivityMapByDate() {
  const map = new Map();
  for (const act of state.dashboard?.activities || []) {
    const k = String(act.start_date_local || act.start_date || "").slice(0, 10);
    if (!k) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(act);
  }
  return map;
}

function getTodayDateKey() {
  return (
    state.dashboard?.coaching?.schedule?.today?.date ||
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date())
  );
}

function enrichScheduleDay(d, actMap, todayKey) {
  const dayActs = actMap.get(d.date) || [];
  const totalKm = dayActs.reduce((sum, a) => sum + (a.distance || 0) / 1000, 0);
  const workoutSummary =
    d.workoutSummary || [d.longRun, d.quality, d.easy].filter(Boolean).join(" • ") || "Rest / Recovery";
  return {
    ...d,
    workoutSummary,
    completed: typeof d.completed === "boolean" ? d.completed : dayActs.length > 0,
    loggedKm: typeof d.loggedKm === "number" ? d.loggedKm : Number(totalKm.toFixed(2)),
    isToday: typeof d.isToday === "boolean" ? d.isToday : d.date === todayKey,
  };
}

function renderWeekSchedule(days, weekCode) {
  const listEl = document.getElementById("week-schedule-list");
  const titleEl = document.getElementById("schedule-week-title");
  const subEl = document.getElementById("schedule-week-sub");
  if (!listEl) return;

  const actMap = getActivityMapByDate();
  const todayKey = getTodayDateKey();
  const enriched = days.map((d) => enrichScheduleDay(d, actMap, todayKey));

  const phase = enriched[0]?.phase || "";
  if (state.scheduleView === "table") {
    titleEl.textContent = `Jadwal ${weekCode}${phase ? ` · ${phase}` : ""}`;
    subEl.textContent = enriched.length
      ? `${enriched[0].dateLabel} – ${enriched[enriched.length - 1].dateLabel} (klik baris untuk detail)`
      : "";
  }

  if (!enriched.length) {
    listEl.innerHTML = `<p class="muted">Jadwal untuk ${escapeHtml(weekCode)} tidak ditemukan.</p>`;
    return;
  }

  const rowsHtml = enriched
    .map((d) => {
      const shiftClass = /OFF/i.test(d.shift) ? "shift-off" : /MALAM/i.test(d.shift) ? "shift-malam" : "";
      const rowClass = d.completed ? "is-done" : d.isToday ? "is-today" : "";
      const statusBadge = d.completed
        ? `<span class="badge badge-ok">✓ ${d.loggedKm > 0 ? `${d.loggedKm} km` : "Selesai"}</span>`
        : d.isToday
        ? `<span class="badge badge-accent">Hari Ini</span>`
        : `<span class="muted">-</span>`;
      return `
        <tr class="${rowClass}" data-schedule-date="${escapeHtml(d.date)}">
          <td>
            <strong>${escapeHtml(d.day)}</strong><br/>
            <span class="subtitle">${escapeHtml(d.dateLabel)}</span>
          </td>
          <td>
            <span class="shift-tag ${shiftClass}">${escapeHtml(d.shift)}</span>
            ${d.longRun ? `<br/><span class="shift-tag" style="margin-top:4px;display:inline-block;">KEY</span>` : ""}
          </td>
          <td>${escapeHtml(d.workoutSummary)}</td>
          <td>${escapeHtml(d.strength || "-")}</td>
          <td class="muted">${escapeHtml(d.notes || "-")}</td>
          <td>${statusBadge}</td>
        </tr>
      `;
    })
    .join("");

  listEl.innerHTML = `
    <div class="table-wrap">
      <table class="schedule-table">
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Shift</th>
            <th>Menu Latihan</th>
            <th>Strength</th>
            <th>Catatan</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}

async function ensureAllScheduleDays(force = false) {
  if (!force && state.allScheduleDays.length > 0) return state.allScheduleDays;
  const res = await fetch("/api/schedule");
  if (res.ok) {
    const data = await res.json();
    state.allScheduleDays = data.days || [];
  }
  return state.allScheduleDays;
}

async function renderCalendarMonth() {
  const calEl = document.getElementById("schedule-calendar");
  const labelEl = document.getElementById("cal-month-label");
  const titleEl = document.getElementById("schedule-week-title");
  const subEl = document.getElementById("schedule-week-sub");
  if (!calEl) return;

  const allDays = await ensureAllScheduleDays();
  const actMap = getActivityMapByDate();
  const todayKey = getTodayDateKey();
  const dayMap = new Map(allDays.map((d) => [d.date, enrichScheduleDay(d, actMap, todayKey)]));

  const year = state.calYear;
  const month = state.calMonth;
  labelEl.textContent = `${MONTH_NAMES_ID[month]} ${year}`;
  titleEl.textContent = `Kalender Latihan · ${MONTH_NAMES_ID[month]} ${year}`;
  subEl.textContent = "Klik tanggal untuk melihat detail menu & aturan shift";

  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0

  const cells = [];
  for (const wd of DAY_LABELS) {
    cells.push(`<div class="cal-weekday">${wd}</div>`);
  }
  for (let i = 0; i < startOffset; i++) {
    cells.push(`<div class="cal-cell is-empty"></div>`);
  }

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
    const entry = dayMap.get(dateKey);
    if (!entry) {
      cells.push(`
        <div class="cal-cell">
          <div class="cal-cell-top"><span class="cal-day-num">${dayNum}</span></div>
        </div>
      `);
      continue;
    }

    const shiftClass = /OFF/i.test(entry.shift) ? "shift-off" : /MALAM/i.test(entry.shift) ? "shift-malam" : "";
    const shortShift = /OFF/i.test(entry.shift) ? "OFF" : /MALAM/i.test(entry.shift) ? "MALAM" : "PAGI";
    const cellClass = entry.completed ? "is-done" : entry.isToday ? "is-today" : "";
    const shortWorkout = entry.longRun || entry.quality || entry.easy || "Rest";

    cells.push(`
      <button class="cal-cell ${cellClass}" type="button" data-schedule-date="${escapeHtml(entry.date)}">
        <div class="cal-cell-top">
          <span class="cal-day-num">${dayNum}${entry.completed ? " ✓" : ""}</span>
          <span class="cal-week-tag">${escapeHtml(entry.week)}</span>
        </div>
        <div class="cal-shift ${shiftClass}">${shortShift}</div>
        <div class="cal-workout">${escapeHtml(shortWorkout)}</div>
      </button>
    `);
  }

  calEl.innerHTML = `<div class="cal-grid">${cells.join("")}</div>`;
}

async function openScheduleDayModal(dateStr) {
  let entry = (state.dashboard?.coaching?.schedule?.weekDays || []).find((d) => d.date === dateStr);
  if (!entry) {
    const allDays = await ensureAllScheduleDays();
    entry = allDays.find((d) => d.date === dateStr);
  }
  if (!entry) return;
  const enriched = enrichScheduleDay(entry, getActivityMapByDate(), getTodayDateKey());

  document.getElementById("modal-type").textContent = `${enriched.week} • ${enriched.phase}`;
  document.getElementById("modal-title").textContent = enriched.workoutSummary;
  document.getElementById("modal-date").textContent = `${enriched.day}, ${enriched.dateLabel}`;

  const items = [
    ["Shift Kerja", enriched.shift || "-"],
    ["Status", enriched.completed ? `✓ Tercatat (${enriched.loggedKm} km)` : enriched.isToday ? "Jadwal Hari Ini" : "Belum tercatat"],
    ["Long Run / Key", enriched.longRun || "-"],
    ["Sesi Kualitas", enriched.quality || "-"],
    ["Easy / Lainnya", enriched.easy || "-"],
    ["Strength", enriched.strength || "-"],
  ];

  const notesHtml = enriched.notes
    ? `<div class="detail-box" style="grid-column: 1 / -1;"><span>Catatan &amp; Aturan Shift</span><strong>${escapeHtml(enriched.notes)}</strong></div>`
    : "";

  document.getElementById("modal-body").innerHTML =
    items
      .map(
        ([label, value]) => `
        <div class="detail-box">
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(value)}</strong>
        </div>
      `
      )
      .join("") + notesHtml;

  openModalAnimated();
}

async function setScheduleView(view) {
  state.scheduleView = view;
  document.querySelectorAll("[data-schedule-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.scheduleView === view);
  });
  const isCal = view === "calendar";
  document.getElementById("week-schedule-list").classList.toggle("hidden", isCal);
  document.getElementById("schedule-calendar").classList.toggle("hidden", !isCal);
  document.getElementById("week-selector").classList.toggle("hidden", isCal);
  document.getElementById("cal-controls").classList.toggle("hidden", !isCal);

  if (isCal) {
    const todayKey = getTodayDateKey();
    if (!state._calInitialized && /^\d{4}-\d{2}-\d{2}$/.test(todayKey)) {
      state.calYear = Number(todayKey.slice(0, 4));
      state.calMonth = Number(todayKey.slice(5, 7)) - 1;
      state._calInitialized = true;
    }
    await renderCalendarMonth();
  } else {
    const weekCode = document.getElementById("week-selector").value || state.dashboard?.coaching?.schedule?.currentWeek || "W1";
    if (state.dashboard?.coaching?.schedule?.currentWeek === weekCode) {
      renderWeekSchedule(state.dashboard.coaching.schedule.weekDays, weekCode);
    } else {
      const res = await fetch(`/api/schedule?week=${encodeURIComponent(weekCode)}`);
      if (res.ok) {
        const data = await res.json();
        renderWeekSchedule(data.days || [], weekCode);
      }
    }
  }
}

function renderActivitiesList() {
  const listEl = document.getElementById("activities-list");
  const all = state.dashboard?.activities || [];
  const filtered =
    state.filterType === "ALL"
      ? all
      : all.filter((a) => (a.sport_type || a.type) === state.filterType);

  listEl.innerHTML = filtered.length
    ? filtered.map(renderActivityRow).join("")
    : `<p class="muted">Tidak ada aktivitas untuk filter ini.</p>`;
}

function openActivityModal(activityId) {
  const act = (state.dashboard?.activities || []).find((a) => String(a.id) === String(activityId));
  if (!act) return;

  document.getElementById("modal-type").textContent = act.sport_type || act.type;
  document.getElementById("modal-title").textContent = act.name;
  document.getElementById("modal-date").textContent = formatDate(act.start_date_local);

  const items = [
    ["Jarak", act.distance ? `${(act.distance / 1000).toFixed(2)} km` : "-"],
    ["Moving Time", formatDuration(act.moving_time)],
    ["Elapsed Time", formatDuration(act.elapsed_time)],
    ["Pace Rata-rata", formatPace(act.average_speed)],
    ["Avg Heart Rate", act.average_heartrate ? `${Math.round(act.average_heartrate)} bpm` : "-"],
    ["Max Heart Rate", act.max_heartrate ? `${Math.round(act.max_heartrate)} bpm` : "-"],
    ["Elevation Gain", `${Math.round(act.total_elevation_gain || 0)} m`],
    ["Energi", act.kilojoules ? `${Math.round(act.kilojoules)} kJ` : "-"],
  ];

  document.getElementById("modal-body").innerHTML = items
    .map(
      ([label, value]) => `
      <div class="detail-box">
        <span>${label}</span>
        <strong>${value}</strong>
      </div>
    `
    )
    .join("");

  openModalAnimated();
}

function closeActivityModal() {
  const modal = document.getElementById("detail-modal");
  if (!modal) return;
  modal.classList.remove("is-open");
  setTimeout(() => {
    if (!modal.classList.contains("is-open")) {
      modal.classList.add("hidden");
    }
  }, REDUCED_MOTION ? 0 : 220);
}

function renderConnectionSection(status) {
  const lanList = document.getElementById("lan-urls-list");
  const urls = status.lanUrls?.length ? status.lanUrls : [`http://localhost:${status.port || 3000}`];
  lanList.innerHTML = urls.map((u) => `<li><code>${escapeHtml(u)}</code></li>`).join("");

  const box = document.getElementById("connection-box");
  if (status.connected) {
    box.innerHTML = `
      <div>
        <span class="badge badge-ok">Terhubung ke Strava</span>
        <p class="muted small-note">Token otomatis diperbarui saat kedaluwarsa.</p>
      </div>
      <button id="disconnect-btn" class="btn btn-secondary" type="button">Putuskan Koneksi</button>
    `;
    document.getElementById("disconnect-btn").addEventListener("click", async () => {
      await fetch("/api/disconnect", { method: "POST" });
      await initApp();
    });
  } else {
    box.innerHTML = `
      <div>
        <span class="badge badge-warn">${status.configured ? "Siap Login" : ".env Belum Diisi"}</span>
        <p class="muted small-note">${
          status.configured
            ? "Klik Hubungkan Strava untuk otorisasi."
            : "Isi STRAVA_CLIENT_ID & STRAVA_CLIENT_SECRET di file .env terlebih dahulu."
        }</p>
      </div>
      <a class="btn btn-primary" href="/auth/strava">Hubungkan Strava</a>
    `;
  }
}

async function loadDashboard(forceRefresh = false) {
  const query = state.demoMode
    ? "?demo=1"
    : forceRefresh
    ? "?refresh=1"
    : "";
  const res = await fetch(`/api/dashboard${query}`);
  if (res.status === 401) {
    document.getElementById("setup-banner").classList.remove("hidden");
    document.getElementById("athlete-subtitle").textContent = "Belum terhubung ke Strava";
    return;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    document.getElementById("athlete-subtitle").textContent = err.error || "Gagal memuat data";
    return;
  }
  document.getElementById("setup-banner").classList.add("hidden");
  const data = await res.json();
  if (forceRefresh) state.allScheduleDays = [];
  renderDashboard(data);
  if (state.scheduleView === "calendar") {
    await renderCalendarMonth();
  }
}

function showAuthGate(show) {
  document.getElementById("auth-gate").classList.toggle("hidden", !show);
  document.getElementById("app-topbar").classList.toggle("hidden", show);
  document.getElementById("app-main").classList.toggle("hidden", show);
  document.getElementById("app-mobile-nav").classList.toggle("hidden", show);
}

function applyContactLinks(contact) {
  if (!contact) return;
  const url = contact.url || "#";
  const label = contact.label || "Hubungi Saya";
  const gateBtn = document.getElementById("gate-contact-btn");
  const demoBtn = document.getElementById("demo-contact-btn");
  if (gateBtn) {
    gateBtn.href = url;
    gateBtn.textContent = `Tertarik? ${label}`;
  }
  if (demoBtn) {
    demoBtn.href = url;
    demoBtn.textContent = label;
  }
}

async function initApp() {
  const statusRes = await fetch("/api/status");
  state.status = await statusRes.json();
  applyContactLinks(state.status.contact);

  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) {
    logoutBtn.classList.toggle("hidden", !(state.status.authEnabled && state.status.authenticated));
  }

  if (state.status.authEnabled && !state.status.authenticated && !state.demoMode) {
    showAuthGate(true);
    return;
  }

  showAuthGate(false);
  renderConnectionSection(state.status);

  const connectBtn = document.getElementById("connect-strava-btn");
  if (!state.status.configured) {
    connectBtn.classList.add("hidden");
    document.getElementById("setup-message").innerHTML =
      "Salin <code>.env.example</code> menjadi <code>.env</code>, lalu isi <code>STRAVA_CLIENT_ID</code> dan <code>STRAVA_CLIENT_SECRET</code> Anda dan restart server. Atau coba <strong>Mode Demo</strong> dulu.";
  } else {
    connectBtn.classList.remove("hidden");
  }

  await loadDashboard();
  await loadZeppRecovery();
  if (state.status.authenticated) {
    await loadNotificationSettings();
  }
  await loadCoachHistory();
  registerServiceWorker();
}

async function loadZeppRecovery(forceRefresh = false) {
  const subEl = document.getElementById("zepp-subtitle");
  const badgeEl = document.getElementById("zepp-status-badge");
  const noteEl = document.getElementById("zepp-note");
  const gridEl = document.getElementById("zepp-metrics-grid");
  if (!subEl) return;

  const query = state.demoMode && !state.status?.authenticated
    ? "?demo=1"
    : forceRefresh
    ? "?refresh=1"
    : "";

  try {
    const res = await fetch(`/api/zepp${query}`);
    if (!res.ok) {
      gridEl.classList.add("hidden");
      noteEl.classList.remove("hidden");
      noteEl.textContent = "Login sebagai Owner untuk melihat data Zepp.";
      return;
    }
    const data = await res.json();
    if (!data.configured) {
      badgeEl.textContent = "Belum Terhubung";
      subEl.textContent = "Opsional: sambungkan jam Amazfit / Zepp";
      gridEl.classList.add("hidden");
      noteEl.classList.remove("hidden");
      noteEl.innerHTML = "Isi <code>ZEPP_EMAIL</code> &amp; <code>ZEPP_PASSWORD</code> di <code>~/zepp-mcp/.env</code> di VPS lalu klik Sync agar data tidur, HRV, &amp; readiness ikut terbaca oleh AI Coach.";
      return;
    }
    if (!data.ok || !data.latest) {
      badgeEl.textContent = "Error";
      subEl.textContent = "Gagal mengambil data Zepp";
      gridEl.classList.add("hidden");
      noteEl.classList.remove("hidden");
      noteEl.textContent = data.error || "Periksa kredensial Zepp di ~/zepp-mcp/.env.";
      return;
    }

    const l = data.latest;
    gridEl.classList.remove("hidden");
    noteEl.classList.add("hidden");
    badgeEl.textContent = data.demo ? "Demo" : `Update ${l.date || ""}`;
    const sleepDetail =
      l.deepMin != null || l.remMin != null
        ? ` (Deep ${l.deepMin ?? "-"}m · REM ${l.remMin ?? "-"}m)`
        : "";
    subEl.textContent = l.steps ? `Langkah hari ini: ${Number(l.steps).toLocaleString("id-ID")}` : "Data jam tangan Zepp / Amazfit";
    document.getElementById("zepp-sleep").textContent = l.sleepHours != null ? `${l.sleepHours} jam${sleepDetail}` : "-";
    document.getElementById("zepp-readiness").textContent = l.readiness != null ? `${l.readiness} / 100` : "-";
    document.getElementById("zepp-hrv").textContent = `${l.hrvMs != null ? `${Math.round(l.hrvMs)} ms` : "-"} / ${
      l.restingHr != null ? `${Math.round(l.restingHr)} bpm` : "-"
    }`;
    document.getElementById("zepp-body").textContent = `${l.bodyCharge != null ? l.bodyCharge : "-"} / Stress ${
      l.stressAvg != null ? Math.round(l.stressAvg) : "-"
    }`;
  } catch {
    subEl.textContent = "Tidak dapat memuat data Zepp";
  }
}

async function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("/sw.js");
    } catch {
      // Ignore SW registration failure
    }
  }
}

async function showBrowserNotification(title, body) {
  if (!("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
  if (reg && reg.showNotification) {
    await reg.showNotification(title, { body, icon: "/icon.svg", badge: "/icon.svg" });
  } else {
    new Notification(title, { body, icon: "/icon.svg" });
  }
  return true;
}

function updateNotificationUiState(browserEnabled, telegramEnabled) {
  state.notifBrowserEnabled = Boolean(browserEnabled);
  const browserBtn = document.getElementById("browser-notif-btn");
  if (browserBtn) {
    browserBtn.textContent = state.notifBrowserEnabled ? "Matikan di Browser" : "Aktifkan di Browser";
  }
  const badge = document.getElementById("notif-state-badge");
  if (badge) {
    const active = state.notifBrowserEnabled || Boolean(telegramEnabled);
    badge.textContent = active ? "Aktif" : "Nonaktif";
    badge.className = `badge ${active ? "badge-ok" : "badge-warn"}`;
  }
}

async function loadNotificationSettings() {
  try {
    const res = await fetch("/api/notifications");
    if (!res.ok) return;
    const cfg = await res.json();
    document.getElementById("notif-time").value = cfg.reminderTime || "04:15";
    document.getElementById("notif-tg-enabled").checked = Boolean(cfg.telegramEnabled);
    document.getElementById("notif-tg-chatid").value = cfg.telegramChatId || "";
    const tokenInput = document.getElementById("notif-tg-token");
    tokenInput.placeholder = cfg.hasTelegramToken ? "Token tersimpan (kosongkan jika tetap)" : "Tempel token dari @BotFather";

    const browserActive = Boolean(cfg.browserEnabled) && "Notification" in window && Notification.permission === "granted";
    updateNotificationUiState(browserActive, cfg.telegramEnabled);

    // Trigger daily browser notification once per day if enabled & granted
    if (browserActive && cfg.preview) {
      const todayKey = new Date().toISOString().slice(0, 10);
      if (localStorage.getItem("pt_last_browser_notif") !== todayKey) {
        await showBrowserNotification(cfg.preview.title, cfg.preview.body);
        localStorage.setItem("pt_last_browser_notif", todayKey);
      }
    }
  } catch {
    // Ignore
  }
}

// Event listeners
document.querySelectorAll(".nav-btn, .mobile-nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.querySelectorAll("[data-jump]").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.jump));
});

document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    state.filterType = chip.dataset.type;
    document.querySelectorAll(".filter-chip").forEach((c) => c.classList.toggle("active", c === chip));
    renderActivitiesList();
  });
});

document.addEventListener("click", (e) => {
  const item = e.target.closest("[data-activity-id]");
  if (item) {
    openActivityModal(item.dataset.activityId);
    return;
  }
  const schedRow = e.target.closest("[data-schedule-date]");
  if (schedRow) {
    openScheduleDayModal(schedRow.dataset.scheduleDate);
    return;
  }
  const toggleGoal = e.target.closest("[data-goal-toggle]");
  if (toggleGoal) {
    fetch("/api/goals/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: toggleGoal.dataset.goalToggle }),
    }).then(() => loadDashboard(true));
    return;
  }
  const delGoal = e.target.closest("[data-goal-delete]");
  if (delGoal) {
    fetch("/api/goals/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: delGoal.dataset.goalDelete }),
    }).then(() => loadDashboard(true));
  }
});

document.querySelectorAll("[data-schedule-view]").forEach((btn) => {
  btn.addEventListener("click", () => setScheduleView(btn.dataset.scheduleView));
});

document.getElementById("cal-prev-btn").addEventListener("click", () => {
  state.calMonth -= 1;
  if (state.calMonth < 0) {
    state.calMonth = 11;
    state.calYear -= 1;
  }
  renderCalendarMonth();
});

document.getElementById("cal-next-btn").addEventListener("click", () => {
  state.calMonth += 1;
  if (state.calMonth > 11) {
    state.calMonth = 0;
    state.calYear += 1;
  }
  renderCalendarMonth();
});

document.getElementById("modal-close-btn").addEventListener("click", closeActivityModal);
document.getElementById("modal-close-bg").addEventListener("click", closeActivityModal);

document.getElementById("refresh-btn").addEventListener("click", async () => {
  const btn = document.getElementById("refresh-btn");
  btn.classList.add("is-syncing");
  btn.disabled = true;
  try {
    await Promise.all([loadDashboard(true), loadZeppRecovery(true)]);
  } finally {
    btn.classList.remove("is-syncing");
    btn.disabled = false;
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeActivityModal();
});

document.getElementById("demo-btn").addEventListener("click", async () => {
  state.demoMode = true;
  await loadDashboard();
});

document.getElementById("exit-demo-btn").addEventListener("click", async () => {
  state.demoMode = false;
  if (state.status?.authEnabled && !state.status?.authenticated) {
    showAuthGate(true);
    return;
  }
  await loadDashboard();
});

document.getElementById("gate-demo-btn").addEventListener("click", async () => {
  state.demoMode = true;
  await initApp();
});

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("login-error");
  const btn = document.getElementById("login-submit-btn");
  errEl.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Memeriksa...";
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("login-username").value.trim(),
        password: document.getElementById("login-password").value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Login gagal");
    document.getElementById("login-password").value = "";
    state.demoMode = false;
    await initApp();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "Masuk sebagai Owner";
  }
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await fetch("/api/auth/logout", { method: "POST" });
  state.demoMode = false;
  await initApp();
});

document.getElementById("week-selector").addEventListener("change", async (e) => {
  const weekCode = e.target.value;
  if (state.dashboard?.coaching?.schedule?.currentWeek === weekCode) {
    renderWeekSchedule(state.dashboard.coaching.schedule.weekDays, weekCode);
    return;
  }
  const res = await fetch(`/api/schedule?week=${encodeURIComponent(weekCode)}`);
  if (res.ok) {
    const data = await res.json();
    renderWeekSchedule(data.days || [], weekCode);
  }
});

document.getElementById("plan-auto-progress").addEventListener("change", (e) => {
  syncPlanAutoInputs(e.target.checked, state.dashboard?.coaching?.weekly);
});

document.getElementById("add-goal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msgEl = document.getElementById("goal-form-msg");
  const payload = {
    title: document.getElementById("goal-title-input").value.trim(),
    horizon: document.getElementById("goal-horizon-input").value,
    targetDate: document.getElementById("goal-date-input").value,
    targetDistanceKm: document.getElementById("goal-dist-input").value,
    targetPace: document.getElementById("goal-pace-input").value.trim(),
    notes: document.getElementById("goal-notes-input").value.trim(),
  };
  const res = await fetch("/api/goals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  msgEl.classList.remove("hidden");
  if (res.ok) {
    e.target.reset();
    msgEl.textContent = "Target ditambahkan!";
    await loadDashboard(true);
  } else {
    const err = await res.json().catch(() => ({}));
    msgEl.textContent = err.error || "Gagal menambah target";
  }
  setTimeout(() => msgEl.classList.add("hidden"), 2500);
});

document.getElementById("reset-goals-btn").addEventListener("click", async () => {
  await fetch("/api/goals/reset", { method: "POST" });
  await loadDashboard(true);
});

document.getElementById("plan-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    autoProgress: document.getElementById("plan-auto-progress").checked,
    goalName: document.getElementById("plan-goal").value.trim(),
    weeklyDistanceKm: Number(document.getElementById("plan-km").value),
    weeklyElevationM: Number(document.getElementById("plan-elev").value),
    weeklySessions: Number(document.getElementById("plan-sessions").value),
    preferredLongRunDay: document.getElementById("plan-day").value,
  };
  const res = await fetch("/api/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    const msg = document.getElementById("plan-saved-msg");
    msg.classList.remove("hidden");
    setTimeout(() => msg.classList.add("hidden"), 2500);
    await loadDashboard(true);
  }
});

document.getElementById("upload-plan-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fileInput = document.getElementById("plan-file-input");
  const statusEl = document.getElementById("upload-status-msg");
  const file = fileInput.files?.[0];
  if (!file) return;

  statusEl.classList.remove("hidden");
  statusEl.textContent = "Mengunggah & memproses jadwal...";

  try {
    const content = await file.text();
    const res = await fetch("/api/schedule/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: file.name,
        content,
        raceName: document.getElementById("upload-race-name").value.trim(),
        raceDate: document.getElementById("upload-race-date").value,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Gagal mengunggah jadwal");
    statusEl.textContent = `Berhasil! ${data.count} hari (${data.totalWeeks} minggu: ${data.firstDate} s.d. ${data.lastDate}) dimuat.`;
    fileInput.value = "";
    await loadDashboard(true);
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  }
});

document.getElementById("reset-schedule-btn").addEventListener("click", async () => {
  const statusEl = document.getElementById("upload-status-msg");
  await fetch("/api/schedule/reset", { method: "POST" });
  statusEl.classList.remove("hidden");
  statusEl.textContent = "Jadwal dikembalikan ke program bawaan 26 minggu.";
  await loadDashboard(true);
});

document.getElementById("browser-notif-btn").addEventListener("click", async () => {
  const msgEl = document.getElementById("notif-status-msg");
  if (state.notifBrowserEnabled) {
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        browserEnabled: false,
        reminderTime: document.getElementById("notif-time").value,
        telegramEnabled: document.getElementById("notif-tg-enabled").checked,
      }),
    });
    updateNotificationUiState(false, document.getElementById("notif-tg-enabled").checked);
    msgEl.classList.remove("hidden");
    msgEl.textContent = "Notifikasi browser dimatikan.";
    setTimeout(() => msgEl.classList.add("hidden"), 2500);
    return;
  }

  if (!("Notification" in window)) {
    alert("Browser ini tidak mendukung Notification API.");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission === "granted") {
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        browserEnabled: true,
        reminderTime: document.getElementById("notif-time").value,
        telegramEnabled: document.getElementById("notif-tg-enabled").checked,
      }),
    });
    updateNotificationUiState(true, document.getElementById("notif-tg-enabled").checked);
    const res = await fetch("/api/notifications");
    const cfg = await res.json();
    if (cfg.preview) {
      await showBrowserNotification(cfg.preview.title, cfg.preview.body);
    }
  } else {
    msgEl.classList.remove("hidden");
    msgEl.textContent = "Izin notifikasi ditolak browser.";
    setTimeout(() => msgEl.classList.add("hidden"), 2500);
  }
});

document.getElementById("disable-all-notif-btn").addEventListener("click", async () => {
  const msgEl = document.getElementById("notif-status-msg");
  document.getElementById("notif-tg-enabled").checked = false;
  const res = await fetch("/api/notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      browserEnabled: false,
      reminderTime: document.getElementById("notif-time").value,
      telegramEnabled: false,
    }),
  });
  msgEl.classList.remove("hidden");
  if (res.ok) {
    updateNotificationUiState(false, false);
    msgEl.textContent = "Semua notifikasi dimatikan.";
  } else {
    msgEl.textContent = "Gagal mematikan notifikasi.";
  }
  setTimeout(() => msgEl.classList.add("hidden"), 2500);
});

document.getElementById("notif-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msgEl = document.getElementById("notif-status-msg");
  const res = await fetch("/api/notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      browserEnabled: state.notifBrowserEnabled,
      reminderTime: document.getElementById("notif-time").value,
      telegramEnabled: document.getElementById("notif-tg-enabled").checked,
      telegramBotToken: document.getElementById("notif-tg-token").value.trim(),
      telegramChatId: document.getElementById("notif-tg-chatid").value.trim(),
    }),
  });
  msgEl.classList.remove("hidden");
  if (res.ok) {
    document.getElementById("notif-tg-token").value = "";
    msgEl.textContent = "Tersimpan!";
    await loadNotificationSettings();
  } else {
    msgEl.textContent = "Gagal menyimpan";
  }
  setTimeout(() => msgEl.classList.add("hidden"), 2500);
});

document.getElementById("test-notif-btn").addEventListener("click", async () => {
  const msgEl = document.getElementById("notif-status-msg");
  msgEl.classList.remove("hidden");
  msgEl.textContent = "Mengirim...";
  const res = await fetch("/api/notifications/test", { method: "POST" });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    msgEl.textContent = "Terkirim ke Telegram!";
  } else {
    if ("Notification" in window && Notification.permission === "granted") {
      const cfgRes = await fetch("/api/notifications");
      const cfg = await cfgRes.json();
      if (cfg.preview) await showBrowserNotification(cfg.preview.title, cfg.preview.body);
      msgEl.textContent = "Notifikasi browser terkirim!";
    } else {
      msgEl.textContent = data.error || "Gagal test kirim";
    }
  }
  setTimeout(() => msgEl.classList.add("hidden"), 3000);
});

function renderCoachHistory(history) {
  const thread = document.getElementById("ai-chat-thread");
  if (!thread) return;
  if (!history || history.length === 0) {
    thread.innerHTML = `<p class="muted">Belum ada percakapan. Tanya apa saja tentang latihan, pace, HR, atau klik tombol <strong>Sesuaikan Jadwal dengan AI</strong> di atas.</p>`;
    return;
  }
  thread.innerHTML = history
    .map((m) => `<div class="chat-bubble ${m.role === "user" ? "user" : "assistant"}">${escapeHtml(m.text)}</div>`)
    .join("");
  thread.scrollTop = thread.scrollHeight;
}

function populateAiModelSelect(models, activeModel, isDemo = false) {
  const select = document.getElementById("ai-model-select");
  if (!select) return;
  const list =
    models && models.length
      ? models
      : [
          { id: "gemini-4-neon", label: "Gemini 4 Neon" },
          { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
          { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
          { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite" },
        ];
  select.innerHTML = list
    .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}${isDemo ? " (Demo)" : ""}</option>`)
    .join("");
  if (activeModel && list.some((m) => m.id === activeModel)) {
    select.value = activeModel;
  }
  select.disabled = isDemo;
}

async function loadCoachHistory() {
  if (state.demoMode && !state.status?.authenticated) {
    document.getElementById("ai-setup-alert").classList.add("hidden");
    populateAiModelSelect(null, "gemini-4-neon", true);
    renderCoachHistory([
      {
        role: "assistant",
        text: "Halo! Ini adalah simulasi AI Coach di Mode Demo. Coba ketik pertanyaan atau klik salah satu prompt cepat di atas. Jika tertarik membuat versi pribadi yang terhubung ke Strava Anda, klik tombol Hubungi Saya di banner atas!",
      },
    ]);
    return;
  }
  try {
    const res = await fetch("/api/coach/history");
    if (!res.ok) return;
    const data = await res.json();
    document.getElementById("ai-setup-alert").classList.toggle("hidden", Boolean(data.aiConfigured));
    populateAiModelSelect(data.availableModels, data.model, false);
    renderCoachHistory(data.history || []);
  } catch {
    // Ignore
  }
}

async function sendCoachChat(message) {
  const input = document.getElementById("ai-chat-input");
  const sendBtn = document.getElementById("ai-chat-send");
  const thread = document.getElementById("ai-chat-thread");

  if (state.demoMode && !state.status?.authenticated) {
    const u = document.createElement("div");
    u.className = "chat-bubble user";
    u.textContent = message;
    thread.appendChild(u);

    const a = document.createElement("div");
    a.className = "chat-bubble assistant";
    a.textContent =
      "[Simulasi Mode Demo]\nPada versi penuh yang terhubung ke Strava & Gemini AI, saya akan menganalisis data pace, HR, elevasi, dan rotasi shift kerja Anda lalu langsung memberi saran latihan yang personal.\n\nTertarik membuat versi untuk Anda sendiri? Klik tombol Hubungi Saya di atas!";
    thread.appendChild(a);
    thread.scrollTop = thread.scrollHeight;
    input.value = "";
    return;
  }

  sendBtn.disabled = true;
  sendBtn.textContent = "...";
  const pending = document.createElement("div");
  pending.className = "chat-bubble user";
  pending.textContent = message;
  thread.appendChild(pending);
  thread.scrollTop = thread.scrollHeight;

  try {
    const res = await fetch("/api/coach/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Gagal menghubungi AI Coach");
    renderCoachHistory(data.history || []);
    input.value = "";
  } catch (err) {
    const errBubble = document.createElement("div");
    errBubble.className = "chat-bubble assistant";
    errBubble.textContent = `Error: ${err.message}`;
    thread.appendChild(errBubble);
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = "Kirim";
  }
}

document.getElementById("ai-chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = document.getElementById("ai-chat-input").value.trim();
  if (!text) return;
  await sendCoachChat(text);
});

document.querySelectorAll(".ai-quick-prompt").forEach((btn) => {
  btn.addEventListener("click", () => sendCoachChat(btn.dataset.prompt));
});

document.getElementById("ai-clear-btn").addEventListener("click", async () => {
  if (state.demoMode && !state.status?.authenticated) {
    renderCoachHistory([]);
    return;
  }
  await fetch("/api/coach/clear", { method: "POST" });
  renderCoachHistory([]);
});

document.getElementById("ai-model-select").addEventListener("change", async (e) => {
  if (state.demoMode && !state.status?.authenticated) return;
  const model = e.target.value;
  const statusEl = document.getElementById("ai-adapt-status");
  const res = await fetch("/api/coach/model", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
  });
  statusEl.classList.remove("hidden");
  if (res.ok) {
    statusEl.textContent = `Model AI aktif diubah ke ${e.target.options[e.target.selectedIndex].text}.`;
  } else {
    statusEl.textContent = "Gagal mengubah model AI.";
  }
  setTimeout(() => statusEl.classList.add("hidden"), 2500);
});

document.getElementById("ai-adapt-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("ai-adapt-btn");
  const statusEl = document.getElementById("ai-adapt-status");
  const noteInput = document.getElementById("ai-adapt-note");

  if (state.demoMode && !state.status?.authenticated) {
    statusEl.classList.remove("hidden");
    statusEl.textContent =
      "Mode Demo bersifat baca-saja. Pada versi penuh, AI akan otomatis memperbarui jadwal minggu ini di server Anda. Klik Hubungi Saya jika tertarik!";
    return;
  }

  btn.disabled = true;
  btn.textContent = "Menyesuaikan...";
  statusEl.classList.remove("hidden");
  statusEl.textContent = "AI sedang membaca data Strava & jadwal minggu ini...";

  try {
    const res = await fetch("/api/coach/adapt-week", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: noteInput.value.trim() }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Gagal menyesuaikan jadwal");
    statusEl.textContent = `Berhasil! ${data.updatedCount} hari diperbarui: ${data.summary}`;
    noteInput.value = "";
    renderCoachHistory(data.history || []);
    await loadDashboard(true);
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = "Sesuaikan Jadwal dengan AI";
  }
});

initApp();
