# Golosina Mania 🍬

Juego **match-3** tipo Candy Crush, en JavaScript puro (sin frameworks ni build).
Se juega en el navegador y se publica con **GitHub Pages**.

## Cómo se juega
- **Arrastra** un dulce hacia un vecino (arriba, abajo, izquierda o derecha), o **toca** dos dulces contiguos.
- Une **3 o más** iguales en fila o columna para eliminarlos.
- Las eliminaciones hacen **caer** los dulces y pueden provocar **cascadas** (combos), que valen más puntos.
- Completa la **meta de puntaje** antes de quedarte sin movimientos.
- **Rayados:** si haces **4 en línea**, nace un dulce rayado. Al activarlo (intercambiándolo con un vecino) limpia **toda su fila** (rayas horizontales) o **toda su columna** (rayas verticales). Si hay otro rayado dentro de esa línea, también se activa.
- Sonidos sintetizados con Web Audio API (sin archivos de audio). Botón 🔊/🔇 para silenciar.

## Arquitectura
| Archivo | Responsabilidad |
|---|---|
| `js/board.js` | Lógica pura: matches, rayados, gravedad, cascadas, caída y tablero sin jugadas. Sin DOM. |
| `js/audio.js` | Sonidos sintetizados con Web Audio API. |
| `js/config.js` | Constantes y curva de niveles. Ajustar dificultad sin tocar la lógica. |
| `js/game.js` | Controlador: eventos (toque/arrastre), animaciones y HUD. |
| `css/styles.css` | Estilos y animaciones. |
| `tests/board.test.js` | Tests de la lógica (Node test runner nativo). |

## Desarrollo
```bash
npm test          # ejecuta los tests de la lógica (requiere Node 18+)
python3 -m http.server 8000   # abre http://localhost:8000
```

## Publicación en GitHub Pages
Settings → Pages → Source: `Deploy from a branch` → Branch: `main` / `/ (root)`.

Licencia: uso personal / educativo.
