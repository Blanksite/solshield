// Static-preview port of src/components/FooterWordmark.tsx.
(() => {
  const mark = document.querySelector("#footer .signature-wordmark");
  const canvas = mark.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const text = mark.getAttribute("aria-label");
  const pointer = { x: 0, y: 0, inside: false };
  const canHover = matchMedia("(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)");
  let cells = [];
  let cellSize = 2;
  let glow = 0;
  let frame = 0;
  let width = 0;
  let height = 0;

  function threshold(column, row) {
    const y = row & 7;
    const difference = (column & 7) ^ y;
    const level = ((difference & 1) << 5) | ((y & 1) << 4) | ((difference & 2) << 2)
      | ((y & 2) << 1) | ((difference & 4) >> 1) | ((y & 4) >> 2);
    return (level + 0.5) / 64;
  }

  function setFont(target, size) {
    target.font = `600 ${size}px "Footer Jakarta", system-ui, sans-serif`;
    target.letterSpacing = `${-0.038 * size}px`;
  }

  function paint() {
    ctx.clearRect(0, 0, width, height);
    for (const cell of cells) {
      let tone = cell.tone;
      let edge = 0.055;
      if (glow) {
        const distance = Math.hypot(cell.x + cellSize / 2 - pointer.x, cell.y + cellSize / 2 - pointer.y) / 175;
        if (distance < 1) {
          const k = 1 - distance;
          tone = Math.min(1, tone + k * k * (3 - 2 * k) * glow * 1.15);
          edge = Math.max(edge, Math.sin(distance * Math.PI) * 0.16 * glow);
        }
      }
      if (cell.threshold >= tone + edge) continue;
      ctx.fillStyle = cell.threshold < tone || tone >= 0.995 ? "#e2e4e8" : "#2934ff";
      ctx.fillRect(cell.x, cell.y, cellSize, cellSize);
    }
  }

  function layout() {
    width = Math.max(1, Math.floor(mark.clientWidth));
    cellSize = width < 600 ? 1 : 2;
    const mask = document.createElement("canvas");
    const sample = mask.getContext("2d", { willReadFrequently: true });
    if (!sample) return;
    setFont(sample, 100);
    const size = width / sample.measureText(text).width * 99.2;
    setFont(sample, size);
    const bounds = sample.measureText(text);
    const ascent = bounds.actualBoundingBoxAscent;
    const left = bounds.actualBoundingBoxLeft;
    const textWidth = bounds.actualBoundingBoxRight + left;
    height = Math.ceil(ascent + bounds.actualBoundingBoxDescent + cellSize * 2);
    mask.width = width;
    mask.height = height;
    setFont(sample, size);
    sample.scale(Math.min(1, width / textWidth), 1);
    sample.fillText(text, left, ascent + cellSize);
    const alpha = sample.getImageData(0, 0, width, height).data;
    const rows = Math.ceil(height / cellSize);
    cells = [];
    for (let row = 0; row < rows; row++) {
      const y = row * cellSize;
      const fraction = row / Math.max(1, rows - 1);
      const tone = fraction < .34 ? 1 : Math.max(.24, 1 - (fraction - .34) / .66 * .76);
      for (let column = 0; column * cellSize < width; column++) {
        const x = column * cellSize;
        const sx = Math.min(width - 1, x + Math.floor(cellSize / 2));
        const sy = Math.min(height - 1, y + Math.floor(cellSize / 2));
        const coverage = alpha[(sy * width + sx) * 4 + 3] / 255;
        if (coverage >= .45) cells.push({ x, y, tone: tone * (.72 + .28 * coverage), threshold: threshold(column, row) });
      }
    }
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint();
    mark.dataset.rendered = "";
  }

  function tick() {
    frame = 0;
    const target = pointer.inside && canHover.matches ? 1 : 0;
    glow += (target - glow) * (target ? .24 : .07);
    if (Math.abs(target - glow) < .004) glow = target;
    paint();
    if (glow !== target) queue();
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function leave() {
    pointer.inside = false;
    queue();
  }
  mark.addEventListener("pointermove", event => {
    if (event.pointerType === "touch" || !canHover.matches) return;
    const rect = canvas.getBoundingClientRect();
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    pointer.inside = true;
    queue();
  });
  mark.addEventListener("pointerleave", leave);
  mark.addEventListener("pointercancel", leave);
  canHover.addEventListener("change", leave);
  new ResizeObserver(() => {
    if (Math.floor(mark.clientWidth) !== width) layout();
  }).observe(mark);
  document.fonts.load('600 100px "Footer Jakarta"').then(layout, layout);
})();
