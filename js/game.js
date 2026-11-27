// =============================================================================
// game.js — Controlador de la interfaz: entrada del usuario, animaciones, sonido y HUD.
// Toda la REGLA del juego vive en board.js. Aquí solo se orquesta y se muestra.
//
// Animación: cada pieza se desplaza con `transform: translate(x, y)`. El navegador
// anima ese cambio con `transition` en la GPU, así que es fluido y no reflota el layout.
// =============================================================================

import {
  createRng, createBoard, isValidSwap, swapCells, resolveBoard, hasPossibleMove,
  reshuffle, fallSources, activationCells, isStriped, baseType, EMPTY,
} from './board.js';
import {
  ROWS, COLS, POINTS_PER_CANDY, ANIM, DRAG_START_PX, STORAGE_KEYS,
  PALETTE, COMBO_WORDS, getLevel,
} from './config.js';
import { initAudio, setSoundEnabled, sfx } from './audio.js';

// ---------- Utilidades ----------

/** Espera ms milisegundos: permite escribir animaciones en secuencia con await. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** localStorage con respaldo: si está bloqueado, el juego sigue sin guardar. */
const storage = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* sin almacenamiento: no se guarda progreso */
    }
  },
};

const inBounds = ({ r, c }) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

// ---------- Estado ----------

const state = {
  levelIndex: 0,
  config: null,   // configuración del nivel actual
  board: null,    // matriz de valores (ver board.js)
  score: 0,
  movesLeft: 0,
  selected: null, // celda seleccionada con un toque
  busy: false,    // true durante animaciones: bloquea la entrada
};

const rng = createRng(Date.now());

// ---------- DOM ----------

const $ = (selector) => document.querySelector(selector);
const boardEl = $('#board');
const fxEl = $('#fx');
const bannerEl = $('#banner');
const toastEl = $('#toast');
const overlayEl = $('#overlay');
const overlayTitle = $('#overlay-title');
const overlayText = $('#overlay-text');
const overlayBtn = $('#overlay-btn');
const progressFill = $('#progress-fill');
const soundBtn = $('#sound');

/** Matrices de elementos: acceso O(1) a cada celda y a su <use> (el dibujo del dulce). */
const cellEls = [];
const useEls = [];

/** Crea las 64 celdas una sola vez. Después solo cambiamos clases y atributos. */
function buildGrid() {
  boardEl.style.setProperty('--cols', COLS);
  for (let r = 0; r < ROWS; r++) {
    cellEls.push([]);
    useEls.push([]);
    for (let c = 0; c < COLS; c++) {
      const el = document.createElement('div');
      el.className = 'cell';
      el.dataset.r = r;
      el.dataset.c = c;
      el.dataset.t = '';
      el.setAttribute('role', 'gridcell');
      el.setAttribute('aria-label', `fila ${r + 1}, columna ${c + 1}`);
      el.innerHTML = '<svg class="gem" viewBox="0 0 100 100" aria-hidden="true"><use href="#c0"></use></svg>';
      boardEl.insertBefore(el, fxEl);
      cellEls[r].push(el);
      useEls[r].push(el.querySelector('use'));
    }
  }
}

/**
 * Pinta el tablero. Cambia la CLASE (dulce normal o rayado) y el dibujo (<use>).
 * No toca el estilo inline (transform), así que las animaciones en curso no se rompen.
 */
function paint(board) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = board[r][c];
      const el = cellEls[r][c];
      if (v === EMPTY) {
        el.className = 'cell';
        continue;
      }
      const t = baseType(v);
      const dir = isStriped(v) ? (v >= 200 ? 'v' : 'h') : null;
      el.className = 'cell candy' + (dir ? ` striped-${dir}` : '');
      if (el.dataset.t !== String(t)) {
        el.dataset.t = String(t);
        useEls[r][c].setAttribute('href', `#c${t}`);
      }
    }
  }
  paintSelection();
}

function paintSelection() {
  document.querySelectorAll('.cell.selected').forEach((el) => el.classList.remove('selected'));
  if (state.selected) cellEls[state.selected.r][state.selected.c].classList.add('selected');
}

/** Añade una clase de animación (ej. 'pop') y espera a que termine. */
function flash(cells, className, ms) {
  cells.forEach(({ r, c }) => cellEls[r][c].classList.add(className));
  return wait(ms);
}

// ---------- Efectos visuales (partículas, puntajes, mensajes) ----------

/** Centro de una celda dentro del tablero (coordenadas del elemento .board). */
function cellCenter({ r, c }) {
  const el = cellEls[r][c];
  return { x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2 };
}

/** Chispas de color que salen en todas direcciones desde (x, y). */
function burst(x, y, color) {
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
    const distance = 30 + Math.random() * 26;
    const s = document.createElement('span');
    s.className = 'spark';
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.background = color;
    s.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
    s.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
    fxEl.append(s);
    setTimeout(() => s.remove(), 600);
  }
}

/** Número flotante (puntaje ganado) que sube y se desvanece. */
function popup(x, y, text) {
  const s = document.createElement('div');
  s.className = 'pop-score';
  s.textContent = text;
  s.style.left = `${x}px`;
  s.style.top = `${y}px`;
  fxEl.append(s);
  setTimeout(() => s.remove(), 800);
}

/** Mensaje grande en el centro del tablero (reinicia la animación si ya estaba visible). */
let bannerTimer = null;
function banner(text) {
  bannerEl.textContent = text;
  bannerEl.classList.remove('show');
  void bannerEl.offsetWidth; // reflow para reiniciar la animación CSS
  bannerEl.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => bannerEl.classList.remove('show'), 950);
}

// ---------- Movimiento (transform) ----------

/** Distancia en px entre columnas y entre filas, medida del DOM (incluye el gap). */
const stepX = () => cellEls[0][1].offsetLeft - cellEls[0][0].offsetLeft;
const stepY = () => cellEls[1][0].offsetTop - cellEls[0][0].offsetTop;

/**
 * Desplaza una celda (dx, dy) px.
 * animate=false -> sigue al puntero al instante. animate=true -> transición corta.
 */
function setShift(el, dx, dy, animate, ms = ANIM.swap) {
  el.style.transition = animate ? `transform ${ms}ms ease-out` : 'none';
  el.style.zIndex = '2';
  el.style.transform = `translate(${dx}px, ${dy}px)`;
}

/**
 * Quita el desplazamiento SIN que el navegador anime el regreso.
 * Desactiva la transición antes de limpiar el transform, y fuerza un reflow.
 */
function resetEl(el) {
  el.style.transition = 'none';
  el.style.transform = '';
  el.style.zIndex = '';
  void el.offsetWidth;
  el.style.transition = '';
}

/** Mueve dos vecinos hacia la posición del otro (el intercambio visual). */
function shiftPair(a, b, animate) {
  const dx = (b.c - a.c) * stepX();
  const dy = (b.r - a.r) * stepY();
  setShift(cellEls[a.r][a.c], dx, dy, animate);
  setShift(cellEls[b.r][b.c], -dx, -dy, animate);
}

function resetPair(a, b) {
  resetEl(cellEls[a.r][a.c]);
  resetEl(cellEls[b.r][b.c]);
}

/** Convierte un desplazamiento a lo largo de un eje en (dx, dy). */
const shiftOf = (axis, px) => (axis === 'x' ? { dx: px, dy: 0 } : { dx: 0, dy: px });

/**
 * Caída: cada dulce empieza en su fila de origen (sin transición) y luego
 * transiciona a su posición real con un pequeño rebote al aterrizar.
 */
function applyFall(moves) {
  const dy = stepY();
  for (const m of moves) {
    setShift(cellEls[m.r][m.c], 0, (m.from - m.r) * dy, false);
  }
  void boardEl.offsetWidth; // reflow: fija la posición inicial antes de animar
  for (const m of moves) {
    const el = cellEls[m.r][m.c];
    el.style.transition = `transform ${ANIM.fall}ms cubic-bezier(.3, 1.25, .5, 1)`;
    el.style.transform = '';
  }
  return wait(ANIM.fall).then(() => moves.forEach(({ r, c }) => resetEl(cellEls[r][c])));
}

// ---------- HUD, mensajes y sonido ----------

function updateHud() {
  $('#level').textContent = state.config.number;
  $('#score').textContent = state.score;
  $('#moves').textContent = state.movesLeft;
  $('#target').textContent = state.config.target;
  $('#best').textContent = storage.get(STORAGE_KEYS.best, 0);
  progressFill.style.width = `${Math.min(100, (state.score / state.config.target) * 100)}%`;
}

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), ANIM.toast);
}

function showOverlay(title, text, buttonLabel, onClick) {
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  overlayBtn.textContent = buttonLabel;
  overlayBtn.onclick = onClick;
  overlayEl.hidden = false;
}

let soundOn = storage.get(STORAGE_KEYS.sound, true);
function applySound() {
  setSoundEnabled(soundOn);
  soundBtn.textContent = soundOn ? '🔊' : '🔇';
  soundBtn.setAttribute('aria-pressed', String(soundOn));
}
soundBtn.addEventListener('click', () => {
  soundOn = !soundOn;
  storage.set(STORAGE_KEYS.sound, soundOn);
  applySound();
});

// ---------- Niveles ----------

function startLevel(index) {
  state.levelIndex = index;
  state.config = getLevel(index);
  state.score = 0;
  state.movesLeft = state.config.moves;
  state.selected = null;
  state.busy = false;

  let board = createBoard({ rows: ROWS, cols: COLS, types: state.config.types, rng });
  if (!hasPossibleMove(board)) board = reshuffle(board, rng, state.config.types);
  state.board = board;

  overlayEl.hidden = true;
  paint(state.board);
  updateHud();
}

function checkEndOfLevel() {
  if (state.score >= state.config.target) {
    const nextIndex = state.levelIndex + 1;
    storage.set(STORAGE_KEYS.maxLevel, Math.max(storage.get(STORAGE_KEYS.maxLevel, 0), nextIndex));
    sfx.win();
    showOverlay(
      '¡Nivel completado! 🎉',
      `Puntaje: ${state.score}. Siguiente: nivel ${nextIndex + 1}.`,
      'Siguiente nivel',
      () => startLevel(nextIndex),
    );
  } else if (state.movesLeft <= 0) {
    sfx.lose();
    showOverlay(
      'Sin movimientos',
      `Llegaste a ${state.score} de ${state.config.target} puntos.`,
      'Reintentar',
      () => startLevel(state.levelIndex),
    );
  }
}

function saveBestScore() {
  if (state.score > storage.get(STORAGE_KEYS.best, 0)) {
    storage.set(STORAGE_KEYS.best, state.score);
  }
}

// ---------- Jugada ----------

/**
 * Intercambia dos celdas vecinas con animación completa.
 * @param {boolean} alreadySlid - true si el arrastre ya movió las piezas (no animar otra vez).
 */
async function attemptSwap(a, b, alreadySlid = false) {
  state.busy = true;
  state.selected = null;
  paintSelection();

  const valid = isValidSwap(state.board, a, b);
  if (valid) sfx.swap();

  if (!alreadySlid) {
    shiftPair(a, b, true);
    await wait(ANIM.swap);
  }

  // Movimiento inválido: rebote de regreso, sin gastar turno.
  if (!valid) {
    sfx.invalid();
    setShift(cellEls[a.r][a.c], 0, 0, true);
    setShift(cellEls[b.r][b.c], 0, 0, true);
    await wait(ANIM.swap);
    resetPair(a, b);
    state.busy = false;
    return;
  }

  state.movesLeft -= 1;

  // Si uno de los dos es rayado, se activa: limpia su fila/columna.
  const va = state.board[a.r][a.c];
  const vb = state.board[b.r][b.c];
  let forced = null;
  let spawn = b; // celda donde nacería un rayado nuevo (4 en línea)
  if (isStriped(va) || isStriped(vb)) {
    const sPos = isStriped(va) ? a : b;
    const oPos = sPos === a ? b : a;
    forced = activationCells(state.board, sPos, oPos);
    spawn = null;
    sfx.striped();
    banner('¡Rayado!');
  }

  const swapped = swapCells(state.board, a, b);
  resetPair(a, b);
  paint(swapped);

  const { board: finalBoard, steps } = resolveBoard(swapped, {
    rng,
    types: state.config.types,
    spawn,
    forced,
  });

  // Cada paso = una cascada: eliminar -> caer -> rellenar. Se muestra en orden.
  let previous = swapped;
  for (let i = 0; i < steps.length; i++) {
    const { cleared, board } = steps[i];
    const points = cleared.length * POINTS_PER_CANDY * (i + 1);
    state.score += points;
    updateHud();

    sfx.match(i);
    if (i >= 1) banner(COMBO_WORDS[Math.min(i - 1, COMBO_WORDS.length - 1)]);

    let sx = 0;
    let sy = 0;
    for (const p of cleared) {
      const { x, y } = cellCenter(p);
      sx += x;
      sy += y;
      burst(x, y, PALETTE[baseType(previous[p.r][p.c])]);
    }
    if (cleared.length) popup(sx / cleared.length, sy / cleared.length, `+${points}`);

    await flash(cleared, 'pop', ANIM.pop);
    const moves = fallSources(previous, cleared);
    paint(board);
    await applyFall(moves);
    previous = board;
  }
  state.board = finalBoard;

  if (!hasPossibleMove(state.board)) {
    showToast('Sin jugadas: reorganizando el tablero');
    state.board = reshuffle(state.board, rng, state.config.types);
    paint(state.board);
  }

  saveBestScore();
  updateHud();
  checkEndOfLevel();
  state.busy = false;
}

/** Toque: el primero selecciona, el segundo (si es vecino) intercambia. */
function handleTap(cell) {
  if (!state.selected) {
    state.selected = cell;
  } else if (state.selected.r === cell.r && state.selected.c === cell.c) {
    state.selected = null;
  } else if (Math.abs(state.selected.r - cell.r) + Math.abs(state.selected.c - cell.c) === 1) {
    attemptSwap(state.selected, cell);
    return;
  } else {
    state.selected = cell;
  }
  paintSelection();
}

// ---------- Arrastre: la pieza sigue al puntero ----------
// Al arrastrar, la pieza se mueve con el ratón y el vecino en sentido contrario.
// Al soltar: si pasó la mitad y el movimiento es válido, se completa; si no, vuelve.

let drag = null; // { r, c, x, y, axis, offset, target, shown }

boardEl.addEventListener('pointerdown', (event) => {
  initAudio(); // primer gesto del usuario: habilita el audio
  const el = event.target.closest('.cell');
  if (!el || state.busy) return;
  drag = {
    r: Number(el.dataset.r), c: Number(el.dataset.c),
    x: event.clientX, y: event.clientY,
    axis: null, offset: 0, target: null, shown: null,
  };
});

window.addEventListener('pointermove', (event) => {
  if (!drag || state.busy) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;

  if (!drag.axis) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_START_PX) return;
    drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  }

  const raw = drag.axis === 'x' ? dx : dy;
  const dir = Math.sign(raw);
  const to = drag.axis === 'x' ? { r: drag.r, c: drag.c + dir } : { r: drag.r + dir, c: drag.c };
  const target = dir !== 0 && inBounds(to) ? to : null;

  // Si el vecino cambió, se devuelve el anterior a su sitio.
  if (drag.shown && (!target || drag.shown.r !== target.r || drag.shown.c !== target.c)) {
    resetEl(cellEls[drag.shown.r][drag.shown.c]);
    drag.shown = null;
  }

  const limit = target ? (drag.axis === 'x' ? stepX() : stepY()) : 0;
  drag.target = target;
  drag.offset = Math.max(-limit, Math.min(limit, raw));

  const mine = shiftOf(drag.axis, drag.offset);
  setShift(cellEls[drag.r][drag.c], mine.dx, mine.dy, false);
  if (target) {
    const theirs = shiftOf(drag.axis, -drag.offset);
    setShift(cellEls[target.r][target.c], theirs.dx, theirs.dy, false);
    drag.shown = target;
  }
});

window.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (state.busy) return;

  if (!d.axis) {
    handleTap({ r: d.r, c: d.c });
    return;
  }

  const from = { r: d.r, c: d.c };
  const step = d.axis === 'x' ? stepX() : stepY();
  const passedHalf = d.target && Math.abs(d.offset) >= step / 2;

  if (passedHalf && isValidSwap(state.board, from, d.target)) {
    state.busy = true;
    shiftPair(from, d.target, true);                     // completa el deslizamiento
    wait(ANIM.swap).then(() => attemptSwap(from, d.target, true));
  } else {
    snapBack(d);
  }
});

window.addEventListener('pointercancel', () => {
  if (drag && drag.axis) snapBack(drag);
  drag = null;
});

/** Devuelve las piezas arrastradas a su sitio con transición. */
async function snapBack(d) {
  state.busy = true;
  const a = cellEls[d.r][d.c];
  setShift(a, 0, 0, true);
  if (d.shown) setShift(cellEls[d.shown.r][d.shown.c], 0, 0, true);
  await wait(ANIM.swap);
  resetEl(a);
  if (d.shown) resetEl(cellEls[d.shown.r][d.shown.c]);
  state.busy = false;
}

// ---------- Arranque ----------

buildGrid();
applySound();

$('#restart').addEventListener('click', () => {
  if (!state.busy) startLevel(state.levelIndex);
});

startLevel(storage.get(STORAGE_KEYS.maxLevel, 0));
