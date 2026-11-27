// =============================================================================
// board.js — Lógica PURA del tablero (sin DOM, sin efectos secundarios).
// Principio: cada función recibe un tablero y devuelve uno NUEVO (inmutabilidad).
// Esto hace el código predecible, fácil de testear y de auditar.
//
// Representación: matriz [fila][columna] con enteros = tipo de dulce (0..types-1).
// EMPTY (-1) representa una celda vacía durante la caída de dulces.
// =============================================================================

export const EMPTY = -1;

/**
 * Generador pseudoaleatorio determinista (mulberry32).
 * Con la misma "semilla" produce siempre la misma secuencia: ideal para tests
 * reproducibles. Math.random() no permite eso.
 * @param {number} seed - entero cualquiera
 * @returns {() => number} función que devuelve un float en [0, 1)
 */
export function createRng(seed = Date.now()) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Devuelve un tipo de dulce aleatorio entre 0 y types-1. */
export function randomCandy(rng, types) {
  return Math.floor(rng() * types);
}

/** Copia profunda de la matriz (filas nuevas, valores primitivos). */
export function cloneBoard(board) {
  return board.map((row) => [...row]);
}

/** Clave única "r,c" para usar en Set/Map sin objetos. */
const key = (r, c) => `${r},${c}`;

/**
 * Crea un tablero aleatorio SIN matches iniciales.
 * Al colocar cada celda miramos a la izquierda y arriba: si ya hay dos iguales,
 * elegimos otro tipo. Con types >= 3 siempre existe una opción válida.
 */
export function createBoard({ rows, cols, types, rng }) {
  if (types < 3) throw new Error('Se necesitan al menos 3 tipos de dulces');
  const board = Array.from({ length: rows }, () => Array(cols).fill(EMPTY));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let candy;
      do {
        candy = randomCandy(rng, types);
      } while (
        (c >= 2 && board[r][c - 1] === candy && board[r][c - 2] === candy) ||
        (r >= 2 && board[r - 1][c] === candy && board[r - 2][c] === candy)
      );
      board[r][c] = candy;
    }
  }
  return board;
}

/**
 * Encuentra todas las celdas que forman parte de un match (3+ iguales seguidos),
 * en horizontal o vertical. Una celda en cruce (forma de L o T) cuenta una sola vez.
 * @returns {Set<string>} conjunto de claves "r,c"
 */
export function findMatches(board) {
  const rows = board.length;
  const cols = board[0].length;
  const matched = new Set();

  // Recorre una "línea" (fila o columna) buscando tramos de 3 o más iguales.
  // Técnica de "ventana por tramos": avanzamos mientras el valor sea igual al inicio.
  const scanLine = (cells) => {
    let start = 0;
    for (let i = 1; i <= cells.length; i++) {
      const sameRun =
        i < cells.length &&
        cells[i].value !== EMPTY &&
        cells[i].value === cells[start].value;
      if (!sameRun) {
        if (i - start >= 3 && cells[start].value !== EMPTY) {
          for (let k = start; k < i; k++) matched.add(cells[k].key);
        }
        start = i;
      }
    }
  };

  for (let r = 0; r < rows; r++) {
    scanLine(Array.from({ length: cols }, (_, c) => ({ value: board[r][c], key: key(r, c) })));
  }
  for (let c = 0; c < cols; c++) {
    scanLine(Array.from({ length: rows }, (_, r) => ({ value: board[r][c], key: key(r, c) })));
  }
  return matched;
}

/** Convierte un Set de claves "r,c" en un arreglo de {r, c}. */
export function keysToCells(keys) {
  return [...keys].map((k) => {
    const [r, c] = k.split(',').map(Number);
    return { r, c };
  });
}

/** True si dos celdas son vecinas ortogonales (arriba, abajo, izquierda, derecha). */
export function isAdjacent(a, b) {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
}

/** Devuelve un tablero nuevo con las celdas a y b intercambiadas. */
export function swapCells(board, a, b) {
  const next = cloneBoard(board);
  const tmp = next[a.r][a.c];
  next[a.r][a.c] = next[b.r][b.c];
  next[b.r][b.c] = tmp;
  return next;
}

/**
 * Un movimiento es válido SOLO si son vecinos y el intercambio crea un match.
 * Regla clásica de match-3: si no hay match, el juego revierte el intento.
 */
export function isValidSwap(board, a, b) {
  if (!isAdjacent(a, b)) return false;
  return findMatches(swapCells(board, a, b)).size > 0;
}

/**
 * Gravedad: en cada columna, los dulces "caen" hacia abajo manteniendo su orden.
 * Las celdas vacías quedan arriba.
 */
export function applyGravity(board) {
  const rows = board.length;
  const cols = board[0].length;
  const next = board.map(() => Array(cols).fill(EMPTY));
  for (let c = 0; c < cols; c++) {
    let writeRow = rows - 1; // primera posición libre desde abajo
    for (let r = rows - 1; r >= 0; r--) {
      if (board[r][c] !== EMPTY) {
        next[writeRow][c] = board[r][c];
        writeRow--;
      }
    }
  }
  return next;
}

/** Rellena las celdas EMPTY con dulces nuevos aleatorios. */
export function refill(board, rng, types) {
  return board.map((row) =>
    row.map((v) => (v === EMPTY ? randomCandy(rng, types) : v)),
  );
}

/**
 * Resuelve el tablero completo: limpia matches -> gravedad -> rellena -> repite.
 * Cada iteración es una "cascada" (combo). Devolvemos cada paso para que la UI
 * pueda animarlo en secuencia.
 * @returns {{ board: number[][], steps: Array<{cleared: {r,c}[], board: number[][]}> }}
 */
export function resolveBoard(board, { rng, types }) {
  let current = cloneBoard(board);
  const steps = [];
  let matches = findMatches(current);

  while (matches.size > 0) {
    const cleared = keysToCells(matches);
    for (const { r, c } of cleared) current[r][c] = EMPTY;
    current = refill(applyGravity(current), rng, types);
    steps.push({ cleared, board: cloneBoard(current) });
    matches = findMatches(current);
  }
  return { board: current, steps };
}

/** Busca al menos un intercambio válido en todo el tablero (para detectar tablero muerto). */
export function hasPossibleMove(board) {
  const rows = board.length;
  const cols = board[0].length;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = { r, c };
      if (c + 1 < cols && isValidSwap(board, a, { r, c: c + 1 })) return true;
      if (r + 1 < rows && isValidSwap(board, a, { r: r + 1, c })) return true;
    }
  }
  return false;
}

/**
 * Reordena aleatoriamente los dulces (algoritmo Fisher-Yates) hasta obtener
 * un tablero sin matches y con al menos una jugada. Se usa cuando no hay movimientos.
 */
export function reshuffle(board, rng, types) {
  const rows = board.length;
  const cols = board[0].length;
  const flat = board.flat();
  for (let attempt = 0; attempt < 1000; attempt++) {
    for (let i = flat.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [flat[i], flat[j]] = [flat[j], flat[i]];
    }
    const candidate = Array.from({ length: rows }, (_, r) => flat.slice(r * cols, (r + 1) * cols));
    if (findMatches(candidate).size === 0 && hasPossibleMove(candidate)) return candidate;
  }
  // Salvaguarda: si tras 1000 intentos no hay solución (muy improbable), regenera el tablero.
  return createBoard({ rows, cols, types, rng });
}

/**
 * Calcula de dónde viene cada celda FINAL después de eliminar `cleared`.
 * Sirve para animar la caída: la UI pone cada dulce en su fila de origen y lo
 * deja caer a su posición real.
 *
 * Lógica por columna:
 *  - Los dulces que sobreviven ocupan las filas de abajo, en el mismo orden.
 *  - Los nuevos ocupan las filas de arriba y "vienen" de filas negativas (fuera del tablero).
 *
 * @param {number[][]} prevBoard - tablero ANTES de eliminar
 * @param {{r:number,c:number}[]} cleared - celdas eliminadas
 * @returns {{r:number, c:number, from:number}[]} solo celdas que se mueven
 */
export function fallSources(prevBoard, cleared) {
  const rows = prevBoard.length;
  const cols = prevBoard[0].length;
  const clearedKeys = new Set(cleared.map(({ r, c }) => key(r, c)));
  const moves = [];

  for (let c = 0; c < cols; c++) {
    // Filas originales de los dulces que sobreviven, de arriba hacia abajo.
    const survivors = [];
    for (let r = 0; r < rows; r++) {
      if (!clearedKeys.has(key(r, c))) survivors.push(r);
    }
    const newCount = rows - survivors.length; // cuántos dulces nuevos entran por arriba

    // Sobrevivientes: ocupan las filas finales newCount..rows-1 en el mismo orden.
    survivors.forEach((from, i) => {
      const to = newCount + i;
      if (to !== from) moves.push({ r: to, c, from });
    });
    // Nuevos: filas 0..newCount-1, vienen desde filas negativas (arriba del tablero).
    for (let r = 0; r < newCount; r++) {
      moves.push({ r, c, from: r - newCount });
    }
  }
  return moves;
}
