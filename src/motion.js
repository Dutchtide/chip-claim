// Small pixel animations. Nothing here affects what the page does.
//
//   1. A flower that blooms out of a grid of dots: a large one in the top tile,
//      and a small one on the step that is yours to do next.
//      While a chip is being read, a band of light sweeps through the flowers;
//      when it has been read they flash. While the page waits for the wallet,
//      rings travel through them.
//      With a mouse, each flower leans toward the cursor and the dots under
//      it swell. A click sends a ring of dots outward, through tiles and flowers.
//   4. The flower's tiny edge dots also appear around the cursor in every tile.
//   6. In dark mode, a few pixel stars sit in the sky behind everything.
//   2. The three header lines are typed out, letter by letter.
//   3. A step's number flickers through digits when the step becomes yours.
//
// People who have asked their device for less motion get still flowers and
// plain text.

import { MARK } from "./mark.js";

const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/* ---------- 1. the dot flowers ---------- */

const PETALS = 8;
const BURST_SECONDS = 1.1;
const MAIN_GRID = 29; // dots per side of the main flower
const TOUCH_REACH = 0.42; // how far from the cursor dots swell, in flower half-widths
const EDGE_DOT = 0.4; // size of the tiny dots outside the petals, at the cursor
const DOT_FILL = 0.82; // how much of its grid cell a full-size dot fills
const LEAN = 0.16; // how far a flower leans toward the cursor, in half-widths

// The mouse, for flowers to turn toward. Phones have none, and people who asked
// for less motion are left alone.
const pointer = { x: 0, y: 0, active: false };
if (!calm && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) {
  window.addEventListener(
    "pointermove",
    (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.active = true;
    },
    { passive: true }
  );
  document.documentElement.addEventListener("pointerleave", () => (pointer.active = false));
}

// The maker's mark, as dots: how full each cell of the main flower's grid is.
// Filled in the first time it is asked for; shown while `markShow.from` is recent.
const markShow = { cells: null, from: -Infinity };
const MARK_IN_MS = 700;
const MARK_HOLD_MS = 4600;

function markCells(grid) {
  // Draw the mark small, on a hidden canvas, then read how much ink lands in each cell.
  const scale = 8;
  const side = grid * scale;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext("2d");
  const fit = (side * 0.94) / MARK.width;
  ctx.translate((side - MARK.width * fit) / 2, (side - MARK.height * fit) / 2);
  ctx.scale(fit, fit);
  ctx.lineWidth = MARK.stroke * 1.25; // a touch heavier, so thin strokes survive the coarse grid
  for (const path of MARK.paths) {
    ctx.lineJoin = path.join;
    ctx.stroke(new Path2D(path.d));
  }
  const pixels = ctx.getImageData(0, 0, side, side).data;
  const cells = new Float32Array(grid * grid);
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      let ink = 0;
      for (let py = 0; py < scale; py++) {
        for (let px = 0; px < scale; px++) ink += pixels[((y * scale + py) * side + x * scale + px) * 4 + 3];
      }
      cells[y * grid + x] = Math.min(1, (ink / (scale * scale * 255)) * 1.6);
    }
  }
  return cells;
}

// How much of the mark shows right now: 0 (flower) to 1 (mark).
function markAmount(now) {
  const age = now - markShow.from;
  if (age < 0 || age > MARK_IN_MS * 2 + MARK_HOLD_MS) return 0;
  if (age < MARK_IN_MS) return age / MARK_IN_MS;
  if (age < MARK_IN_MS + MARK_HOLD_MS) return 1;
  return 1 - (age - MARK_IN_MS - MARK_HOLD_MS) / MARK_IN_MS;
}

// A click or tap is a drop in a pond: two slow rings spread from where it
// landed, the second fainter, slowing and fading as they widen. Each box is its
// own pond: the rings stay inside the box they started in, and when one reaches
// a wall a fainter echo comes back off it. The box's flower shows the rings and
// bobs as they pass under it.
const pulses = []; // { tile, x, y (inside the tile, in pixels), born }
const RINGS_PER_DROP = 2;
const RING_GAP_MS = 620; // time between one ring and the next
const RING_MS = 2900; // how long one ring lives
const PULSE_MS = RING_MS + RING_GAP_MS * (RINGS_PER_DROP - 1);
const PULSE_REACH = 5.2; // how far a ring travels, as a multiple of the cursor's reach
const ECHO = 0.42; // how strong a ring is after bouncing off a wall
const DROP_REST_MS = 450; // quick repeat clicks do not pile drop on drop
const MAX_DROPS = 3;

// How far from the cursor dots appear, in CSS pixels: taken from the main flower.
function reachInPixels() {
  const box = document.getElementById("flower")?.getBoundingClientRect();
  return box?.width ? TOUCH_REACH * (box.width / 2) : 40;
}

function dropAt(x, y) {
  const tile = document.elementFromPoint(x, y)?.closest?.(".tile");
  if (!tile) return false; // between the boxes there is no water
  const now = performance.now();
  if (pulses.length && now - pulses[pulses.length - 1].born < DROP_REST_MS) return false;
  const box = tile.getBoundingClientRect();
  pulses.push({ tile, x: x - box.left, y: y - box.top, born: now });
  if (pulses.length > MAX_DROPS) pulses.shift();
  return true;
}

// The rings travelling through `tile` right now, in page pixels: each drop's
// own rings, plus their echoes off the four walls. An echo is the same ring
// seen in a mirror: it seems to come from a point as far behind the wall as
// the drop is in front of it.
function liveRings(now, tile, box) {
  while (pulses.length && now - pulses[0].born > PULSE_MS) pulses.shift();
  if (!pulses.length || !tile || !box?.width) return [];
  const reach = reachInPixels();
  const rings = [];
  for (const pulse of pulses) {
    if (pulse.tile !== tile) continue;
    const origins = [
      { x: pulse.x, y: pulse.y, strength: 1 },
      { x: -pulse.x, y: pulse.y, strength: ECHO }, // left wall
      { x: 2 * box.width - pulse.x, y: pulse.y, strength: ECHO }, // right wall
      { x: pulse.x, y: -pulse.y, strength: ECHO }, // top wall
      { x: pulse.x, y: 2 * box.height - pulse.y, strength: ECHO }, // bottom wall
    ];
    for (let k = 0; k < RINGS_PER_DROP; k++) {
      const age = (now - pulse.born - k * RING_GAP_MS) / RING_MS; // 0 → 1
      if (age <= 0 || age >= 1) continue;
      const eased = 1 - Math.pow(1 - age, 2.2); // quicker at first, then slowing, like water
      for (const origin of origins) {
        rings.push({
          x: box.left + origin.x,
          y: box.top + origin.y,
          extent: reach * PULSE_REACH,
          ring: eased * reach * PULSE_REACH,
          band: reach * (0.22 + 0.2 * age), // the ring broadens as it travels
          fade: Math.pow(1 - age, 1.4) * Math.pow(0.55, k) * origin.strength,
        });
      }
    }
  }
  return rings;
}

// How strongly the rings light a point `distance(ring)` away; shared by tiles and flowers.
const RING_DOT = 0.6;
const BOB = 0.22; // how far a flower is pushed by a passing ring, in half-widths
const ringGlow = (distance, ring) => Math.max(0, 1 - Math.abs(distance - ring.ring) / ring.band) * RING_DOT * ring.fade;

/**
 * Draw a flower on `canvas` with `grid` dots per side.
 * If `tile` is given, the flower is that step's "your turn" mark: it only
 * shows while the tile has the class "live", and it blooms afresh each time.
 */
function startFlower(canvas, grid, tile = null) {
  const ctx = canvas.getContext("2d");
  const middle = (grid - 1) / 2;
  let size = 0;
  let ink = "#000";
  let onScreen = true;
  let last = 0;
  let born = performance.now();
  let wasLive = false;
  let wasScanning = false;
  let burstUntil = 0;

  const isLive = () => !tile || (tile.classList.contains("live") && !tile.hidden);
  const pond = canvas.closest(".tile"); // the box whose rings this flower feels

  function measure() {
    const box = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    // Use the laid-out size, not the on-screen one, so a scale transition does not blur it.
    size = Math.round((canvas.offsetWidth || box.width) * ratio);
    canvas.width = size;
    canvas.height = size;
    ink = getComputedStyle(canvas).color;
  }

  // Where the cursor is, measured from this flower's middle in half-widths, and
  // how far the flower currently leans toward it (eased, so it follows softly).
  const cursor = { x: 0, y: 0, near: false };
  const lean = { x: 0, y: 0 };
  let rings = []; // rings passing by, measured from this flower's middle in half-widths

  function feelCursor() {
    let targetX = 0;
    let targetY = 0;
    cursor.near = false;
    if (pointer.active) {
      const box = canvas.getBoundingClientRect();
      if (box.width) {
        cursor.x = (pointer.x - (box.left + box.width / 2)) / (box.width / 2);
        cursor.y = (pointer.y - (box.top + box.height / 2)) / (box.height / 2);
        const far = Math.hypot(cursor.x, cursor.y);
        cursor.near = far < 1.6;
        // Close by, the lean grows with the distance; far away it fades slowly, like a flower turning to the light.
        const pull = far < 1 ? far : 1 / (1 + (far - 1) * 0.12);
        targetX = (cursor.x / (far || 1)) * LEAN * pull;
        targetY = (cursor.y / (far || 1)) * LEAN * pull;
      }
    }
    rings = [];
    if (pulses.length) {
      const box = canvas.getBoundingClientRect();
      const half = box.width / 2;
      if (half) {
        rings = liveRings(performance.now(), pond, pond?.getBoundingClientRect()).map((ring) => ({
          x: (ring.x - (box.left + half)) / half,
          y: (ring.y - (box.top + box.height / 2)) / half,
          ring: ring.ring / half,
          band: ring.band / half,
          fade: ring.fade,
        }));
        // Like a lily pad: pushed outward for a moment as each ring passes under the middle.
        for (const ring of rings) {
          const away = Math.hypot(ring.x, ring.y) || 1;
          const lift = ringGlow(away, ring) * BOB;
          targetX -= (ring.x / away) * lift;
          targetY -= (ring.y / away) * lift;
        }
      }
    }
    lean.x += (targetX - lean.x) * 0.14;
    lean.y += (targetY - lean.y) * 0.14;
  }

  // The dot at (x, y): the flower's, or for a few seconds the maker's mark.
  function dot(x, y, seconds, state) {
    const flower = flowerDot(x, y, seconds, state);
    if (!(state.mark > 0) || !markShow.cells) return flower;
    const ink = markShow.cells[y * grid + x];
    return flower * (1 - state.mark) + (ink > 0.08 ? 0.25 + 0.75 * ink : 0) * state.mark;
  }

  // How big the flower's dot at grid position (x, y) is, from 0 to 1.
  function flowerDot(x, y, seconds, state) {
    const rawX = (x - middle) / middle;
    const rawY = (y - middle) / middle;
    // Dots right under the cursor swell, inside the flower and just around it.
    const touch = cursor.near ? Math.max(0, 1 - Math.hypot(rawX - cursor.x, rawY - cursor.y) / TOUCH_REACH) : 0;
    // A ring from a click passes through: the dots on it swell as it goes by.
    let ripple = 0;
    for (const ring of rings) ripple = Math.max(ripple, ringGlow(Math.hypot(rawX - ring.x, rawY - ring.y), ring));
    const dx = rawX - lean.x;
    const dy = rawY - lean.y;
    const distance = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    // The flower opens over the first seconds, then breathes.
    const open = calm ? 1 : Math.min(1, seconds / (tile ? 1.2 : 2.6));
    const eased = 1 - Math.pow(1 - open, 3);
    const breathe = calm ? 0 : Math.sin(seconds * 0.9) * 0.03;
    const turn = calm ? 0 : seconds * 0.05;

    // Outline: a round bud that grows petals.
    const petal = 0.5 + 0.5 * Math.cos(PETALS * (angle + turn));
    const inner = 0.5 + 0.5 * Math.cos(PETALS * (angle - turn * 2) + Math.PI);
    const edge = eased * (0.5 + 0.42 * Math.pow(petal, 0.7)) + breathe;
    // Outside the petals: the same tiny dots the tiles draw, for the cursor and for rings.
    if (distance > edge && !(state.burst > 0)) return Math.max(touch * EDGE_DOT * eased, ripple);

    // Inside: brighter toward petal tips and the heart, with a second ring of petals.
    const depth = distance / Math.max(edge, 0.001);
    let value = distance > edge ? 0 : 0.16 + 0.84 * Math.pow(depth, 1.6) * (0.4 + 0.6 * petal);
    if (distance < 0.42 * eased) value = Math.max(value, 0.45 + 0.5 * inner * (1 - distance / 0.42));
    if (distance < 0.1 * eased) value = 0.25;

    // Rings travel outward while the page is waiting for you.
    if (state.working) value *= 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(distance * 14 - seconds * 7));

    // Scanning: a bright band sweeps down and up through the flower, like a scanner's light.
    if (state.scanning && distance <= edge) {
      const band = Math.sin(seconds * 2.4) * 1.1;
      const near = Math.max(0, 1 - Math.abs(dy - band) / 0.28);
      value = value * (0.35 + 0.25 * Math.sin(distance * 16 - seconds * 9)) + near * 0.9;
    }

    // Just read: a wave runs outward and the flower flashes full, then settles.
    if (state.burst > 0 && distance <= 1) {
      const wave = Math.max(0, 1 - Math.abs(distance - (1 - state.burst) * 1.1) / 0.3);
      value = Math.max(value, wave) + (distance <= edge ? state.burst * 0.25 : 0);
    }
    value = Math.max(0, Math.min(1, value + touch * 0.55 + ripple));
    if (distance > edge) return value;
    return tile ? 0.42 + 0.58 * value : value; // the small flowers need heavier dots to read at their size
  }

  function draw(now) {
    if (!size) return;
    feelCursor();
    const seconds = (now - born) / 1000;
    const body = document.body.classList;
    const scanning = !calm && body.contains("scanning");
    if (wasScanning && !scanning && body.contains("scanned")) burstUntil = seconds + BURST_SECONDS;
    wasScanning = scanning;
    const state = {
      working: !calm && body.contains("working"),
      scanning,
      burst: burstUntil > seconds ? (burstUntil - seconds) / BURST_SECONDS : 0,
      mark: tile || grid !== MAIN_GRID ? 0 : markAmount(now), // only the main flower signs
    };

    const cell = size / grid;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = ink;
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const value = dot(x, y, seconds, state);
        if (value < 0.06) continue;
        // Square pixels, snapped to whole device pixels so they stay crisp.
        const side = Math.max(1, Math.round(cell * DOT_FILL * value));
        ctx.fillRect(Math.round(x * cell + (cell - side) / 2), Math.round(y * cell + (cell - side) / 2), side, side);
      }
    }
  }

  function redraw() {
    measure();
    draw(performance.now());
  }

  function loop(now) {
    const live = isLive();
    if (live && !wasLive) born = now; // a step that just became yours blooms from the bud
    wasLive = live;
    if (live && onScreen && now - last > 40) {
      last = now;
      draw(now);
    }
    requestAnimationFrame(loop);
  }

  redraw();
  new ResizeObserver(redraw).observe(canvas);
  // The theme button changes the ink colour.
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  if (calm) {
    // Still flowers: just make sure a step's flower is drawn when the step becomes yours.
    if (tile) new MutationObserver(redraw).observe(tile, { attributes: true, attributeFilter: ["class", "hidden"] });
    return;
  }
  new IntersectionObserver(([entry]) => (onScreen = entry.isIntersecting && !document.hidden)).observe(canvas);
  document.addEventListener("visibilitychange", () => (onScreen = !document.hidden));
  requestAnimationFrame(loop);
}

/* ---------- 2. typed header lines ---------- */

function typeLines(list) {
  if (calm) return;
  const items = [...list.children];
  const texts = items.map((item) => item.textContent);
  items.forEach((item) => (item.textContent = " ")); // keep the height
  const cursor = document.createElement("span");
  cursor.className = "cursor";
  cursor.setAttribute("aria-hidden", "true");
  list.setAttribute("aria-label", texts.join(". "));

  let line = 0;
  let letter = 0;
  function step() {
    if (line >= items.length) {
      setTimeout(() => cursor.remove(), 1800);
      return;
    }
    letter++;
    items[line].textContent = texts[line].slice(0, letter);
    items[line].append(cursor);
    if (letter >= texts[line].length) {
      line++;
      letter = 0;
      setTimeout(step, 260);
    } else {
      setTimeout(step, 22);
    }
  }
  setTimeout(step, 700);
}

/* ---------- 3. flickering step numbers ---------- */

function flicker(number) {
  if (calm || number.dataset.busy) return;
  const real = number.textContent;
  number.dataset.busy = "1";
  let ticks = 0;
  const timer = setInterval(() => {
    ticks++;
    number.textContent = ticks > 7 ? real : [...real].map(() => Math.floor(Math.random() * 10)).join("");
    if (ticks > 7) {
      clearInterval(timer);
      delete number.dataset.busy;
    }
  }, 45);
}

function watchSteps() {
  for (const tile of document.querySelectorAll("section.tile")) {
    const number = tile.querySelector(".num");
    if (!number || !tile.querySelector(".live-flower")) continue;
    let wasLive = tile.classList.contains("live");
    new MutationObserver(() => {
      const isLive = tile.classList.contains("live") && !tile.hidden;
      if (isLive && !wasLive) flicker(number);
      wasLive = isLive;
    }).observe(tile, { attributes: true, attributeFilter: ["class", "hidden"] });
  }
}

/* ---------- 4. the flower's tiny dots, around the cursor in every tile ---------- */

// Near the cursor the main flower grows small square dots just outside its
// petals. This draws the very same dots in every tile: same grid, same size,
// same fade. The grid is one continuous sheet across the page, lined up with
// the main flower's own grid, and the flowers' own squares are left to the
// flowers, so nothing is drawn twice.
function dotsAroundCursor() {
  if (calm) return;
  const main = document.getElementById("flower");
  const layers = new Map(); // tile -> its canvas
  let queued = false;

  function layerFor(tile) {
    let canvas = layers.get(tile);
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "cursor-dots";
      canvas.setAttribute("aria-hidden", "true");
      tile.prepend(canvas);
      layers.set(tile, canvas);
    }
    return canvas;
  }

  function place() {
    queued = false;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const flowerBox = main?.getBoundingClientRect();
    const hasFlower = !!flowerBox?.width;
    // The main flower's measures, so the dots match it exactly.
    const pitch = hasFlower ? flowerBox.width / MAIN_GRID : 6.5; // one grid cell, in CSS pixels
    const reach = hasFlower ? TOUCH_REACH * (flowerBox.width / 2) : 40; // how far from the cursor dots appear
    const originX = hasFlower ? flowerBox.left : 0;
    const originY = hasFlower ? flowerBox.top : 0;

    // Everything that lights dots this frame: the cursor, and any rings still travelling.
    const now = performance.now();

    for (const tile of document.querySelectorAll(".tile")) {
      const box = tile.getBoundingClientRect();
      const sources = liveRings(now, tile, box);
      if (pointer.active) sources.push({ x: pointer.x, y: pointer.y, extent: reach, ring: null, fade: 1 });
      const lit = sources.filter(
        (source) =>
          box.width > 0 &&
          source.x > box.left - source.extent &&
          source.x < box.right + source.extent &&
          source.y > box.top - source.extent &&
          source.y < box.bottom + source.extent
      );
      const near = lit.length > 0;
      if (!near) {
        const old = layers.get(tile);
        if (old?.dataset.drawn) {
          old.getContext("2d").clearRect(0, 0, old.width, old.height);
          delete old.dataset.drawn;
        }
        continue;
      }

      const canvas = layerFor(tile);
      const width = Math.round(box.width * ratio);
      const height = Math.round(box.height * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = getComputedStyle(canvas).color;
      canvas.dataset.drawn = "1";

      // Flowers in this tile draw their own dots; keep out of their squares.
      // Buttons and fields are partly see-through, so the dots stay out from under them too.
      const keepOut = [...tile.querySelectorAll("#flower, .live-flower, button, input, select")]
        .map((element) => element.getBoundingClientRect())
        .filter((rect) => rect.width > 0);
      const inside = (rect, x, y) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

      for (const source of lit) {
        // Grid cells within this source's reach, counted from the main flower's corner.
        const firstCol = Math.floor((source.x - source.extent - originX) / pitch);
        const lastCol = Math.ceil((source.x + source.extent - originX) / pitch);
        const firstRow = Math.floor((source.y - source.extent - originY) / pitch);
        const lastRow = Math.ceil((source.y + source.extent - originY) / pitch);
        for (let row = firstRow; row <= lastRow; row++) {
          for (let col = firstCol; col <= lastCol; col++) {
            const centreX = originX + (col + 0.5) * pitch;
            const centreY = originY + (row + 0.5) * pitch;
            if (centreX < box.left || centreX > box.right || centreY < box.top || centreY > box.bottom) continue;
            if (keepOut.some((rect) => inside(rect, centreX, centreY))) continue;
            const distance = Math.hypot(centreX - source.x, centreY - source.y);
            let value;
            if (source.ring === null) {
              // The cursor: the flower's own formula for dots outside its petals.
              value = Math.max(0, 1 - distance / reach) * EDGE_DOT;
            } else {
              // A ring: a band of dots at the ring's radius, a little bigger than the cursor's, fading as it goes.
              value = ringGlow(distance, source);
            }
            if (value < 0.06) continue;
            const cell = pitch * ratio;
            const side = Math.max(1, Math.round(cell * DOT_FILL * value));
            ctx.fillRect(Math.round((centreX - box.left) * ratio - side / 2), Math.round((centreY - box.top) * ratio - side / 2), side, side);
          }
        }
      }
    }
    if (pulses.length) ask(); // keep drawing until the last ring has faded
  }

  const ask = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(place);
    }
  };
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (dropAt(event.clientX, event.clientY)) ask();
    },
    { passive: true }
  );
  window.addEventListener("pointermove", ask, { passive: true });
  window.addEventListener("scroll", ask, { passive: true });
  window.addEventListener("resize", ask, { passive: true });
  document.documentElement.addEventListener("pointerleave", ask);
}

/* ---------- 5. a quiet credit ---------- */

// Click the big flower five times in a row and it signs: for a few seconds the
// flower turns into its maker's mark, and the name is typed under the header.
const MAKER = "Dutchtide";

function quietCredit() {
  const flower = document.getElementById("flower");
  const lines = document.querySelector(".lines");
  if (!flower || !lines) return;
  let clicks = [];
  let showing = false;

  window.addEventListener(
    "pointerdown",
    (event) => {
      const box = flower.getBoundingClientRect();
      const onFlower = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!onFlower || showing) return;
      const now = performance.now();
      clicks = clicks.filter((time) => now - time < 2500);
      clicks.push(now);
      if (clicks.length < 5) return;
      clicks = [];
      showing = true;
      markShow.cells ??= markCells(MAIN_GRID);
      markShow.from = performance.now() + 250; // just after the flash

      // The flowers flash, the way they do when a chip has been read.
      const body = document.body.classList;
      if (!calm && !body.contains("working")) {
        body.remove("scanned");
        body.add("scanning");
        setTimeout(() => {
          body.add("scanned");
          body.remove("scanning");
        }, 120);
      }

      const line = document.createElement("li");
      line.setAttribute("aria-label", `Made by ${MAKER}`);
      lines.append(line);
      const text = `Made by ${MAKER}`;
      let letter = 0;
      const type = () => {
        letter = calm ? text.length : letter + 1;
        line.textContent = text.slice(0, letter);
        if (letter < text.length) setTimeout(type, 45);
      };
      type();
      setTimeout(() => {
        line.remove();
        showing = false;
      }, 6000);
    },
    { passive: true }
  );
}

/* ---------- 6. a few pixel stars in the night sky ---------- */

// Dark mode only: a sparse scatter of tiny square stars behind everything,
// thinning out toward the glow at the bottom. A handful twinkle, slowly.
function nightSky() {
  const canvas = document.createElement("canvas");
  canvas.id = "stars";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  const ctx = canvas.getContext("2d");
  const STAR_COUNT = 46;

  // The same sky every visit: a small fixed-seed random number maker.
  let seed = 20261105;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const stars = Array.from({ length: STAR_COUNT }, () => ({
    x: random(),
    y: Math.pow(random(), 1.7) * 0.78, // more of them high up, none in the orange
    size: random() < 0.18 ? 3 : random() < 0.5 ? 2 : 1,
    glow: 0.35 + random() * 0.5,
    twinkles: random() < 0.3,
    pace: 0.25 + random() * 0.5,
    phase: random() * 6.28,
  }));

  function draw(seconds) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.clearRect(0, 0, width, height);
    if (document.documentElement.getAttribute("data-theme") !== "dark") return;
    ctx.fillStyle = "#f0ede4";
    for (const star of stars) {
      const twinkle = star.twinkles && !calm ? 0.55 + 0.45 * Math.sin(seconds * star.pace + star.phase) : 1;
      ctx.globalAlpha = star.glow * twinkle;
      const side = Math.round(star.size * ratio);
      ctx.fillRect(Math.round(star.x * width), Math.round(star.y * height), side, side);
    }
    ctx.globalAlpha = 1;
  }

  const redraw = () => draw(performance.now() / 1000);
  redraw();
  window.addEventListener("resize", redraw, { passive: true });
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (!calm) setInterval(() => !document.hidden && redraw(), 260); // a slow twinkle needs few frames
}

/* ---------- start ---------- */

nightSky();

quietCredit();
console.info(`Chip claim. Made by ${MAKER}.`);

dotsAroundCursor();

const big = document.getElementById("flower");
if (big) startFlower(big, MAIN_GRID);
for (const small of document.querySelectorAll(".live-flower")) {
  startFlower(small, 13, small.closest(".tile"));
}
const lines = document.querySelector(".lines");
if (lines) typeLines(lines);
watchSteps();
