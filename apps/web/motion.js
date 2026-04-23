/* eslint-disable */
/**
 * ATS Tailor — Motion engine
 * - Canvas flow-field gradient background
 * - Custom cursor with lag ring
 * - Magnetic CTA
 * - Split-text reveal on hero
 * - Cinematic view transitions
 * - Agent label scramble, score counter tween
 *
 * Exposes `window.Motion` — called from app.js at key moments.
 */
(function () {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ================================================================
   * 1. Canvas flow-field background
   * A few large radial-gradient blobs drifting with sin/cos, blended
   * in "screen" mode. Looks shader-quality at ~30fps.
   * ================================================================ */
  function initBackground() {
    if (reduce) return;
    const canvas = document.getElementById("bg-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    function resize() {
      canvas.width  = innerWidth  * DPR;
      canvas.height = innerHeight * DPR;
      canvas.style.width  = innerWidth  + "px";
      canvas.style.height = innerHeight + "px";
    }
    resize();
    addEventListener("resize", resize, { passive: true });

    // Dark-theme palette — each blob is a saturated glow additively blended
    // on top of the already-dark body background. Screen blend on the canvas
    // element itself means we only emit light, never subtract.
    const blobs = [
      { hue: 188, sat: 100, light: 55, phase: 0.0, rx: 0.28, speed: 0.00020 }, // cyan
      { hue: 268, sat:  90, light: 65, phase: 2.1, rx: 0.26, speed: 0.00016 }, // violet
      { hue: 168, sat:  85, light: 55, phase: 4.3, rx: 0.22, speed: 0.00014 }, // teal
      { hue: 210, sat:  90, light: 60, phase: 5.7, rx: 0.30, speed: 0.00018 }, // azure
    ];

    let mx = 0.5, my = 0.5;
    addEventListener("mousemove", (e) => {
      mx = e.clientX / innerWidth;
      my = e.clientY / innerHeight;
    }, { passive: true });

    let last = 0;
    function frame(t) {
      if (t - last < 24) { requestAnimationFrame(frame); return; }
      last = t;

      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Additive blend — glows stack into bright peaks where they overlap.
      ctx.globalCompositeOperation = "lighter";

      for (const b of blobs) {
        const a = b.phase + t * b.speed;
        const cx = (0.5 + Math.cos(a * 1.0) * 0.32 + Math.sin(a * 0.37) * 0.10) * w;
        const cy = (0.5 + Math.sin(a * 0.8) * 0.32 + Math.cos(a * 0.23) * 0.10) * h;
        const px = cx + (mx - 0.5) * 60 * DPR;
        const py = cy + (my - 0.5) * 60 * DPR;

        const rx = b.rx * Math.max(w, h);
        const g = ctx.createRadialGradient(px, py, rx * 0.02, px, py, rx);
        g.addColorStop(0,   `hsla(${b.hue}, ${b.sat}%, ${b.light}%, 0.32)`);
        g.addColorStop(0.4, `hsla(${b.hue}, ${b.sat}%, ${b.light}%, 0.12)`);
        g.addColorStop(1,   `hsla(${b.hue}, ${b.sat}%, ${b.light}%, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rx, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalCompositeOperation = "source-over";
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ================================================================
   * 2. Magnetic CTA — the primary "Tailor my CV" button drifts toward the cursor
   * ================================================================ */
  function initMagnetic(root = document) {
    if (reduce) return;
    const els = root.querySelectorAll("[data-magnetic]");
    els.forEach((btn) => {
      const strength = Number(btn.dataset.magneticStrength || 14);
      const radius = Number(btn.dataset.magneticRadius || 140);

      function handle(e) {
        const r = btn.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const d  = Math.hypot(dx, dy);
        if (d > radius) {
          btn.style.setProperty("--mx", "0px");
          btn.style.setProperty("--my", "0px");
          return;
        }
        const k = (1 - d / radius) * strength;
        btn.style.setProperty("--mx", `${(dx / radius) * k}px`);
        btn.style.setProperty("--my", `${(dy / radius) * k}px`);
      }
      function reset() {
        btn.style.setProperty("--mx", "0px");
        btn.style.setProperty("--my", "0px");
      }
      document.addEventListener("mousemove", handle, { passive: true });
      btn.addEventListener("mouseleave", reset);
    });
  }

  /* ================================================================
   * 4. Split-text reveal on any [data-split]
   * Splits into word-by-word spans, staggers the reveal.
   * ================================================================ */
  function split(el, baseDelay = 40) {
    if (!el) return;
    if (el.dataset.splitDone) return;
    el.dataset.splitDone = "1";
    const original = el.textContent || "";
    const lines = original.split("\n").filter(Boolean);
    const html = lines
      .map((line) => {
        const words = line.trim().split(/\s+/);
        return words
          .map((w, i) => {
            const delay = baseDelay * i;
            const safe = w.replace(/</g, "&lt;").replace(/>/g, "&gt;");
            return `<span class="split-word"><span style="animation-delay:${delay}ms">${safe}</span></span>`;
          })
          .join(" ");
      })
      .join('<br/>');
    el.innerHTML = html;
  }
  function initSplit() {
    document.querySelectorAll("[data-split]").forEach((el) => split(el, Number(el.dataset.splitDelay) || 40));
  }

  /* ================================================================
   * 5. Counter tween — animate numbers when their value changes.
   * Usage: Motion.tween(el, targetNumber, { duration, suffix })
   * ================================================================ */
  function tween(el, target, opts = {}) {
    if (!el) return;
    const duration = opts.duration ?? 900;
    const suffix   = opts.suffix ?? "";
    const decimals = opts.decimals ?? 0;
    const from = Number(String(el.textContent).replace(/[^\d.\-]/g, "")) || 0;
    const diff = target - from;
    if (!diff) { el.textContent = format(target, decimals) + suffix; return; }
    const start = performance.now();
    function step(now) {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
      const v = from + diff * eased;
      el.textContent = format(v, decimals) + suffix;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function format(n, dec) { return dec ? n.toFixed(dec) : Math.round(n).toString(); }

  /* ================================================================
   * 6. Cinematic view transition wrapper — fades/translates the outgoing
   * view, then swaps. app.js calls this via Motion.transitionToView(name).
   * ================================================================ */
  function transitionToView(name, mount) {
    const views = Array.from(document.querySelectorAll("section[id^='view-']"));
    const nextEl = document.getElementById(`view-${name}`);
    if (!nextEl) { mount?.(); return; }
    const currentEl = views.find((v) => !v.classList.contains("hidden") && v.id !== `view-${name}`);

    const swap = () => {
      views.forEach((v) => v.classList.add("hidden"));
      nextEl.classList.remove("hidden", "view-leaving");
      nextEl.classList.remove("view"); void nextEl.offsetWidth; nextEl.classList.add("view");
      // Attach magnetic to any new CTAs in the incoming view.
      initMagnetic(nextEl);
      mount?.();
    };

    if (!currentEl || reduce) { swap(); return; }
    currentEl.classList.add("view-leaving");
    setTimeout(swap, 300);
  }

  /* ================================================================
   * 7. Agent label scramble — when an agent becomes active, briefly
   * scramble its label characters then settle to the real text.
   * ================================================================ */
  function scrambleIn(el, duration = 520) {
    if (!el || reduce) return;
    const target = el.textContent || "";
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789▮▯◈◉◎";
    const start = performance.now();
    function step(now) {
      const p = Math.min(1, (now - start) / duration);
      const revealed = Math.floor(target.length * p);
      let out = target.slice(0, revealed);
      for (let i = revealed; i < target.length; i++) {
        if (target[i] === " ") out += " ";
        else out += chars[Math.floor(Math.random() * chars.length)];
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = target;
    }
    requestAnimationFrame(step);
  }

  /* ================================================================
   * 8. Reveal helper — add `.reveal` to an element (used by the PDF
   * preview iframe after its content loads).
   * ================================================================ */
  function reveal(el) {
    if (!el) return;
    requestAnimationFrame(() => el.classList.add("reveal"));
  }

  /* ================================================================
   * 9. Bootstrap
   * ================================================================ */
  function bootstrap() {
    initBackground();
    initMagnetic();
    initSplit();
  }

  window.Motion = { bootstrap, tween, transitionToView, scrambleIn, reveal, split, initMagnetic };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();
