// =============================================================================
// game.js — Controlador de la interfaz (DOM + eventos + animaciones).
// Usa board.js para TODA la lógica de reglas. Aquí solo: input, pintar y esperar.
// =============================================================================

import {
  createRng, createBoard, isValidSwap, swapCells, resolveBoard,
  hasPossibleMove, reshuffle, EMPTY,
} from './board.js';
import {
  ROWS, COLS, POINTS_PER_CANDY, ANIM, SWIPE_MIN_PX, STORAGE_KEYS, getLevel,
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

// ---------- Entrada: arrastre (swipe) y toque ----------
// Usamos Pointer Events: funcionan igual con ratón, dedo y lápiz.

let pointerStart = null;

boardEl.addEventListener('pointerdown', (event) => {
  const el = event.target.closest('.cell');
  if (!el || state.busy) return;
  pointerStart = { r: Number(el.dataset.r), c: Number(el.dataset.c), x: event.clientX, y: event.clientY };
});

window.addEventListener('pointerup', (event) => {
  if (!pointerStart) return;
  const start = pointerStart;
  pointerStart = null;
  if (state.busy) return;

  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  const from = { r: start.r, c: start.c };

  if (Math.max(Math.abs(dx), Math.abs(dy)) >= SWIPE_MIN_PX) {
    // Eje dominante: horizontal si |dx| > |dy|, si no vertical.
    const to = Math.abs(dx) > Math.abs(dy)
      ? { r: from.r, c: from.c + Math.sign(dx) }
      : { r: from.r + Math.sign(dy), c: from.c };
    state.selected = null;
    paintSelection();
    if (inBounds(to)) attemptSwap(from, to);
  } else {
    handleTap(from);
  }
});

window.addEventListener('pointercancel', () => { pointerStart = null; });

// ---------- Arranque ----------

buildGrid();

$('#restart').addEventListener('click', () => {
  if (!state.busy) startLevel(state.levelIndex);
});

// Continuamos en el nivel más alto desbloqueado.
startLevel(storage.get(STORAGE_KEYS.maxLevel, 0));
