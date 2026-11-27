// =============================================================================
// game.js — Controlador de la interfaz (DOM + eventos + animaciones).
// Usa board.js para TODA la lógica de reglas. Aquí solo: input, pintar y esperar.
// =============================================================================

import {
  createRng, createBoard, isValidSwap, swapCells, resolveBoard,
  hasPossibleMove, reshuffle, EMPTY,
} from './board.js';
import {
  ROWS, COLS, POINTS_PER_CANDY, ANIM, DRAG_START_PX, STORAGE_KEYS, getLevel,
} from './config.js';

// ---------- Utilidades pequeñas ----------

/** Promesa que se resuelve tras ms milisegundos: permite escribir animaciones en secuencia con await. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Acceso seguro a localStorage: en modo privado o con almacenamiento bloqueado
 * puede lanzar excepciones. Devolvemos valores por defecto en lugar de romper el juego.
 */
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
      /* Sin almacenamiento: el juego sigue funcionando, solo no guarda progreso. */
    }
  },
};

const inBounds = ({ r, c }) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

// ---------- Estado del juego ----------
// Fuente única de verdad. La UI se "pinta" a partir de este objeto.

const state = {
  levelIndex: 0,
  config: null,     // configuración del nivel actual (de getLevel)
  board: null,      // matriz de dulces (ver board.js)
  score: 0,
  movesLeft: 0,
  selected: null,   // celda seleccionada con un toque: { r, c } o null
  busy: false,      // true mientras hay animaciones: bloquea la entrada del usuario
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

/** Matriz de elementos DOM, para acceder a una celda en O(1) sin buscar en el árbol. */
const cellEls = [];

/** Crea una sola vez las 64 celdas del tablero. Después solo cambiamos sus clases. */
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

/** Pinta el tablero: cada celda recibe la clase de su tipo de dulce. */
function paint(board) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = board[r][c];
      cellEls[r][c].className = v === EMPTY ? 'cell' : `cell candy candy-${v}`;
    }
  }
  paintSelection();
}

/** Marca visualmente la celda seleccionada (si existe). */
function paintSelection() {
  document.querySelectorAll('.cell.selected').forEach((el) => el.classList.remove('selected'));
  if (state.selected) cellEls[state.selected.r][state.selected.c].classList.add('selected');
}

/** Añade una clase de animación a varias celdas; paint() la limpia al repintar. */
function flash(cells, className, ms) {
  cells.forEach(({ r, c }) => cellEls[r][c].classList.add(className));
  return wait(ms);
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

/** Inicia un nivel nuevo: tablero limpio, puntaje a cero, movimientos completos. */
function startLevel(index) {
  state.levelIndex = index;
  state.config = getLevel(index);
  state.score = 0;
  state.movesLeft = state.config.moves;
  state.selected = null;
  state.busy = false;

  // createBoard garantiza ausencia de matches; reshuffle garantiza que haya jugadas.
  let board = createBoard({ rows: ROWS, cols: COLS, types: state.config.types, rng });
  if (!hasPossibleMove(board)) board = reshuffle(board, rng, state.config.types);
  state.board = board;

  overlayEl.hidden = true;
  paint(state.board);
  updateHud();
}

/** Evalúa victoria o derrota tras cada jugada completa. */
function checkEndOfLevel() {
  if (state.score >= state.config.target) {
    const nextIndex = state.levelIndex + 1;
    // Desbloqueamos el siguiente nivel y guardamos el progreso.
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

/** Guarda el mejor puntaje histórico (máximo de una sola partida). */
function saveBestScore() {
  const best = storage.get(STORAGE_KEYS.best, 0);
  if (state.score > best) storage.set(STORAGE_KEYS.best, state.score);
}

// ---------- Lógica de jugada (orquesta board.js + animaciones) ----------

/**
 * Intenta un intercambio entre dos celdas adyacentes.
 * Flujo: validar -> animar -> resolver cascadas paso a paso -> comprobar fin.
 */
async function attemptSwap(a, b) {
  state.busy = true;
  state.selected = null;
  paintSelection();

  // Movimiento inválido: mostramos el intercambio, lo "rebotamos" y revertimos.
  if (!isValidSwap(state.board, a, b)) {
    paint(swapCells(state.board, a, b));
    await flash([a, b], 'shake', ANIM.shake);
    paint(state.board);
    state.busy = false;
    return;
  }

  // Movimiento válido: se gasta un turno.
  state.movesLeft -= 1;
  let swapped = swapCells(state.board, a, b);
  paint(swapped);
  await wait(ANIM.swap);

  // resolveBoard calcula TODAS las cascadas y devuelve cada paso para animarlo.
  const { board: finalBoard, steps } = resolveBoard(swapped, {
    rng,
    types: state.config.types,
  });

  for (let i = 0; i < steps.length; i++) {
    const { cleared, board } = steps[i];
    // Cascada i (0-based) multiplica los puntos: combos valen más.
    state.score += cleared.length * POINTS_PER_CANDY * (i + 1);
    updateHud();
    await flash(cleared, 'pop', ANIM.pop);
    paint(board);
  }
  state.board = finalBoard;

  // Tablero sin jugadas posibles: reordenamos para no bloquear al jugador.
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

/**
 * Gestión de la selección por toque: primer toque selecciona, segundo toque
 * en una celda vecina intenta el intercambio, cualquier otra cosa cambia la selección.
 */
function handleTap(cell) {
  if (!state.selected) {
    state.selected = cell;
  } else if (state.selected.r === cell.r && state.selected.c === cell.c) {
    state.selected = null; // doble toque: deseleccionar
  } else if (isAdjacentCell(state.selected, cell)) {
    attemptSwap(state.selected, cell);
    return;
  } else {
    state.selected = cell;
  }
  paintSelection();
}

const isAdjacentCell = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;

// ---------- Entrada: arrastre con la pieza siguiendo al puntero ----------
// Al arrastrar, la pieza sigue al dedo o al ratón (transform, sin transición) y el
// vecino se desplaza en sentido contrario. Al soltar:
//   - si el intercambio es válido, se completa con animación y luego se resuelve;
//   - si no, ambas piezas vuelven a su sitio.
// Un puntero que no superó DRAG_START_PX se trata como toque (selección).

let drag = null; // { r, c, x, y, axis, offset, target, shown }

/** Eje 'x' (horizontal) o 'y' (vertical) -> distancia en px entre dos celdas vecinas. */
function stepFor(axis) {
  return axis === 'x'
    ? cellEls[0][1].offsetLeft - cellEls[0][0].offsetLeft
    : cellEls[1][0].offsetTop - cellEls[0][0].offsetTop;
}

/**
 * Desplaza una celda en su eje.
 * animate=false -> sigue al puntero al instante (transición desactivada).
 * animate=true  -> se desplaza con transición corta (para completar o devolver).
 */
function moveEl(el, axis, px, animate) {
  el.style.transition = animate ? `transform ${ANIM.swap}ms ease-out` : 'none';
  el.style.zIndex = '2'; // la pieza en movimiento se dibuja encima de sus vecinas
  el.style.transform = axis === 'x' ? `translateX(${px}px)` : `translateY(${px}px)`;
}

/**
 * Quita el desplazamiento SIN que el navegador anime el regreso.
 * Sin desactivar la transición primero, el CSS animaría la celda de vuelta a su sitio.
 * El offsetWidth fuerza un reflow para que el cambio sea instantáneo.
 */
function resetEl(el) {
  el.style.transition = 'none';
  el.style.transform = '';
  el.style.zIndex = '';
  void el.offsetWidth;
  el.style.transition = '';
}

/** Devuelve ambas piezas a su posición original con animación. */
async function snapBack(d) {
  state.busy = true;
  const els = [cellEls[d.r][d.c]];
  if (d.target) els.push(cellEls[d.target.r][d.target.c]);
  els.forEach((el) => moveEl(el, d.axis, 0, true));
  await wait(ANIM.swap);
  els.forEach(resetEl);
  state.busy = false;
}

/** Completa un intercambio que el usuario arrastró hasta el vecino. */
async function finishDrag(d) {
  state.busy = true;
  const from = { r: d.r, c: d.c };
  const el = cellEls[d.r][d.c];
  const tEl = cellEls[d.target.r][d.target.c];
  const step = stepFor(d.axis);
  const dir = Math.sign(d.offset);

  // Anima hasta la posición final, limpia el arrastre y deja que attemptSwap
  // (que valida y resuelve las cascadas) pinte el resultado en el mismo frame.
  moveEl(el, d.axis, dir * step, true);
  moveEl(tEl, d.axis, -dir * step, true);
  await wait(ANIM.swap);
  resetEl(el);
  resetEl(tEl);
  await attemptSwap(from, d.target);
}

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

  // Hasta superar el umbral no hay arrastre: sigue siendo un toque.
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

  // Si el vecino cambió (el dedo se devolvió al otro lado), devolvemos el anterior.
  if (drag.shown && (!target || drag.shown.r !== target.r || drag.shown.c !== target.c)) {
    resetEl(cellEls[drag.shown.r][drag.shown.c]);
    drag.shown = null;
  }

  // Nunca se arrastra más de una celda, y solo si hay vecino dentro del tablero.
  const step = target ? stepFor(drag.axis) : 0;
  drag.target = target;
  drag.offset = Math.max(-step, Math.min(step, raw));

  moveEl(cellEls[drag.r][drag.c], drag.axis, drag.offset, false);
  if (target) {
    moveEl(cellEls[target.r][target.c], drag.axis, -drag.offset, false);
    drag.shown = target;
  }
});

window.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (state.busy) return;

  // Sin arrastre: fue un toque, se maneja la selección como antes.
  if (!d.axis) {
    handleTap({ r: d.r, c: d.c });
    return;
  }

  // Se completa si la pieza superó la mitad del camino y el intercambio es válido.
  const past = d.target && Math.abs(d.offset) >= stepFor(d.axis) / 2;
  if (past && isValidSwap(state.board, { r: d.r, c: d.c }, d.target)) {
    finishDrag(d);
  } else {
    snapBack(d);
  }
});

window.addEventListener('pointercancel', () => {
  if (drag && drag.axis) snapBack(drag);
  drag = null;
});

// ---------- Arranque ----------

buildGrid();

$('#restart').addEventListener('click', () => {
  if (!state.busy) startLevel(state.levelIndex);
});

// Continuamos en el nivel más alto desbloqueado.
startLevel(storage.get(STORAGE_KEYS.maxLevel, 0));
