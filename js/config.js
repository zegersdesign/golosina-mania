// =============================================================================
// config.js — Constantes de configuración. Cambiar valores aquí = ajustar el juego
// sin tocar la lógica (principio de "configuración separada del código").
// =============================================================================

export const ROWS = 8;
export const COLS = 8;

/** Puntos base por dulce eliminado. Se multiplica por el nivel de cascada. */
export const POINTS_PER_CANDY = 10;

/** Duraciones de animación en milisegundos (sincronizadas con el CSS). */
export const ANIM = {
  swap: 160,    // intercambio visual de dos dulces
  pop: 220,     // desaparición de dulces eliminados
  shake: 300,   // rebote cuando el movimiento es inválido
  fall: 260,    // caída de dulces hacia su nueva posición
  toast: 1800,  // tiempo de visibilidad de los mensajes flotantes
};

/** Distancia mínima (px) para considerar que el usuario está arrastrando (no tocando). */
export const DRAG_START_PX = 6;

/** Claves de localStorage (prefijo para no chocar con otras apps en el mismo dominio). */
export const STORAGE_KEYS = {
  maxLevel: 'golosina-mania:maxLevel',
  best: 'golosina-mania:best',
};

/**
 * Devuelve la configuración del nivel i (0 = primer nivel).
 * Curva de dificultad: más puntaje requerido, menos movimientos y más tipos de dulces.
 */
export function getLevel(i) {
  return {
    number: i + 1,
    target: 800 + i * 250,                       // puntos para ganar
    moves: Math.max(14, 24 - i),                  // movimientos disponibles
    types: i < 2 ? 4 : i < 5 ? 5 : 6,             // variedad de dulces (mínimo 3)
  };
}
