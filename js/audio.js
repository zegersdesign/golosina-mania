// =============================================================================
// audio.js — Sonidos SINTETIZADOS con la Web Audio API (no usa archivos de audio).
// - Tono (oscilador): notas de combo, acordes de victoria.
// - Ruido filtrado: "swooshes" y chispas.
// Los navegadores exigen una interacción del usuario antes de reproducir audio:
// por eso initAudio() se llama con el primer clic (ver game.js).
// =============================================================================

let ctx = null;
let enabled = true;

/** Crea el contexto de audio (solo tras un gesto del usuario). */
export function initAudio() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return; // navegador sin Web Audio: el juego sigue sin sonido
    ctx = new AudioCtx();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setSoundEnabled(on) {
  enabled = on;
}

/**
 * Un tono con envolvente: sube de volumen al instante y se apaga en `dur` segundos.
 * `slideTo` hace un barrido de frecuencia (efecto "sirena" para los rayados).
 */
function tone({ freq, type = 'sine', dur = 0.15, vol = 0.2, slideTo = null, when = 0 }) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

/** Ruido blanco pasado por un filtro de banda: suena a "aire" o "chispa". */
function noise({ dur = 0.12, vol = 0.15, freq = 1200, when = 0 }) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime + when;
  const len = Math.floor(ctx.sampleRate * dur);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 1.2;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t);
  src.stop(t + dur);
}

/** Efectos del juego. Cada uno es una función corta y sin estado. */
export const sfx = {
  /** Intercambio válido: un "whoosh" corto. */
  swap() {
    noise({ dur: 0.12, vol: 0.18, freq: 1600 });
  },
  /** Movimiento inválido: un tono grave y seco. */
  invalid() {
    tone({ freq: 160, type: 'square', dur: 0.14, vol: 0.06 });
  },
  /** Eliminación: cada cascada (combo) sube una octava parcial: el combo "suena" más alto. */
  match(step) {
    const freq = 523.25 * Math.pow(2, Math.min(step, 12) / 12);
    tone({ freq, type: 'triangle', dur: 0.2, vol: 0.2 });
    tone({ freq: freq * 2, type: 'sine', dur: 0.12, vol: 0.06 });
    noise({ dur: 0.08, vol: 0.08, freq: 3000 });
  },
  /** Rayado activado: barrido de frecuencia tipo "sirena". */
  striped() {
    tone({ freq: 280, slideTo: 1400, type: 'sawtooth', dur: 0.28, vol: 0.06 });
  },
  /** Nivel completado: arpegio mayor. */
  win() {
    [523, 659, 784, 1046].forEach((f, i) =>
      tone({ freq: f, type: 'triangle', dur: 0.3, vol: 0.2, when: i * 0.11 }));
  },
  /** Sin movimientos: descenso suave. */
  lose() {
    [392, 330, 262].forEach((f, i) =>
      tone({ freq: f, type: 'sine', dur: 0.35, vol: 0.16, when: i * 0.2 }));
  },
};
