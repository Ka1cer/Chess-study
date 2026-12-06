Chess Study v3.2.19 — position annotations and move actions

Changes: arrows and square marks are stored per move-tree position; left-click on the board clears annotations for the current position; right-click-drag draws arrows; right-click on a square cycles red, green, and clear; right-click on a move opens an actions menu with Delete move and Cancel. Deleting a move removes its continuation while preserving sibling variations.

Chess Study v3.1.1 — analysis graph, settings controls, audio, pieces and Stockfish

1. Extract this folder anywhere.
2. Keep index.html, app.js, style.css, audio/, chess_pieces/, and both Stockfish files together.
3. Open index.html with VS Code Live Server (recommended).

Included:
- Stockfish 19 Lite JS + WASM engine files.
- All 12 chess piece PNGs in chess_pieces/.
- Five audio effects in audio/: move, capture, check, castle, mate.
- Analysis graph: click “Анализировать” to evaluate the current line position-by-position and plot the evaluation from White's perspective.
- Settings for theme, Liquid Glass, glass strength/opacity, background, piece set, animation and sound. Settings are saved in localStorage.
- Audio playback for moves, Stockfish moves and navigating through an existing game.
- Current position evaluation bar, saved PGN games, variations and game metadata.

Graph note:
- The graph analyses every position in the currently selected line at Stockfish depth 8. Longer games take longer to finish.
- Analysis runs in a separate worker and does not take over the game-playing engine.

If browser audio is blocked, click/tap once on the page and then make or navigate a move.


 Chess Study v3.1.1 — график анализа, настройки, звуки, фигуры и Stockfish

1. Распакуйте эту папку в любое удобное место.
2. Храните `index.html`, `app.js`, `style.css`, `audio/`, `chess_pieces/` и оба файла Stockfish вместе, в одной папке.
3. Откройте `index.html` с помощью VS Code Live Server (рекомендуется).

**В комплект входит:**
- Файлы шахматного движка Stockfish 19 Lite (JS + WASM).
- Все 12 PNG-изображений шахматных фигур в папке `chess_pieces/`.
- Пять звуковых эффектов в папке `audio/`: ход, взятие, шах, рокировка и мат.
- График анализа: нажмите «Анализировать», чтобы оценить каждую позицию в текущей линии ходов и построить график оценки с точки зрения белых.
- Настройки темы оформления, Liquid Glass, силы эффекта стекла/прозрачности, фонового изображения, набора фигур, анимации и звука. Настройки сохраняются в `localStorage`.
- Воспроизведение звуков при ходах игрока, ходах Stockfish и перемещении по уже сыгранной партии.
- Индикатор оценки текущей позиции, сохранённые PGN-партии, варианты ходов и метаданные партий.

**Примечание о графике:**
- График анализирует каждую позицию в текущей выбранной линии ходов на глубине 8 Stockfish. Чем длиннее партия, тем больше времени занимает анализ.
- Анализ выполняется в отдельном Worker и не перехватывает управление игровым движком.

Если браузер блокирует воспроизведение звука, один раз нажмите на страницу, а затем сделайте ход или перейдите к другому ходу партии.


v3.2.16 (working patch)
- Replaced native HTML drag-and-drop with centered Pointer Events dragging.
- Added Stockfish MultiPV lines (1–5) with show/hide control.
- Moved board flip control beside the last-position navigation button.


PWA / OFFLINE (v3.2.21)
-----------------------
Install on iPhone:
1. Publish this folder to an HTTPS website (GitHub Pages is suitable).
2. Open the published URL in Safari while online.
3. Keep the page open while the service worker caches app files, Stockfish JS/WASM, audio, pieces and chess.js.
4. Tap Share -> Add to Home Screen -> Add.
5. Launch from the home-screen icon. After the first successful online setup, the app shell and dependencies are cached for offline use.

PWA installation requires HTTPS; opening index.html directly from Files does not enable service workers. The first setup requires internet. Use the in-app Backup feature before changing devices or clearing website data.
