// Tests de la lógica pura del tablero (TDD: se escriben ANTES de board.js).
// Ejecutar con: npm test   (usa el test runner nativo de Node, sin dependencias)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY, createRng, createBoard, findMatches, isAdjacent, swapCells,
  isValidSwap, applyGravity, resolveBoard, hasPossibleMove,
} from '../js/board.js';

test('createRng es determinista y devuelve valores en [0,1)', () => {
  const a = createRng(42), b = createRng(42);
  for (let i = 0; i < 100; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test('createBoard genera un tablero sin matches iniciales', () => {
  const board = createBoard({ rows: 8, cols: 8, types: 5, rng: createRng(7) });
  assert.equal(board.length, 8);
  assert.equal(board[0].length, 8);
  assert.equal(findMatches(board).size, 0);
});

test('findMatches detecta una línea horizontal de 3', () => {
  const board = [
    [0, 1, 2],
    [3, 3, 3],
    [1, 2, 0],
  ];
  assert.deepEqual([...findMatches(board)].sort(), ['1,0', '1,1', '1,2']);
});

test('findMatches detecta una línea vertical de 4', () => {
  const board = [
    [2, 0],
    [2, 1],
    [2, 0],
    [2, 1],
  ];
  assert.equal(findMatches(board).size, 4);
});

test('findMatches ignora pares (2 iguales no cuentan)', () => {
  const board = [
    [1, 1, 2],
    [0, 3, 4],
  ];
  assert.equal(findMatches(board).size, 0);
});

test('findMatches detecta forma de L (horizontal + vertical se unen)', () => {
  const board = [
    [4, 4, 4],
    [4, 0, 1],
    [4, 2, 3],
  ];
  // Columna 0 (3 celdas) y fila 0 (3 celdas) comparten (0,0): 5 celdas únicas.
  assert.equal(findMatches(board).size, 5);
});

test('isAdjacent solo es verdadero para vecinos ortogonales', () => {
  assert.equal(isAdjacent({ r: 0, c: 0 }, { r: 0, c: 1 }), true);
  assert.equal(isAdjacent({ r: 0, c: 0 }, { r: 1, c: 0 }), true);
  assert.equal(isAdjacent({ r: 0, c: 0 }, { r: 1, c: 1 }), false);
  assert.equal(isAdjacent({ r: 0, c: 0 }, { r: 0, c: 2 }), false);
});

test('swapCells intercambia dos celdas sin mutar el original', () => {
  const board = [[0, 1]];
  const next = swapCells(board, { r: 0, c: 0 }, { r: 0, c: 1 });
  assert.deepEqual(next, [[1, 0]]);
  assert.deepEqual(board, [[0, 1]]);
});

test('isValidSwap es verdadero solo si el intercambio crea un match', () => {
  const board = [
    [1, 2, 1],
    [0, 0, 3],
  ];
  // Intercambiar (0,1) con (0,2) deja [1,1,2]: no hay 3 seguidos -> inválido.
  assert.equal(isValidSwap(board, { r: 0, c: 1 }, { r: 0, c: 2 }), false);
  // Intercambiar (0,0)-(0,1) deja [2,1,1]: no hay 3 -> inválido.
  const b2 = [
    [0, 0, 1, 2],
    [3, 4, 2, 1],
  ];
  assert.equal(isValidSwap(b2, { r: 0, c: 2 }, { r: 1, c: 2 }), false);
  const b3 = [
    [5, 5, 0, 1],
    [2, 3, 5, 4],
  ];
  assert.equal(isValidSwap(b3, { r: 0, c: 2 }, { r: 1, c: 2 }), true);
});

test('isValidSwap rechaza celdas no adyacentes', () => {
  const board = [[1, 1, 1], [0, 0, 0]];
  assert.equal(isValidSwap(board, { r: 0, c: 0 }, { r: 1, c: 1 }), false);
});

test('applyGravity hace caer los dulces y deja vacío el tope', () => {
  const board = [
    [1, EMPTY],
    [EMPTY, 2],
    [3, EMPTY],
  ];
  // Columna 0: [1, E, 3] -> [E, 1, 3]   Columna 1: [E, 2, E] -> [E, E, 2]
  const result = applyGravity(board);
  assert.deepEqual(result, [
    [EMPTY, EMPTY],
    [1, EMPTY],
    [3, 2],
  ]);
});

test('applyGravity preserva el orden relativo de la columna', () => {
  const board = [
    [7, EMPTY],
    [8, EMPTY],
    [EMPTY, EMPTY],
  ];
  const result = applyGravity(board);
  assert.equal(result[1][0], 7);
  assert.equal(result[2][0], 8);
  assert.equal(result[0][0], EMPTY);
});

test('resolveBoard limpia matches, aplica cascadas y termina sin matches', () => {
  const rng = createRng(123);
  const types = 5;
  // Tablero con un match horizontal de 3 en la fila de abajo.
  const board = createBoard({ rows: 6, cols: 6, types, rng: createRng(99) });
  board[5][0] = 0; board[5][1] = 0; board[5][2] = 0;
  board[4][0] = 1; board[4][1] = 2; board[4][2] = 3;
  const { board: final, steps } = resolveBoard(board, { rng, types });

  assert.ok(steps.length >= 1, 'debe haber al menos un paso de limpieza');
  assert.equal(findMatches(final).size, 0, 'el resultado no debe tener matches');
  for (const row of final) for (const v of row) {
    assert.notEqual(v, EMPTY, 'no debe quedar ninguna celda vacía');
    assert.ok(v >= 0 && v < types);
  }
  for (const step of steps) assert.ok(step.cleared.length >= 3);
});

test('hasPossibleMove detecta un movimiento obvio', () => {
  const board = [
    [1, 1, 0, 2],
    [2, 3, 1, 4],
    [4, 0, 3, 2],
    [0, 4, 2, 1],
  ];
  // Mover el 1 de (1,2) a (0,2) forma 1,1,1 en la fila 0.
  assert.equal(hasPossibleMove(board), true);
});

test('hasPossibleMove es falso en un tablero sin jugadas', () => {
  // Patrón cíclico (c + r) % 3: ningún intercambio adyacente crea un trío.
  const board = Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 4 }, (_, c) => (c + r) % 3));
  assert.equal(hasPossibleMove(board), false);
});

// fallSources: para cada celda FINAL indica de qué fila venía (para animar la caída).
// Una celda que viene de arriba del tablero tiene from negativo.
import { fallSources } from '../js/board.js';

test('fallSources: un dulce que sobrevive baja a la fila donde quedó', () => {
  // Columna [a, b, c, d]; se elimina la fila 1 (b).
  const prev = [[10], [11], [12], [13]];
  const moves = fallSources(prev, [{ r: 1, c: 0 }]);
  // a sube de 0 a 1 (cae 1 fila); c y d no se mueven; entra un dulce nuevo desde -1 hasta 0.
  assert.deepEqual(moves, [
    { r: 1, c: 0, from: 0 },
    { r: 0, c: 0, from: -1 },
  ]);
});

test('fallSources: varias eliminaciones en la misma columna', () => {
  // Columna [a, b, c, d]; se eliminan filas 0 y 2 (a y c). Sobreviven b (fila 1) y d (fila 3).
  const prev = [[10], [11], [12], [13]];
  const moves = fallSources(prev, [{ r: 0, c: 0 }, { r: 2, c: 0 }]);
  // b cae de 1 a 2; d se queda en 3; dos dulces nuevos entran desde -2 y -1.
  assert.deepEqual(moves, [
    { r: 2, c: 0, from: 1 },
    { r: 0, c: 0, from: -2 },
    { r: 1, c: 0, from: -1 },
  ]);
});

test('fallSources: sin eliminaciones no hay movimientos', () => {
  assert.deepEqual(fallSources([[1], [2]], []), []);
});

// ---- Rayados (especiales tipo Candy Crush) ----
import {
  STRIPED_H, STRIPED_V, isStriped, stripeDir, baseType, activationCells,
} from '../js/board.js';

test('un valor rayado NO cuenta como match normal', () => {
  const board = [[STRIPED_H, STRIPED_H, STRIPED_H], [1, 2, 3], [4, 5, 6]];
  assert.equal(findMatches(board).size, 0);
});

test('isStriped, stripeDir y baseType decodifican el valor', () => {
  assert.equal(isStriped(STRIPED_H + 2), true);
  assert.equal(isStriped(3), false);
  assert.equal(stripeDir(STRIPED_H + 2), 'h');
  assert.equal(stripeDir(STRIPED_V + 4), 'v');
  assert.equal(stripeDir(3), null);
  assert.equal(baseType(STRIPED_V + 4), 4);
  assert.equal(baseType(4), 4);
});

test('un intercambio que activa un rayado siempre es válido', () => {
  const board = [[STRIPED_H + 0, 1], [2, 3]];
  assert.equal(isValidSwap(board, { r: 0, c: 0 }, { r: 0, c: 1 }), true);
});

test('activationCells limpia toda la fila de un rayado horizontal', () => {
  const board = [[1, 2, 3], [STRIPED_H + 0, 4, 5], [2, 3, 1]];
  const keys = activationCells(board, { r: 1, c: 0 }, { r: 1, c: 1 });
  assert.deepEqual([...keys].sort(), ['1,0', '1,1', '1,2']);
});

test('activationCells encadena otro rayado que esté dentro de la línea', () => {
  const board = [[STRIPED_H + 0, 4, STRIPED_V + 1], [1, 2, 6], [2, 3, 1]];
  const keys = activationCells(board, { r: 0, c: 0 }, { r: 0, c: 1 });
  // Fila 0 completa + columna 2 (por el rayado vertical de (0,2)).
  assert.deepEqual([...keys].sort(), ['0,0', '0,1', '0,2', '1,2', '2,2']);
});

test('resolveBoard crea un rayado con 4 en línea, en la celda del intercambio', () => {
  const board = [
    [1, 2, 3, 4, 5],
    [0, 0, 0, 0, 2],
    [3, 4, 5, 1, 2],
  ];
  const { steps } = resolveBoard(board, { rng: createRng(5), types: 6, spawn: { r: 1, c: 3 } });
  assert.deepEqual(steps[0].spawned, [{ r: 1, c: 3, value: STRIPED_H + 0 }]);
  assert.equal(steps[0].cleared.length, 3);
  assert.ok(!steps[0].cleared.some((p) => p.r === 1 && p.c === 3));
});
