/* The SolShield guard: a shield that looks around and shows what it thinks. The BuildCheck page has the same character. */
(() => {
  const eyes = {
    open: [[".###.", ".###.", ".###.", ".###.", "....."], [".###.", ".###.", ".###.", ".###.", "....."]],
    work: [[".....", ".###.", ".###.", ".###.", "....."], [".....", ".###.", ".###.", ".###.", "....."]],
    blink: [[".....", ".....", "#####", ".....", "....."], [".....", ".....", "#####", ".....", "....."]],
    sleep: [[".....", ".....", ".....", "#####", "....."], [".....", ".....", ".....", "#####", "....."]],
    wink: [[".###.", ".###.", ".###.", ".###.", "....."], [".....", ".....", "#####", ".....", "....."]],
    good: [["..#..", ".###.", "##.##", "#...#", "....."], ["..#..", ".###.", "##.##", "#...#", "....."]],
    warn: [[".###.", ".###.", ".###.", ".###.", "....."], ["#####", ".....", ".###.", ".###.", "....."]],
    bad: [["#####", "#...#", "#...#", "#...#", "#####"], ["#####", "#...#", "#...#", "#...#", "#####"]],
  };
  const drawing = `<span class="guard-body"><svg viewBox="0 -24 200 262" aria-hidden="true" focusable="false">
    <defs><pattern id="guard-dots" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="4.6" height="4.6" fill="#141b52"/></pattern></defs>
    <ellipse class="guard-shadow" cx="100" cy="229" rx="46" ry="6"/><circle class="guard-ring" cx="100" cy="106" r="96"/>
    <g class="guard-fins"><path d="M17 58 5 66v38l12 10z"/><path d="m183 58 12 8v38l-12 10z"/><rect x="8.5" y="80" width="5" height="9"/><rect x="186.5" y="80" width="5" height="9"/></g>
    <g class="guard-plate"><path fill="#4353ff" d="M100 6 22 34v70c0 54 36 90 78 108z"/><path fill="#1d29c9" d="m100 6 78 28v70c0 54-36 90-78 108z"/>
      <path class="guard-edge" d="m100 6 78 28v70c0 54-36 90-78 108-42-18-78-54-78-108V34z"/><path class="guard-inner" d="m100 22 64 23v59c0 45-29 75-64 91-35-16-64-46-64-91V45z"/></g>
    <rect class="guard-tip" x="94" y="-18" width="12" height="12"/>
    <g class="guard-visor"><path class="guard-glass" d="M50 56h100l8 8v54l-10 10H52l-10-10V64z"/><g transform="translate(49 64)"><rect width="102" height="54" fill="url(#guard-dots)"/><g class="guard-face"></g></g><path class="guard-scan" d="M46 66h108"/></g>
    <g class="guard-lights"><rect x="73" y="147" width="12" height="12"/><rect x="94" y="147" width="12" height="12"/><rect x="115" y="147" width="12" height="12"/></g>
  </svg></span>`;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");

  window.solshieldGuard = function guard(button) {
    button.innerHTML = drawing;
    button.hidden = false;
    const face = button.querySelector(".guard-face"), body = button.querySelector(".guard-body"), lights = button.querySelectorAll(".guard-lights rect");
    const now = { x: 0, y: 0 }, gaze = { x: 0, y: 0 };
    let mood = "idle", short = null, asleep = false, target = null, pointer = null, frame = 0, nap = 0, wink = 0, drawn = "";

    function draw() {
      const name = short ?? (asleep && mood === "idle" ? "sleep" : mood === "idle" ? "open" : mood);
      const key = name + gaze.x + gaze.y;
      if (key === drawn) return;
      drawn = key;
      const lit = [];
      eyes[name].forEach((eye, side) => {
        const left = (side ? 9 : 3) + gaze.x;
        eye.forEach((row, y) => [...row].forEach((dot, x) => { if (dot === "#") lit.push([left + x, 2 + y + gaze.y]); }));
        if (name === "bad") lit.push([left + 2 + Math.sign(gaze.x), 4 + gaze.y]);
      });
      face.innerHTML = lit.map(([x, y]) => `<rect x="${x * 6}" y="${y * 6}" width="4.8" height="4.8"/>`).join("");
    }
    function step() {
      frame = 0;
      const box = button.getBoundingClientRect();
      const seen = target?.getBoundingClientRect();
      const point = seen ? { x: seen.left + seen.width / 2, y: seen.top + seen.height / 2 } : pointer;
      const reach = (distance, range) => Math.max(-1, Math.min(1, distance / range));
      const goal = point ? { x: reach(point.x - box.left - box.width / 2, 240), y: reach(point.y - box.top - box.height * .42, 200) } : { x: 0, y: 0 };
      const ease = still.matches ? 1 : .16;
      now.x += (goal.x - now.x) * ease;
      now.y += (goal.y - now.y) * ease;
      button.style.setProperty("--look-x", now.x.toFixed(3));
      button.style.setProperty("--look-y", now.y.toFixed(3));
      gaze.x = Math.round(now.x * 2);
      gaze.y = Math.round(now.y);
      draw();
      if (Math.abs(goal.x - now.x) > .004 || Math.abs(goal.y - now.y) > .004) frame = requestAnimationFrame(step);
    }
    const move = () => { if (!frame) frame = requestAnimationFrame(step); };
    function wake() {
      asleep = false;
      button.removeAttribute("data-asleep");
      clearTimeout(nap);
      nap = setTimeout(() => { asleep = true; button.toggleAttribute("data-asleep", mood === "idle"); draw(); }, 25000);
      draw();
    }
    const follow = event => { pointer = { x: event.clientX, y: event.clientY }; wake(); move(); };
    addEventListener("pointermove", follow, { passive: true });
    addEventListener("pointerdown", follow, { passive: true });
    addEventListener("scroll", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { pointer = null; move(); });
    function blink() {
      setTimeout(() => {
        if (!still.matches && !document.hidden && !short) {
          short = "blink";
          draw();
          setTimeout(() => { if (short === "blink") short = null; draw(); }, 130);
        }
        blink();
      }, 2300 + Math.random() * 3200);
    }
    blink();
    button.addEventListener("click", () => {
      short = "wink";
      draw();
      clearTimeout(wink);
      wink = setTimeout(() => { short = null; draw(); }, 750);
      body.removeAttribute("data-poked");
      void body.offsetWidth;
      body.setAttribute("data-poked", "");
    });
    wake();
    return {
      mood(next) { mood = next; button.dataset.mood = next; wake(); },
      look(element) { target = element; wake(); move(); },
      lights(tones) { lights.forEach((light, index) => { if (tones[index]) light.dataset.tone = tones[index]; else delete light.dataset.tone; }); },
    };
  };
})();
