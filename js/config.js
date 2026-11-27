// =============================================================================
// config.js — Constantes de configuración. Ajustar aquí cambia el juego sin tocar la lógica.
// =============================================================================

export const ROWS = 8;
export const COLS = 8;

/** Puntos base por dulce eliminado. Se multiplica por el número de cascada (combo). */
export const POINTS_PER_CANDY = 10;

/** Duraciones de animación en ms (deben coincidir con los tiempos usados en game.js). */
export const ANIM = {
  swap: 160,   // deslizamiento de dos piezas
  pop: 220,    // desaparición de dulces
  fall: 260,   // caída hacia su nueva posición
  toast: 1800, // mensajes flotantes
};

/** Píxeles de movimiento para considerar que el usuario arrastra (y no solo toca). */
export const DRAG_START_PX = 6;

/** Claves de localStorage con prefijo propio para no chocar con otras apps. */
export const STORAGE_KEYS = {
  maxLevel: 'golosina-mania:maxLevel',
  best: 'golosina-mania:best',
  sound: 'golosina-mania:sound',
};

/** Colores de partículas y puntajes, en el mismo orden que los tipos de dulce (0..5). */
export const PALETTE = ['#ff4d6d', '#ff9f1c', '#ffd23f', '#3ddc84', '#4cc9f0', '#b57bff'];

/** Palabras de combo según la cascada (estilo Candy Crush). */
export const COMBO_WORDS = ['¡Bien!', '¡Delicioso!', '¡Increíble!', '¡Dulce locura!', '¡Espectacular!'];

/**
 * Configuración del nivel i (0 = primero). Más puntaje, menos movimientos y más tipos.
 */
export function getLevel(i) {
  return {
    number: i + 1,
    target: 800 + i * 250,
    moves: Math.max(14, 24 - i),
    types: i < 2 ? 4 : i < 5 ? 5 : 6,
  };
}
