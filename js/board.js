// =============================================================================
// board.js — Lógica PURA del tablero (sin DOM, sin efectos secundarios).
// Principio: cada función recibe un tablero y devuelve uno NUEVO (inmutabilidad).
//
// Representación: matriz [fila][columna] de enteros.
//   0..5        -> dulce normal (su tipo)
//   100 + tipo  -> dulce rayado HORIZONTAL: al activarse limpia su fila
//   200 + tipo  -> dulce rayado VERTICAL:   al activarse limpia su columna
//   EMPTY (-1)  -> celda vacía durante la caída
// =============================================================================

export const EMPTY = -1;
export const STRIPED_H = 100;
export const STRIPED_V = 200;

/** ¿Es un dulce rayado? (los normales son 0..5, los rayados >= 100) */
export const isStriped = (v) => v >= STRIPED_H;
/** Dirección del rayado: 'h' (fila), 'v' (columna) o null si es normal. */
export const stripeDir = (v) => (v >= STRIPED_V ? 'v' : v >= STRIPED_H ? 'h' : null);
/** Tipo de color del dulce, sea normal o rayado. */
export const baseType = (v) => (isStriped(v) ? v % 100 : v);

/**
 * Generador pseudoaleatorio determinista (mulberry32).
 * Misma semilla => misma secuencia. Útil para tests reproducibles.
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

/** Tipo de dulce aleatorio entre 0 y types-1. */
export function randomCandy(rng, types) {
  return Math.floor(rng() * types);
}

/** Copia de la matriz (filas nuevas, valores primitivos). */
export function cloneBoard(board) {
  return board.map((row) => [...row]);
}

/** Clave única "r,c" para usar en Set/Map. */
const key = (r, c) => `${r},${c}`;

/** Un dulce normal (no vacío, no rayado). Solo los normales forman matches. */
const isNormal = (v) => v !== EMPTY && !isStriped(v);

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
 * Busca tramos rectos de 3 o más dulces normales iguales (horizontal o vertical).
 * @returns {{dir: 'h'|'v', cells: {r,c}[]}[]}
 */
export function findRuns(board) {
  const rows = board.length;
  const cols = board[0].length;
  const runs = [];
  const at = ({ r, c }) => board[r][c];

  // Recorre una línea buscando tramos de valores iguales (ventana por tramos).
  const scan = (cells, dir) => {
    let start = 0;
    for (let i = 1; i <= cells.length; i++) {
      const same = i < cells.length && isNormal(at(cells[i])) && at(cells[i]) === at(cells[start]);
      if (!same) {
        if (i - start >= 3 && isNormal(at(cells[start]))) {
          runs.push({ dir, cells: cells.slice(start, i) });
        }
        start = i;
      }
    }
  };

  for (let r = 0; r < rows; r++) scan(Array.from({ length: cols }, (_, c) => ({ r, c })), 'h');
  for (let c = 0; c < cols; c++) scan(Array.from({ length: rows }, (_, r) => ({ r, c })), 'v');
  return runs;
}

/**
 * Celdas que forman parte de algún match (3+ iguales seguidos).
 * Una celda en cruce (L o T) cuenta una sola vez.
 * @returns {Set<string>} claves "r,c"
 */
export function findMatches(board) {
  const matched = new Set();
  for (const run of findRuns(board)) {
    for (const { r, c } of run.cells) matched.add(key(r, c));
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

/** True si dos celdas son vecinas ortogonales. */
export function isAdjacent(a, b) {
  return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
}

/** Tablero nuevo con las celdas a y b intercambiadas. */
export function swapCells(board, a, b) {
  const next = cloneBoard(board);
  const tmp = next[a.r][a.c];
  next[a.r][a.c] = next[b.r][b.c];
  next[b.r][b.c] = tmp;
  return next;
}

/**
 * Un intercambio es válido si:
 *  - las celdas son vecinas, y
 *  - crea un match, o
 *  - involucra un rayado (activarlo siempre es una jugada válida).
 */
export function isValidSwap(board, a, b) {
  if (!isAdjacent(a, b)) return false;
  if (isStriped(board[a.r][a.c]) || isStriped(board[b.r][b.c])) return true;
  return findMatches(swapCells(board, a, b)).size > 0;
}

/** Celdas de una fila (dir 'h') o columna (dir 'v') completa. */
function lineCells(rows, cols, r, c, dir) {
  return dir === 'h'
    ? Array.from({ length: cols }, (_, i) => ({ r, c: i }))
    : Array.from({ length: rows }, (_, i) => ({ r: i, c }));
}

/**
 * Qué se limpia al ACTIVAR un rayado: su fila/columna completa.
 * Si dentro de esa línea hay otro rayado, se activa también (efecto en cadena).
 * El rayado consumido (en la posición o) también desaparece.
 *
 * @param {number[][]} board - tablero ANTES del intercambio
 * @param {{r,c}} s - posición del rayado
 * @param {{r,c}} o - vecino con el que se intercambió (destino del rayado)
 * @returns {Set<string>} claves a limpiar
 */
export function activationCells(board, s, o) {
  const rows = board.length;
  const cols = board[0].length;
  const consumed = key(o.r, o.c);
  const cleared = new Set([consumed]);
  const done = new Set();
  const queue = [{ r: s.r, c: s.c, dir: stripeDir(board[s.r][s.c]) }];

  while (queue.length > 0) {
    const { r, c, dir } = queue.pop();
    const id = key(r, c);
    if (done.has(id)) continue;
    done.add(id);

    for (const cell of lineCells(rows, cols, r, c, dir)) {
      const k = key(cell.r, cell.c);
      cleared.add(k);
      const v = board[cell.r][cell.c];
      if (isStriped(v) && !done.has(k) && k !== consumed) {
        queue.push({ r: cell.r, c: cell.c, dir: stripeDir(v) });
      }
    }
  }
  return cleared;
}

/** Gravedad: en cada columna los dulces caen manteniendo su orden. */
export function applyGravity(board) {
  const rows = board.length;
  const cols = board[0].length;
  const next = board.map(() => Array(cols).fill(EMPTY));
  for (let c = 0; c < cols; c++) {
    let writeRow = rows - 1;
    for (let r = rows - 1; r >= 0; r--) {
      if (board[r][c] !== EMPTY) {
        next[writeRow][c] = board[r][c];
        writeRow--;
      }
    }
  }
  return next;
}

/** Rellena las celdas EMPTY con dulces normales aleatorios. */
export function refill(board, rng, types) {
  return board.map((row) => row.map((v) => (v === EMPTY ? randomCandy(rng, types) : v)));
}

/**
 * Resuelve el tablero: limpia -> gravedad -> rellena -> repite (cascadas).
 *
 * @param {number[][]} board
 * @param {object} opts
 * @param {() => number} opts.rng
 * @param {number} opts.types - cantidad de tipos de dulce
 * @param {{r,c}} [opts.spawn] - celda donde el jugador dejó su dulce; si la línea
 *   de la primera jugada tiene 4+, ahí nace el rayado.
 * @param {Set<string>} [opts.forced] - celdas a limpiar primero (activación de rayado)
 * @returns {{board: number[][], steps: Array<{cleared: {r,c}[], spawned: {r,c,value}[], board: number[][]}>}}
 */
export function resolveBoard(board, { rng, types, spawn = null, forced = null }) {
  let current = cloneBoard(board);
  const steps = [];

  // Aplica un paso: elimina celdas, coloca rayados nuevos, deja caer y rellena.
  const commit = (clearKeys, spawns) => {
    const cleared = keysToCells(clearKeys);
    for (const { r, c } of cleared) current[r][c] = EMPTY;
    for (const s of spawns) current[s.r][s.c] = s.value;
    current = refill(applyGravity(current), rng, types);
    steps.push({ cleared, spawned: spawns, board: cloneBoard(current) });
  };

  // 1) Activación de un rayado (si la hubo).
  if (forced && forced.size > 0) commit(forced, []);

  // 2) Cascadas de matches. Solo la primera jugada del jugador puede crear rayados.
  let runs = findRuns(current);
  let first = true;
  while (runs.length > 0) {
    const clearKeys = new Set();
    const spawnMap = new Map(); // clave -> rayado nuevo (evita duplicados)

    for (const run of runs) {
      if (run.cells.length >= 4) {
        const fromPlayer = first && spawn && run.cells.some((p) => p.r === spawn.r && p.c === spawn.c);
        const pick = fromPlayer ? spawn : run.cells[Math.floor(run.cells.length / 2)];
        const value = (run.dir === 'h' ? STRIPED_H : STRIPED_V) + baseType(current[pick.r][pick.c]);
        spawnMap.set(key(pick.r, pick.c), { r: pick.r, c: pick.c, value });
      }
      for (const p of run.cells) clearKeys.add(key(p.r, p.c));
    }
    // Las celdas que se convierten en rayado no se eliminan.
    for (const k of spawnMap.keys()) clearKeys.delete(k);

    commit(clearKeys, [...spawnMap.values()]);
    first = false;
    runs = findRuns(current);
  }
  return { board: current, steps };
}

/** Busca al menos una jugada válida (para detectar tablero sin movimientos). */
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
 * Reordena al azar (Fisher-Yates) hasta obtener un tablero sin matches y con jugadas.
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
  return createBoard({ rows, cols, types, rng });
}

/**
 * De dónde viene cada celda FINAL tras eliminar `cleared` (para animar la caída).
 * Sobrevivientes: caen a las filas de abajo en el mismo orden.
 * Nuevos: vienen desde filas negativas (arriba del tablero).
 * @returns {{r:number, c:number, from:number}[]} solo las celdas que se mueven
 */
export function fallSources(prevBoard, cleared) {
  const rows = prevBoard.length;
  const cols = prevBoard[0].length;
  const clearedKeys = new Set(cleared.map(({ r, c }) => key(r, c)));
  const moves = [];

  for (let c = 0; c < cols; c++) {
    const survivors = [];
    for (let r = 0; r < rows; r++) {
      if (!clearedKeys.has(key(r, c))) survivors.push(r);
    }
    const newCount = rows - survivors.length;

    survivors.forEach((from, i) => {
      const to = newCount + i;
      if (to !== from) moves.push({ r: to, c, from });
    });
    for (let r = 0; r < newCount; r++) {
      moves.push({ r, c, from: r - newCount });
    }
  }
  return moves;
}
