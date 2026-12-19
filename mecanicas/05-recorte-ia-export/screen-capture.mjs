/**
 * Instant Real-Time Screen Compositor for WebGL 3D + 2D Ultrasound Monitor + Visible Badges.
 * Zero external dependencies — works offline & on GitHub Pages without html2canvas or CORS issues.
 */

export function captureWorkspaceSnapshot({
  stageCanvas,
  monitorWindow,
  monitorCanvas,
  badgeSelectors = ["#notch-pin", ".win-pin"],
  backgroundColor = "#dce8e3",
  onBeforeCapture = null,
} = {}) {
  // Force synchronous fresh WebGL & 2D draw before reading pixels
  if (typeof onBeforeCapture === "function") {
    try { onBeforeCapture(); } catch {}
  }

  const stageRect = stageCanvas
    ? stageCanvas.getBoundingClientRect()
    : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const outW = Math.max(320, Math.round(stageRect.width * dpr));
  const outH = Math.max(240, Math.round(stageRect.height * dpr));

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext("2d");

  ctx.save();
  ctx.scale(dpr, dpr);

  // 1. Clean background matching theme
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, stageRect.width, stageRect.height);

  // 2. Draw live WebGL 3D viewport
  if (stageCanvas && stageCanvas.width > 0 && stageCanvas.height > 0) {
    try {
      ctx.drawImage(stageCanvas, 0, 0, stageRect.width, stageRect.height);
    } catch {
      // ignore tainted canvas
    }
  }

  // 3. Draw visible anatomical/probe badges (NOTCH marker, 3D window pins)
  ctx.font = '700 11px "Inter", system-ui, sans-serif';
  ctx.textBaseline = "middle";
  for (const sel of badgeSelectors) {
    for (const el of document.querySelectorAll(sel)) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.1) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const lx = r.left - stageRect.left;
      const ly = r.top - stageRect.top;
      if (lx + r.width < 0 || ly + r.height < 0 || lx > stageRect.width || ly > stageRect.height) continue;

      ctx.fillStyle = style.backgroundColor || "rgba(24, 24, 30, 0.9)";
      ctx.strokeStyle = style.borderColor || "rgba(242, 169, 59, 0.85)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, ly, r.width, r.height, 6);
      else ctx.rect(lx, ly, r.width, r.height);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = style.color || "#ffebc2";
      ctx.textAlign = "center";
      ctx.fillText((el.textContent || "").trim().slice(0, 48), lx + r.width * 0.5, ly + r.height * 0.5);
    }
  }

  // 4. Composite live Floating 2D Ultrasound Monitor (tight bezel + live B-Mode slice)
  if (
    monitorWindow &&
    monitorCanvas &&
    !monitorWindow.classList.contains("is-collapsed") &&
    monitorCanvas.width > 0 &&
    monitorCanvas.height > 0
  ) {
    const mwRect = monitorWindow.getBoundingClientRect();
    const mcRect = monitorCanvas.getBoundingClientRect();
    const mx = mwRect.left - stageRect.left;
    const my = mwRect.top - stageRect.top;
    const cx = mcRect.left - stageRect.left;
    const cy = mcRect.top - stageRect.top;
    const bezelH = Math.min(mwRect.height, (cy - my) + mcRect.height + 8);

    // Monitor dark bezel
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = "#141419";
    ctx.strokeStyle = "rgba(236, 224, 210, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(mx, my, mwRect.width, bezelH, 12);
    else ctx.rect(mx, my, mwRect.width, bezelH);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.stroke();

    // Monitor title bar
    ctx.fillStyle = "#1c1b23";
    ctx.fillRect(mx + 2, my + 2, mwRect.width - 4, 28);
    ctx.fillStyle = "#62c4a6";
    ctx.beginPath();
    ctx.arc(mx + 14, my + 16, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f3ede4";
    ctx.font = '700 10.5px "Inter", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.fillText("ECO 2D · LIVE", mx + 24, my + 16);

    // Live 2D B-Mode ultrasound canvas pixels
    try {
      ctx.drawImage(monitorCanvas, cx, cy, mcRect.width, mcRect.height);
    } catch {
      // ignore
    }
    ctx.restore();
  }

  ctx.restore();
  return out;
}
