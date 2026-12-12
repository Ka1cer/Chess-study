Chess Study v3.2.39 — Multiplayer room connection

Изменения v3.2.33:
- Добавлена кнопка Play Online в верхнюю панель.
- Добавлено окно Multiplayer с разделами создания комнаты и подключения по коду.
- Добавлены настройки контроля времени и выбора цвета для будущих онлайн-партий.
- Добавлены пояснения о приглашении по ссылке и состоянии подключения к серверу.
- Подключён Socket.IO к серверу Render: создание комнат, вход по коду, ссылка-приглашение и статусы игроков.\n- Передача шахматных ходов и запуск партии будут добавлены следующим этапом.
- Существующие функции доски, Stockfish, вариаций, PGN и My Games не изменялись намеренно.

Chess Study v3.2.29

Изменения v3.2.29:
- Набор №4 заменён на новый набор Flat Classic из предоставленных SVG-файлов.
- Новый набор перенумерован как №3 и доступен в настройках фигур.
- Добавлены 12 отдельных SVG-файлов: 6 белых и 6 чёрных фигур.
- Палитра редактора позиции автоматически использует выбранный набор фигур.
- Наборы №1 и №2 и четыре цветовые схемы доски сохранены.
- Доска редактора и координаты не изменялись.

Изменения v3.2.27:
- Добавлены наборы фигур №3 Minimalist, №4 Classic Outline и №5 Rounded Modern.
- Палитра редактора позиции использует выбранный набор фигур и выбранный цвет.
- Удалены настройки индивидуального выбора цветов клеток; основная доска возвращена к классической зелёной схеме.
- Доска редактора и координаты не изменялись.

Chess Study v3.2.26 — main board color presets and custom colors

Changes: added four selectable main-board color schemes and custom light/dark square color pickers. These settings affect only the main board; the position editor board and all coordinates remain unchanged.

Chess Study v3.2.25 — position editor board coordinates and theme refinements

Changes: corrected editor square colors so a1 is dark; added outside rank/file coordinates to the position editor using the same orientation behavior as the main board; restored green settings section icons in dark theme; changed castling checkboxes to green. The main board appearance and size are unchanged.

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


 Chess Study v3.2.24 — PWA, график анализа, настройки, звуки, фигуры и Stockfish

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


v3.2.22 — Position Editor (development build)
---------------------------------------------
- Added a position editor in the Tools panel.
- Add pieces by choosing a piece and clicking a square.
- Move an existing piece by selecting it on the board and choosing a destination square.
- Remove individual pieces or clear the editor board.
- Choose the side to move and configure castling rights / en passant.
- Import and export the position as FEN text.
- Apply the custom position to the main board and analyze it with Stockfish.

This is a development build. Validate custom positions before applying them; the chess rules library rejects invalid FEN positions (for example, positions without both kings).


Development build v3.2.23: position editor layout and turn-order fixes; light-theme contrast improvements; updated first piece set (black image pieces + white Unicode-style pieces).


Chess Study v3.2.24 — modal text contrast refinements, first-move label correction, and numbered piece sets (1: symbols, 2: image pieces). The image set restores image-based pieces for both colors.


v3.2.28 — Piece set cleanup and board presets
- Removed piece sets 3 (Minimalist) and 5 (Rounded Modern) from the app.
- Kept piece set 4 (Classic Outline) and filled transparent interior areas with white in both white and black pieces.
- Restored the four preset board color schemes; custom per-square color pickers are not included.
- Board color schemes affect only the main board; the position editor board remains unchanged.


v3.2.31
- Added move context-menu actions to promote a variation to the main line or demote the main line to a variation.
- Removed the “+ Вариант” toolbar button; variation management is available directly from move context menus.
- Preserves the previous main line as an alternative when promoting a variation.


v3.2.32
- Fixed line switching from any move inside a variation, not only from the first move at the branching point.
- Context-menu actions now locate the nearest branching point on the selected move path and reorder the entire continuation there.
- Preserves nested variations and the full continuation when promoting or demoting a line.


Chess Study v3.2.40 — Online Color Selection
- Added color preference for both room creator and invited player: White, Black, or Random.
- Random color is assigned by the server so both players cannot receive the same color.
- If the requested color is already taken, the server reports a conflict and the player can choose another option.
- Existing room creation, invite links, and room-code joining are preserved.
- This update prepares room setup; live move synchronization and game clocks are not included yet.
