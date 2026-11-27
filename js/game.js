// =============================================================================
// game.js — Controlador de la interfaz (DOM + eventos + animaciones).
// Toda la REGLA del juego vive en board.js. Aquí solo: entrada del usuario,
// pintar el tablero y animar el movimiento de las piezas.
//
// Técnica de animación: en vez de repintar piezas "de golpe", calculamos el
// desplazamiento de cada una (transform: translate) y dejamos que el navegador
// lo anime con transition. Esto corre en la GPU y es muy fluido.
// =============================================================================

import {
  createRng, createBoard, isValidSwap, swapCells, resolveBoard,
  hasPossibleMove, reshuffle, fallSources, EMPTY,
} from './board.js';
import {
  ROWS, COLS, POINTS_PER_CANDY, ANIM, DRAG_START_PX, STORAGE_KEYS, getLevel,
} from './config.js';

// ---------- Utilidades ----------

/** Espera ms milisegundos. Permite escribir animaciones en secuencia con await. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Acceso seguro a localStorage (modo privado o bloqueado no rompe el juego). */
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
      /* Sin almacenamiento: se juega igual, solo no se guarda el progreso. */
    }
  },
};

const inBounds = ({ r, c }) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

// ---------- Estado ----------
// Fuente única de verdad: la pantalla se pinta a partir de este objeto.

const state = {
  levelIndex: 0,
  config: null,   // configuración del nivel actual
  board: null,    // matriz de dulces (ver board.js)
  score: 0,
  movesLeft: 0,
  selected: null, // celda seleccionada con un toque: {r, c} o null
  busy: false,    // true mientras hay animaciones: bloquea la entrada
};

const rng = createRng(Date.now());

// ---------- Referencias al DOM ----------

const $ = (selector) => document.querySelector(selector);
const boardEl = $('#board');
const overlayEl = $('#overlay');
const overlayTitle = $('#overlay-title');
const overlayText = $('#overlay-text');
const overlayBtn = $('#overlay-btn');
const toastEl = $('#toast');

/** Matriz de elementos DOM: acceder a una celda es O(1), sin buscar en el árbol. */
const cellEls = [];

/** Crea las 64 celdas una sola vez. Después solo cambiamos sus clases y estilos. */
function buildGrid() {
  boardEl.style.setProperty('--cols', COLS);
  for (let r = 0; r < ROWS; r++) {
    cellEls.push([]);
    for (let c = 0; c < COLS; c++) {
      const el = document.createElement('div');
      el.className = 'cell';
      el.dataset.r = r;
      el.dataset.c = c;
      el.setAttribute('role', 'gridcell');
      el.setAttribute('aria-label', `fila ${r + 1}, columna ${c + 1}`);
      boardEl.append(el);
      cellEls[r].push(el);
    }
  }
}

/**
 * Pinta el tablero según la matriz. Solo cambia la CLASE (tipo de dulce).
 * No toca el estilo inline (transform), así que las animaciones en curso no se rompen.
 */
function paint(board) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = board[r][c];
      cellEls[r][c].className = v === EMPTY ? 'cell' : `cell candy candy-${v}`;
    }
  }
  paintSelection();
}

function paintSelection() {
  document.querySelectorAll('.cell.selected').forEach((el) => el.classList.remove('selected'));
  if (state.selected) cellEls[state.selected.r][state.selected.c].classList.add('selected');
}

/** Añade una clase de animación (ej. 'pop') a varias celdas durante ms milisegundos. */
function flash(cells, className, ms) {
  cells.forEach(({ r, c }) => cellEls[r][c].classList.add(className));
  return wait(ms);
}

// ---------- Motor de desplazamiento (transform) ----------

/** Distancia en px entre columnas y entre filas, medida del DOM (incluye el gap del CSS). */
const stepX = () => cellEls[0][1].offsetLeft - cellEls[0][0].offsetLeft;
const stepY = () => cellEls[1][0].offsetTop - cellEls[0][0].offsetTop;

/**
 * Desplaza una celda (dx, dy) en píxeles.
 * animate=false -> sigue al puntero al instante (sin transición).
 * animate=true  -> se desplaza con transición corta.
 */
function setShift(el, dx, dy, animate, ms = ANIM.swap) {
  el.style.transition = animate ? `transform ${ms}ms ease-out` : 'none';
  el.style.zIndex = '2'; // la pieza en movimiento se dibuja por encima de sus vecinas
  el.style.transform = `translate(${dx}px, ${dy}px)`;
}

/**
 * Quita el desplazamiento SIN que el navegador anime el regreso.
 * Si la transición siguiera activa, la celda volvería "deslizándose" a su sitio.
 * El offsetWidth fuerza un reflow para que el cambio sea instantáneo.
 */
function resetEl(el) {
  el.style.transition = 'none';
  el.style.transform = '';
  el.style.zIndex = '';
  void el.offsetWidth;
  el.style.transition = '';
}

/**
 * Mueve dos celdas vecinas una hacia la posición de la otra (o las deja en su sitio).
 * Ejemplo: a está a la izquierda de b -> a se desplaza +1 columna, b se desplaza -1.
 */
function shiftPair(a, b, animate, ms) {
  const dx = (b.c - a.c) * stepX();
  const dy = (b.r - a.r) * stepY();
  setShift(cellEls[a.r][a.c], dx, dy, animate, ms);
  setShift(cellEls[b.r][b.c], -dx, -dy, animate, ms);
}

function resetPair(a, b) {
  resetEl(cellEls[a.r][a.c]);
  resetEl(cellEls[b.r][b.c]);
}

/**
 * Hace que los dulces "caigan" desde su fila de origen a su posición real.
 * Paso 1: se colocan en la fila de origen SIN transición.
 * Paso 2: se activa la transición y se quita el desplazamiento -> caen.
 */
function applyFall(moves) {
  const dy = stepY();
  for (const m of moves) {
    setShift(cellEls[m.r][m.c], 0, (m.from - m.r) * dy, false);
  }
  void boardEl.offsetWidth; // reflow: fija la posición inicial antes de animar
  for (const m of moves) {
    const el = cellEls[m.r][m.c];
    // Curva con un pequeño rebote al final: se siente como gravedad + "aterrizaje".
    el.style.transition = `transform ${ANIM.fall}ms cubic-bezier(.3,1.25,.5,1)`;
    el.style.transform = '';
  }
  return wait(ANIM.fall).then(() => moves.forEach(({ r, c }) => resetEl(cellEls[r][c])));
}

// ---------- HUD y mensajes ----------

function updateHud() {
  $('#level').textContent = state.config.number;
  $('#score').textContent = state.score;
  $('#moves').textContent = state.movesLeft;
  $('#target').textContent = state.config.target;
  $('#best').textContent = storage.get(STORAGE_KEYS.best, 0);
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

// ---------- Ciclo de nivel ----------

function startLevel(index) {
  state.levelIndex = index;
  state.config = getLevel(index);
  state.score = 0;
  state.movesLeft = state.config.moves;
  state.selected = null;
  state.busy = false;

  // createBoard evita matches iniciales; reshuffle garantiza que haya jugadas.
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
    showOverlay(
      '¡Nivel completado! 🎉',
      `Puntaje: ${state.score}. Siguiente: nivel ${nextIndex + 1}.`,
      'Siguiente nivel',
      () => startLevel(nextIndex),
    );
  } else if (state.movesLeft <= 0) {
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

// ---------- Jugada (validar -> animar -> resolver cascadas) ----------

/**
 * Intercambia dos celdas vecinas.
 * @param {boolean} alreadySlid - true si el arrastre ya dejó las piezas en la posición
 *   final (así no se anima dos veces).
 */
async function attemptSwap(a, b, alreadySlid = false) {
  state.busy = true;
  state.selected = null;
  paintSelection();

  // 1) La pieza se desliza hasta el vecino: el usuario ve el movimiento.
  if (!alreadySlid) {
    shiftPair(a, b, true);
    await wait(ANIM.swap);
  }

  // 2) Movimiento inválido: las piezas regresan con un rebote (no se intercambian).
  if (!isValidSwap(state.board, a, b)) {
    // Ambas piezas vuelven a cero con transición (el rebote de regreso).
    setShift(cellEls[a.r][a.c], 0, 0, true);
    setShift(cellEls[b.r][b.c], 0, 0, true);
    await wait(ANIM.swap);
    resetPair(a, b);
    state.busy = false;
    return;
  }

  // 3) Movimiento válido: se gasta un turno. Las piezas ya están en su posición final
  //    visual, así que quitamos el desplazamiento y pintamos el tablero intercambiado.
  state.movesLeft -= 1;
  const swapped = swapCells(state.board, a, b);
  resetPair(a, b);
  paint(swapped);

  // 4) Cascadas: cada paso elimina, cae y rellena. Se anima paso a paso.
  const { board: finalBoard, steps } = resolveBoard(swapped, { rng, types: state.config.types });
  let previous = swapped;

  for (let i = 0; i < steps.length; i++) {
    const { cleared, board } = steps[i];
    state.score += cleared.length * POINTS_PER_CANDY * (i + 1); // cascada i: multiplicador i+1
    updateHud();

    await flash(cleared, 'pop', ANIM.pop);   // 1. desaparecen las eliminadas
    const moves = fallSources(previous, cleared);
    paint(board);                              // 2. aparecen las nuevas en su fila final
    await applyFall(moves);                    // 3. caen a su sitio
    previous = board;
  }
  state.board = finalBoard;

  // Sin jugadas posibles: se reordena para no bloquear al jugador.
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

/** Toque: el primero selecciona, el segundo (si es vecino) intenta el intercambio. */
function handleTap(cell) {
  if (!state.selected) {
    state.selected = cell;
  } else if (state.selected.r === cell.r && state.selected.c === cell.c) {
    state.selected = null; // doble toque: deseleccionar
  } else if (Math.abs(state.selected.r - cell.r) + Math.abs(state.selected.c - cell.c) === 1) {
    attemptSwap(state.selected, cell);
    return;
  } else {
    state.selected = cell;
  }
  paintSelection();
}

// ---------- Arrastre: la pieza sigue al puntero ----------
// Mientras arrastras: la pieza sigue el puntero y el vecino se mueve al lado contrario.
// Al soltar: si pasó la mitad y el intercambio es válido, se completa; si no, vuelve.

let drag = null; // { r, c, x, y, axis, offset, target, shown }

/** Convierte un desplazamiento a lo largo del eje en (dx, dy). */
const shiftOf = (axis, px) => (axis === 'x' ? { dx: px, dy: 0 } : { dx: 0, dy: px });

boardEl.addEventListener('pointerdown', (event) => {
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

  // Antes del umbral no hay arrastre: todavía es un toque.
  if (!drag.axis) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_START_PX) return;
    drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  }

  const raw = drag.axis === 'x' ? dx : dy;
  const dir = Math.sign(raw);
  const to = drag.axis === 'x'
    ? { r: drag.r, c: drag.c + dir }
    : { r: drag.r + dir, c: drag.c };
  const target = dir !== 0 && inBounds(to) ? to : null;

  // Si el vecino cambió, se devuelve el anterior a su sitio.
  if (drag.shown && (!target || drag.shown.r !== target.r || drag.shown.c !== target.c)) {
    resetEl(cellEls[drag.shown.r][drag.shown.c]);
    drag.shown = null;
  }

  // Nunca más de una celda, y solo hacia un vecino existente.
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

  // Sin movimiento: fue un toque.
  if (!d.axis) {
    handleTap({ r: d.r, c: d.c });
    return;
  }

  const from = { r: d.r, c: d.c };
  const step = d.axis === 'x' ? stepX() : stepY();
  const passedHalf = d.target && Math.abs(d.offset) >= step / 2;

  if (passedHalf && isValidSwap(state.board, from, d.target)) {
    // Completa el deslizamiento y luego ejecuta el intercambio (sin animar de nuevo).
    state.busy = true;
    shiftPair(from, d.target, true);
    wait(ANIM.swap).then(() => attemptSwap(from, d.target, true));
  } else {
    snapBack(d);
  }
});

window.addEventListener('pointercancel', () => {
  if (drag && drag.axis) snapBack(drag);
  drag = null;
});

/** Devuelve las piezas arrastradas a su posición original con transición. */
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

$('#restart').addEventListener('click', () => {
  if (!state.busy) startLevel(state.levelIndex);
});

startLevel(storage.get(STORAGE_KEYS.maxLevel, 0));
