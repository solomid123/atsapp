/* eslint-disable */
/**
 * ATS Tailor — front-end controller.
 * Single-file, no build step. Talks to the Express API at same-origin.
 */

const AGENTS = [
  { id: "resume_parser",      label: "Resume Parser" },
  { id: "jd_parser",          label: "JD Parser" },
  { id: "fact_locker",        label: "Fact Locker", deterministic: true },
  { id: "evidence_mapper",    label: "Evidence Mapper" },
  { id: "gap_analyzer",       label: "Gap Analyzer", deterministic: true },
  { id: "bullet_rewriter",    label: "Bullet Rewriter" },
  { id: "verifier",           label: "Verifier (adversarial)" },
  { id: "skill_tailor",       label: "Skill Tailor" },
  { id: "keyword_integrator", label: "Keyword Integrator", deterministic: true },
  { id: "ats_formatter",      label: "ATS Formatter", deterministic: true },
  { id: "visual_formatter",   label: "Visual Formatter + Scorer", deterministic: true },
];

const state = {
  cvText: "",
  cvFilename: "",
  jdText: "",
  runId: null,
  events: [],
  agentStatus: {},          // id -> "queued" | "running" | "done" | "error"
  hallucinations: 0,
  verifications: 0,
  retries: 0,
  lockedFields: null,
  logEntries: [],
  result: null,
  templates: [],            // [{ id, label, description }]
  template: "classic",      // currently-selected template id
};

/* ============== Utility ============== */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ============== Views ============== */
function showView(name) {
  const doSwap = () => updateStepper(name);
  if (window.Motion?.transitionToView) {
    window.Motion.transitionToView(name, doSwap);
  } else {
    $$("section[id^='view-']").forEach((s) => s.classList.add("hidden"));
    $(`#view-${name}`).classList.remove("hidden");
    doSwap();
  }
}

function updateStepper(name) {
  const step = { upload: 1, progress: 2, results: 3 }[name] ?? 1;
  $$(".step-item").forEach((li) => {
    const n = Number(li.dataset.step);
    const dot = li.querySelector(".step-dot");
    if (n < step)        { li.dataset.active = "past";    dot.innerHTML = '&#10003;'; }
    else if (n === step) { li.dataset.active = "current"; dot.textContent = n; }
    else                 { li.dataset.active = "future";  dot.textContent = n; }
  });
  if (name === "results") {
    const li4 = $$(".step-item")[3];
    if (li4) li4.dataset.active = "current";
  }
}

/* ============== Boot clock (top-right) ============== */
function initClock() {
  const tick = () => {
    const host = $("#clock");
    if (!host) return;
    const d = new Date();
    const h = String(d.getUTCHours()).padStart(2, "0");
    const m = String(d.getUTCMinutes()).padStart(2, "0");
    const s = String(d.getUTCSeconds()).padStart(2, "0");
    host.textContent = `${h}:${m}:${s} UTC`;
  };
  tick();
  setInterval(tick, 1000);
}

/* ============== Segmented progress bar ============== */
const SEG_COUNT = 24;
function buildSegBar() {
  const bar = $("#seg-bar");
  if (!bar || bar.children.length) return;
  for (let i = 0; i < SEG_COUNT; i++) bar.appendChild(el("span"));
}
function paintSegBar(ratio) {
  const bar = $("#seg-bar");
  if (!bar) return;
  const on = Math.round(ratio * SEG_COUNT);
  [...bar.children].forEach((c, i) =>
    c.classList.toggle("on", i < on)
  );
}

/* ============== Template picker ============== */
async function initTemplates() {
  try {
    const r = await fetch("/api/templates").then((r) => r.json());
    state.templates = r.templates ?? [];
  } catch {
    state.templates = [
      { id: "classic", label: "Classic LaTeX", description: "Academic serif, centered name, boxed dates." },
      { id: "banking", label: "Banking (moderncv)", description: "Sans-serif, blue accents, right-aligned contacts." },
    ];
  }
  renderTemplatePicker();
}

/**
 * Tiny inline SVG mock thumbnails that approximate each template's layout.
 * These are purely decorative — they let the user see the shape before running.
 */
const TEMPLATE_MOCKS = {
  classic: `
    <svg viewBox="0 0 260 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;">
      <rect width="260" height="150" fill="#fff"/>
      <text x="130" y="28" text-anchor="middle" font-family="Inter, 'Helvetica Neue', Arial, sans-serif" font-weight="800" font-size="17" fill="#111" letter-spacing="-0.5">JOHN DOE</text>
      <text x="130" y="40" text-anchor="middle" font-family="'Fira Mono', monospace" font-size="6.5" fill="#222">☎ 555·555·5555  |  ✉ hello@email.com  |  ⌂ San Francisco, CA</text>
      <text x="22" y="58" font-family="Inter, sans-serif" font-weight="800" font-size="8" fill="#111">EXPERIENCE</text>
      <line x1="20" y1="62" x2="240" y2="62" stroke="#d4d4d4" stroke-width="2"/>
      <text x="22" y="76" font-family="Inter, sans-serif" font-weight="700" font-size="7.5" fill="#111">SLB Group</text>
      <text x="238" y="76" text-anchor="end" font-family="Inter" font-size="6.5" fill="#4d4d4d">Sept. 2021 — Present</text>
      <text x="22" y="86" font-family="Inter" font-style="italic" font-size="7" fill="#111">Design engineer</text>
      <text x="238" y="86" text-anchor="end" font-family="Inter" font-size="6.5" fill="#4d4d4d">Paris, FR</text>
      <circle cx="28" cy="96" r="0.9" fill="#111"/><line x1="34" y1="96" x2="228" y2="96" stroke="#777" stroke-width="0.3"/>
      <circle cx="28" cy="104" r="0.9" fill="#111"/><line x1="34" y1="104" x2="220" y2="104" stroke="#777" stroke-width="0.3"/>
      <circle cx="28" cy="112" r="0.9" fill="#111"/><line x1="34" y1="112" x2="232" y2="112" stroke="#777" stroke-width="0.3"/>
      <text x="22" y="128" font-family="Inter" font-weight="800" font-size="7.5" fill="#111">SKILLS</text>
      <line x1="20" y1="131" x2="240" y2="131" stroke="#d4d4d4" stroke-width="1.4"/>
      <text x="22" y="142" font-family="Inter" font-size="6.5" fill="#161616"><tspan font-weight="700">Languages</tspan> : Python, JavaScript, SQL, TypeScript</text>
    </svg>`,
  banking: `
    <svg viewBox="0 0 260 150" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;">
      <rect width="260" height="150" fill="#fff"/>
      <text x="22" y="32" font-family="Lato, sans-serif" font-weight="300" font-size="20" fill="#222">John<tspan font-weight="700"> Doe</tspan></text>
      <text x="22" y="44" font-family="Lato, sans-serif" font-style="italic" font-size="7" fill="#888">Mechanical engineer</text>
      <text x="238" y="24" text-anchor="end" font-family="Lato, sans-serif" font-size="6" fill="#888">Paris, France</text>
      <text x="238" y="34" text-anchor="end" font-family="Lato, sans-serif" font-size="6" fill="#888">+33 6 00 00 00 00</text>
      <text x="238" y="44" text-anchor="end" font-family="Lato, sans-serif" font-size="6" fill="#888">john@doe.fr</text>
      <rect x="22" y="62" width="36" height="2" fill="#3F81C1"/>
      <text x="66" y="67" font-family="Lato" font-weight="700" font-size="10" fill="#3F81C1">Experience</text>
      <text x="22" y="86" font-family="Lato" font-size="6" fill="#888">2021–2024</text>
      <text x="76" y="86" font-family="Lato" font-weight="700" font-size="7" fill="#222">Design engineer</text>
      <text x="76" y="94" font-family="Lato" font-style="italic" font-size="6" fill="#222">SLB Group, Paris</text>
      <circle cx="80" cy="104" r="1" fill="#888"/><line x1="86" y1="104" x2="230" y2="104" stroke="#bbb" stroke-width="0.3"/>
      <circle cx="80" cy="112" r="1" fill="#888"/><line x1="86" y1="112" x2="220" y2="112" stroke="#bbb" stroke-width="0.3"/>
      <circle cx="80" cy="120" r="1" fill="#888"/><line x1="86" y1="120" x2="225" y2="120" stroke="#bbb" stroke-width="0.3"/>
    </svg>`,
};

function renderTemplatePicker() {
  const host = $("#template-picker");
  if (!host) return;
  host.innerHTML = "";
  for (const tpl of state.templates) {
    const selected = tpl.id === state.template;
    const card = el("button", "tpl-card");
    card.type = "button";
    card.dataset.template = tpl.id;
    card.dataset.selected = String(selected);
    card.innerHTML = `
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="meta">// ${esc(tpl.id.toUpperCase())}</p>
          <p class="display font-bold text-lg mt-1">${esc(tpl.label)}</p>
        </div>
      </div>
      <div class="tpl-mock">${TEMPLATE_MOCKS[tpl.id] ?? ""}</div>
      <p class="text-[11px] text-[var(--ink-dim)] leading-relaxed mt-4">${esc(tpl.description)}</p>`;
    card.addEventListener("click", () => {
      state.template = tpl.id;
      renderTemplatePicker();
    });
    host.appendChild(card);
  }
}

function renderResultsTemplateSwitcher() {
  const host = $("#results-template-switcher");
  if (!host) return;
  host.innerHTML = "";
  for (const tpl of state.templates) {
    const selected = tpl.id === state.template;
    const chip = el("button", "chip");
    chip.type = "button";
    chip.textContent = tpl.label.toUpperCase();
    if (selected) chip.dataset.active = "true";
    chip.addEventListener("click", () => {
      if (state.template === tpl.id) return;
      state.template = tpl.id;
      updateResultsPreview();
      renderResultsTemplateSwitcher();
    });
    host.appendChild(chip);
  }
}

function updateResultsPreview() {
  if (!state.runId) return;
  const frame = $("#preview-frame");
  if (frame) {
    // Load the *actual PDF* into the iframe so the browser's native PDF
    // viewer shows up with zoom, page nav, search, print, fit-to-width, etc.
    // Server caches the rendered bytes per (run, template) so flipping
    // templates after the first render is effectively instant.
    const overlay = $("#preview-loading");
    if (overlay) overlay.classList.remove("hidden");
    frame.classList.remove("reveal");
    const q = `?template=${encodeURIComponent(state.template)}#toolbar=1&navpanes=0&view=FitH`;
    frame.src = `/api/runs/${state.runId}/pdf${q}`;
    const onReady = () => {
      if (overlay) overlay.classList.add("hidden");
      window.Motion?.reveal?.(frame);
    };
    frame.addEventListener("load", onReady, { once: true });
    setTimeout(onReady, 8000); // hard fallback if `load` doesn't fire for PDFs
  }
  const pdf = $("#dl-pdf");
  if (pdf) {
    pdf.href = `/api/runs/${state.runId}/pdf?template=${encodeURIComponent(state.template)}&download=1&t=${Date.now()}`;
    // Unique per-run per-template filename so a stale "resume-tailored.pdf"
    // on disk can never be confused with a fresh export.
    const stamp = new Date().toISOString().slice(0, 10);
    pdf.setAttribute(
      "download",
      `resume-tailored-${state.template}-${state.runId.slice(0, 8)}-${stamp}.pdf`
    );
  }
}

/* ============== STEP 1: Upload ============== */
async function initProvider() {
  try {
    const r = await fetch("/health").then((r) => r.json());
    if (r.ok) {
      const short = (r.provider || "").split("—")[0].trim().toUpperCase();
      $("#provider-label").textContent = r.configured ? short : "NOT CONFIGURED";
      $("#footer-provider").textContent = short || "AZURE.AI.FOUNDRY";
      const badge = $("#provider-badge");
      if (badge) {
        badge.classList.remove("hidden");
        badge.classList.add("inline-flex");
      }
    }
  } catch {}
}

function validateReady() {
  $("#run-btn").disabled = !(state.cvText && state.jdText.trim().length > 80);
}

function bindUpload() {
  const drop = $("#drop-zone");
  const input = $("#cv-input");

  const handleFile = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("cv", file);
    drop.classList.add("opacity-50");
    try {
      const r = await fetch("/api/upload-cv", { method: "POST", body: fd });
      if (!r.ok) throw new Error((await r.json()).error || "upload failed");
      const { text, filename } = await r.json();
      state.cvText = text;
      state.cvFilename = filename;
      $("#cv-filename").textContent = filename;
      $("#cv-meta").textContent = `${text.length.toLocaleString()} CHARS PARSED`;
      $("#cv-status").classList.remove("hidden");
      $("#cv-status").style.display = "flex";
      drop.classList.add("hidden");
      validateReady();
    } catch (err) {
      alert("Upload failed: " + err.message);
    } finally {
      drop.classList.remove("opacity-50");
    }
  };

  input.addEventListener("change", (e) => handleFile(e.target.files[0]));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("dragover"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault(); drop.classList.remove("dragover");
    handleFile(e.dataTransfer.files[0]);
  });

  $("#cv-clear").addEventListener("click", () => {
    state.cvText = ""; state.cvFilename = "";
    $("#cv-status").classList.add("hidden");
    $("#cv-status").style.display = "";
    drop.classList.remove("hidden");
    input.value = "";
    validateReady();
  });

  $("#cv-paste-toggle").addEventListener("click", () => {
    const ta = $("#cv-paste");
    ta.classList.toggle("hidden");
    ta.focus();
  });
  $("#cv-paste").addEventListener("input", (e) => {
    state.cvText = e.target.value.trim();
    state.cvFilename = "pasted.txt";
    validateReady();
  });

  $("#jd-input").addEventListener("input", (e) => {
    state.jdText = e.target.value;
    $("#jd-chars").textContent = state.jdText.length;
    validateReady();
  });

  $("#jd-sample").addEventListener("click", async () => {
    const jd = await fetch("/examples/jd-automotive.txt").then((r) => r.text()).catch(() => null);
    if (jd) {
      $("#jd-input").value = jd;
      $("#jd-input").dispatchEvent(new Event("input"));
    }
  });

  $("#run-btn").addEventListener("click", startRun);
  $("#restart-btn")?.addEventListener("click", () => {
    state.runId = null;
    state.events = [];
    state.result = null;
    showView("upload");
  });
}

/* ============== STEP 2: Run + Stream ============== */
function buildAgentList() {
  const ol = $("#agent-list");
  ol.innerHTML = "";
  AGENTS.forEach((a, i) => {
    state.agentStatus[a.id] = "queued";
    const li = el("li", "agent-row");
    li.dataset.agent = a.id;
    li.dataset.state = "queued";
    const num = String(i + 1).padStart(2, "0");
    li.innerHTML = `
      <div class="agent-num">${num}</div>
      <div class="min-w-0">
        <p class="agent-name">${esc(a.label)}${a.deterministic ? ' <span class="mono" style="color:var(--ink-ghost);font-size:8px;margin-left:4px;">DET</span>' : ""}</p>
        <p class="agent-summary">—</p>
      </div>
      <div class="agent-status">QUEUED</div>`;
    ol.appendChild(li);
  });
  buildSegBar();
  paintSegBar(0);
}

function setAgentState(id, status, summary) {
  state.agentStatus[id] = status;
  const li = $(`li[data-agent="${id}"]`);
  if (!li) return;
  li.dataset.state = status;
  const badge = li.querySelector(".agent-status");
  const sum = li.querySelector(".agent-summary");
  if (badge) {
    badge.textContent = status.toUpperCase();
    if (status === "running") window.Motion?.scrambleIn?.(badge, 420);
  }
  if (summary && sum) sum.textContent = summary;

  const doneCount = AGENTS.filter((a) => state.agentStatus[a.id] === "done").length;
  $("#progress-label").textContent = `${String(doneCount).padStart(2,"0")} / ${AGENTS.length}`;
  paintSegBar(doneCount / AGENTS.length);
}

async function startRun() {
  showView("progress");
  buildAgentList();
  $("#rewrite-log").innerHTML = '<p class="meta italic">STARTING PIPELINE…</p>';
  $("#locked-chips").innerHTML = '<span class="meta">WAITING FOR FACT LOCKER…</span>';
  $("#status-line").textContent = "BOOTING AGENT MESH…";
  state.hallucinations = 0; state.verifications = 0; state.retries = 0;
  updateVerifierPanel();

  const r = await fetch("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cv_text: state.cvText,
      jd_text: state.jdText,
      template: state.template,
    }),
  });
  if (!r.ok) {
    const err = (await r.json().catch(() => ({}))).error || "failed to create run";
    alert("Couldn't start: " + err);
    showView("upload");
    return;
  }
  const { run_id } = await r.json();
  state.runId = run_id;

  const es = new EventSource(`/api/runs/${run_id}/stream`);
  es.addEventListener("agent_start", (e) => {
    const { agent } = JSON.parse(e.data);
    setAgentState(agent, "running");
    $("#status-line").innerHTML = `Running <span class="font-semibold">${agentLabel(agent)}</span>…`;
  });
  es.addEventListener("agent_complete", (e) => {
    const { agent, summary } = JSON.parse(e.data);
    setAgentState(agent, "done", summary);
    // Extract locked fields summary on fact_locker done
    if (agent === "fact_locker") {
      // We'll populate chips when bullet events arrive; summary is enough for now.
    }
  });
  es.addEventListener("agent_error", (e) => {
    const { agent, error } = JSON.parse(e.data);
    setAgentState(agent, "error", error);
    $("#status-line").innerHTML = `<span class="text-error font-semibold">${agentLabel(agent)} failed.</span> ${esc(error)}`;
  });
  es.addEventListener("bullet_generated", (e) => {
    const { bullet } = JSON.parse(e.data);
    appendLogEntry({ kind: "bullet", bullet });
  });
  es.addEventListener("verifier_report", (e) => {
    const { report } = JSON.parse(e.data);
    state.verifications++;
    if (report.verdict === "reject") {
      state.hallucinations += report.violations.length;
      state.retries++;
      appendLogEntry({ kind: "reject", report });
    }
    updateVerifierPanel();
  });
  es.addEventListener("complete", async () => {
    es.close();
    const result = await fetch(`/api/runs/${run_id}/result`).then((r) => r.json());
    state.result = result;
    renderResults(result);
  });
  es.addEventListener("error", (e) => {
    try {
      const data = JSON.parse(e.data);
      if (data?.message) {
        $("#status-line").innerHTML = `<span class="text-error font-semibold">Pipeline error:</span> ${esc(data.message)}`;
      }
    } catch {}
  });
}

function agentLabel(id) {
  const a = AGENTS.find((x) => x.id === id);
  return a ? a.label : id;
}

function updateVerifierPanel() {
  const t = window.Motion?.tween;
  if (t) {
    t($("#halluc-count"), state.hallucinations, { duration: 420 });
    t($("#verif-count"),  state.verifications,  { duration: 420 });
    t($("#retry-count"),  state.retries,        { duration: 420 });
  } else {
    $("#halluc-count").textContent = state.hallucinations;
    $("#verif-count").textContent  = state.verifications;
    $("#retry-count").textContent  = state.retries;
  }
  $("#log-meta").textContent = `${state.verifications} verified · ${state.retries} retried`;
}

function appendLogEntry({ kind, bullet, report }) {
  const log = $("#rewrite-log");
  if (log.firstChild && log.firstChild.tagName === "P") log.innerHTML = "";
  const time = new Date().toISOString().slice(11, 19);
  const card = el("article", "log-entry" + (kind === "reject" ? " reject" : ""));

  if (kind === "bullet") {
    const tagCls = bullet.classification === "DIRECT" ? "tag ok" : "tag hot";
    card.innerHTML = `
      <div class="head">
        <span class="meta">${esc(time)}</span>
        <span class="${tagCls}">${esc(bullet.classification)}</span>
        <span class="meta ml-auto">CONF ${bullet.confidence?.toFixed?.(2) ?? "—"}</span>
      </div>
      <p class="orig leading-snug">${esc(bullet.original_text ?? "")}</p>
      <p class="new leading-snug">${esc(bullet.new_text ?? "")}</p>`;
  } else if (kind === "reject") {
    card.innerHTML = `
      <div class="head">
        <span class="meta" style="color:var(--danger)">${esc(time)}</span>
        <span class="tag err">REJECTED → RETRY</span>
      </div>
      <p class="meta" style="color:var(--danger);margin-bottom:6px;">${report.violations.length} VIOLATION${report.violations.length !== 1 ? "S" : ""}</p>
      <ul class="text-xs space-y-1" style="color:var(--ink-dim);">
        ${report.violations.slice(0, 3).map((v) => `<li><span class="mono" style="color:var(--danger);font-weight:700">${esc(v.rule)}</span> — ${esc(v.explanation)}</li>`).join("")}
      </ul>`;
  }
  log.prepend(card);
}

/* ============== STEP 3+4: Results (PDF-first) ============== */
function renderResults(result) {
  showView("results");

  const id = state.runId;

  // Render the template switcher chips above the preview.
  renderResultsTemplateSwitcher();

  // Load the live HTML preview into the iframe — this is the same document
  // that the PDF endpoint renders with Puppeteer.
  updateResultsPreview();

  // Downloads — filename already set in updateResultsPreview(); don't overwrite.
  $("#dl-ats").href = `/api/runs/${id}/ats`;
  $("#dl-ats").setAttribute("download", "resume-ats.txt");

  // Subtitle + hero summary chips
  const em = result.evidence_map;
  $("#result-subtitle").textContent = em.is_cross_domain
    ? `CROSS-DOMAIN TAILORING · ${(em.cv_sector || "—").toUpperCase()} → ${(em.jd_sector || "—").toUpperCase()}`
    : `TAILORED · ${(em.jd_sector || "TARGET ROLE").toUpperCase()}`;

  // Scores — tweened
  const s = result.scores;
  const t = window.Motion?.tween;
  if (t) {
    t($("#score-overall"),  Math.round(s.overall * 100),              { duration: 1100 });
    t($("#score-ats"),      Math.round(s.ats_keyword_coverage * 100), { duration: 1100, suffix: "%" });
    t($("#score-evidence"), Math.round(s.evidence_strength * 100),    { duration: 1100, suffix: "%" });
    t($("#score-honesty"),  Math.round(s.domain_honesty * 100),       { duration: 1100, suffix: "%" });
    t($("#score-halluc"),   s.hallucination_count,                    { duration: 1100 });
  } else {
    $("#score-overall").textContent  = Math.round(s.overall * 100);
    $("#score-ats").textContent      = Math.round(s.ats_keyword_coverage * 100) + "%";
    $("#score-evidence").textContent = Math.round(s.evidence_strength * 100) + "%";
    $("#score-honesty").textContent  = Math.round(s.domain_honesty * 100) + "%";
    $("#score-halluc").textContent   = s.hallucination_count;
  }

  // Summary chips in the disclosure header (one glance at the quality)
  const chips = $("#summary-chips");
  if (chips) {
    chips.innerHTML = [
      `${Math.round(s.overall * 100)}% OVERALL`,
      `${Math.round(s.ats_keyword_coverage * 100)}% KEYWORDS`,
      `${s.hallucination_count} HALLUC BLOCKED`,
    ]
      .map((t) => `<span class="tag">${esc(t)}</span>`)
      .join("");
  }

  // Honest gaps
  const gaps = $("#gaps-list");
  gaps.innerHTML = "";
  if (!result.skill_gaps?.length) {
    gaps.innerHTML = '<li class="meta">NO HONEST GAPS — EVERY MUST-HAVE KEYWORD WAS SUPPORTED BY YOUR CV.</li>';
  } else {
    for (const g of result.skill_gaps) {
      const li = el("li", "flex items-start gap-2");
      li.innerHTML = `
        <span class="tag err dot" style="flex-shrink:0;margin-top:2px;"></span>
        <div class="min-w-0">
          <p class="font-semibold text-sm">${esc(g.skill)}</p>
          <p class="meta">${esc((g.jd_importance || "").replace("_", " "))}</p>
        </div>`;
      gaps.appendChild(li);
    }
  }

  // Bullets — compact before/after stack
  const bullets = result.final_bullets ?? [];
  $("#bullets-count").textContent = `${bullets.length} REWRITTEN`;
  const host = $("#bullets-list");
  host.innerHTML = "";
  for (const b of bullets) {
    const card = el("article", "log-entry");
    card.innerHTML = `
      <p class="orig" style="font-size:11px;">${esc(b.original_text ?? "")}</p>
      <p class="new"  style="font-size:12px;">${esc(b.new_text)}</p>`;
    host.appendChild(card);
  }
}

/* ============== Locked fields chips ============== */
function renderLockedChips(locked) {
  const host = $("#locked-chips");
  if (!host) return;
  const fields = [
    ["COMPANY", locked.companies],
    ["CITY",    locked.cities],
    ["COUNTRY", locked.countries],
    ["TITLE",   locked.titles],
    ["DATE",    locked.dates],
  ];
  const chips = [];
  for (const [label, list] of fields) {
    if (!list) continue;
    for (const v of list) {
      if (!v) continue;
      chips.push(`<span class="locked-chip"><span style="color:var(--ink-dim)">${esc(label)}</span> ${esc(v)}</span>`);
    }
  }
  host.innerHTML = chips.length
    ? chips.slice(0, 20).join("")
    : '<span class="meta">NO FACTS LOCKED YET</span>';
}

/* ============== STEP 5: History ============== */
function bindHistoryButtons() {
  const open = $("#btn-history");
  if (open) open.addEventListener("click", openHistory);
  const close = $("#history-close");
  if (close) close.addEventListener("click", () => showView(state.runId ? "results" : "upload"));
}

async function openHistory() {
  showView("history");
  const host = $("#history-list");
  host.innerHTML = '<p class="meta p-6">LOADING…</p>';
  try {
    const r = await fetch("/api/history/runs").then((r) => r.json());
    const rows = r.runs ?? [];
    if (!rows.length) {
      host.innerHTML =
        '<p class="meta p-6">NO SAVED RUNS YET. Tailor a CV and it\'ll show up here.</p>';
      return;
    }
    host.innerHTML = rows.map(renderHistoryItem).join("");
    host.querySelectorAll("[data-open]").forEach((btn) => {
      btn.addEventListener("click", () => openPastRun(btn.dataset.open));
    });
    host.querySelectorAll("[data-delete]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteHistoryRun(btn.dataset.delete);
      });
    });
  } catch (err) {
    host.innerHTML = `<p class="meta p-6" style="color:var(--err)">LOAD FAILED: ${esc(err.message)}</p>`;
  }
}

function renderHistoryItem(run) {
  const score =
    run.overall_score == null
      ? "—"
      : `${Math.round(run.overall_score * 100)}%`;
  const created = new Date(run.created_at);
  const when = created.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const title = run.job_title || "UNTITLED ROLE";
  const company = run.job_company ? ` · ${run.job_company}` : "";
  const file = run.resume_filename ? run.resume_filename : "";
  const statusColor =
    run.status === "done" ? "var(--ok)" : run.status === "error" ? "var(--err)" : "var(--accent)";
  return `
    <div class="history-row flex items-center gap-4 px-5 py-4 border-b border-[var(--line)] hover:bg-[rgba(255,255,255,0.02)] transition-colors cursor-pointer"
         data-open="${esc(run.id)}">
      <div class="flex-1 min-w-0">
        <p class="display font-semibold text-[15px] truncate">${esc(title)}<span style="color:var(--ink-dim)">${esc(company)}</span></p>
        <p class="meta mt-1">
          <span style="color:${statusColor}">● ${esc(run.status.toUpperCase())}</span>
          <span class="mx-2" style="color:var(--ink-dim)">·</span>
          <span>${esc(run.template.toUpperCase())}</span>
          <span class="mx-2" style="color:var(--ink-dim)">·</span>
          <span>${esc(when)}</span>
          ${file ? `<span class="mx-2" style="color:var(--ink-dim)">·</span><span>${esc(file)}</span>` : ""}
        </p>
      </div>
      <div class="text-right">
        <p class="display font-bold text-[22px] leading-none">${score}</p>
        <p class="meta" style="color:var(--ink-dim)">OVERALL</p>
      </div>
      <button data-delete="${esc(run.id)}" type="button"
        class="ml-3 px-2 py-1 border border-[var(--line-hi)] hover:bg-[rgba(255,100,100,0.08)] meta"
        title="Delete this run">×</button>
    </div>`;
}

async function openPastRun(run_id) {
  try {
    const r = await fetch(`/api/history/runs/${run_id}/rehydrate`, { method: "POST" });
    if (!r.ok) {
      const err = (await r.json().catch(() => ({}))).error || "could not open run";
      alert(err);
      return;
    }
    const res = await fetch(`/api/runs/${run_id}/result`).then((r) => r.json());
    state.runId = run_id;
    state.template = res?.visual_html ? state.template : state.template;
    state.result = res;
    renderResults(res);
  } catch (err) {
    alert("Failed to open run: " + err.message);
  }
}

async function deleteHistoryRun(run_id) {
  if (!confirm("Delete this saved run? This can't be undone.")) return;
  try {
    await fetch(`/api/history/runs/${run_id}`, { method: "DELETE" });
    openHistory();
  } catch (err) {
    alert("Delete failed: " + err.message);
  }
}

/* ============== Boot ============== */
initProvider();
initTemplates();
initClock();
bindUpload();
bindHistoryButtons();
