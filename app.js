/* Chess Study — improved version

   Requires chess.js 0.10.3 and the existing HTML interface.

*/



(() => {

  "use strict";

  if (typeof Chess !== "function") {
    const board = document.getElementById("board");
    if (board) {
      board.innerHTML = '<div class="chess-load-error">Не удалось загрузить шахматный движок. Проверь подключение к интернету и перезагрузи страницу.</div>';
    }
    console.error("Chess Study: chess.js did not load.");
    return;
  }

  const $ = id => document.getElementById(id);



  // Chess piece illustrations (transparent PNGs in ./chess_pieces/).
  // Unicode symbols remain as a fallback if an image file cannot be loaded.
  const pieceNames = {
    k: "king",
    q: "queen",
    r: "rook",
    b: "bishop",
    n: "knight",
    p: "pawn"
  };
  function pieceAssetPath(color, type) {
    const colorName = color === "w" ? "white" : "black";
    const pieceName = pieceNames[type];
    const setFolders = {
      flatclassic: { folder: "set3_flatclassic", extension: "svg" }
    };
    const selectedSet = setFolders[appearanceSettings.pieceSet];
    return selectedSet
      ? `chess_pieces/${selectedSet.folder}/${colorName}_${pieceName}.${selectedSet.extension}`
      : `chess_pieces/${colorName}-${pieceName}.png`;
  }

  const glyph = {
    w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
    b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
  };



  const STORE = "chess-study-games-v1";



  let game = new Chess();
  let gameStartFen = new Chess().fen();

  let moveTree = new window.ChessStudyMoveTree();
  let activeLeaf = moveTree.root;
  let currentNode = moveTree.root;
  let history = [];
  let cursor = 0;
  let analysisViewMode = false;



  let selected = null;

  let legalTargets = [];

  let flipped = false;

  let currentId = null;

  // Shared state: commitMove is defined outside the online UI initializer.
  let onlineSocket = null;
  let onlineRoomRole = null;
  let onlineGameActive = false;
  let onlineApplyingRemoteMove = false;
  let onlineClock = { visible: false, enabled: false, whiteMs: 0, blackMs: 0, active: null, serverNow: 0, receivedAt: 0, interval: null };



  let dragFrom = null;
  let activePointerDrag = null;
  let suppressNextBoardClick = false;
  let suppressNextSquareClick = false;
  let engineLinesEnabled = true;
  let engineLinesCount = 3;
  let engineAnalysisDepth = (() => {
    try {
      const saved = Number(localStorage.getItem("chess-study-analysis-depth"));
      return Number.isFinite(saved) && saved >= 5 && saved <= 30 ? Math.round(saved) : 20;
    } catch { return 20; }
  })();
  let engineLines = [];
  let evaluationInfoDepth = 0;
  let engineLineDepths = [];

  let rightMouseFrom = null;

  let arrows = [];
  const annotationsByPosition = new Map();
  let activeAnnotationPosition = null;

  let toastTimer = null;

  let variationNumber = 1;

  // ---------- Appearance preferences ----------
  const APPEARANCE_STORE = "chess-study-appearance-v1";
  let appearanceSettings = { theme: "system", liquidGlass: false, glassStrength: 65, glassOpacity: 65, pieceAnimation: true, pieceSet: "images", soundEnabled: true, premovesEnabled: true, background: "", boardPreset: "classic", boardLightColor: "#eeeed2", boardDarkColor: "#769656" };
  let lastRenderedCursor = null;

  // ---------- Stockfish game mode ----------
  let engineWorker = null;
  let evaluationWorker = null;
  let evaluationRequestId = 0;
  let engineMode = false;
  let engineColor = "b"; // The computer plays Black by default.
  let engineThinking = false;
  let engineMoveTimer = null;
  const ENGINE_MOVE_DELAY_MS = 700;
  let engineRequest = 0;
  let engineAnalysisOnly = false;
  let lastEvaluation = 0;
  let ignoreNextBestmove = false;
  let evaluationTurn = "w";
  let engineGameEnded = false;
  let premoveQueue = [];
  let premoveFrom = null;
  let pendingPromotion = null;
  let engineClock = { enabled: false, initialMs: 0, incrementMs: 0, whiteMs: 0, blackMs: 0, active: null, lastTick: 0, interval: null };




  function readAppearanceSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(APPEARANCE_STORE) || "{}");
      appearanceSettings = { ...appearanceSettings, ...saved };
      if (["modern", "hybrid"].includes(appearanceSettings.pieceSet)) appearanceSettings.pieceSet = "images";
      if (!["symbols", "images", "flatclassic"].includes(appearanceSettings.pieceSet)) appearanceSettings.pieceSet = "images";
      if (!["classic", "wood", "blue", "graphite"].includes(appearanceSettings.boardPreset)) appearanceSettings.boardPreset = "classic";
      const boardPresets = {
        classic: ["#eeeed2", "#769656"],
        wood: ["#e8d2ad", "#9b6845"],
        blue: ["#e5edf5", "#7295bd"],
        graphite: ["#d6d6d6", "#777777"]
      };
      [appearanceSettings.boardLightColor, appearanceSettings.boardDarkColor] = boardPresets[appearanceSettings.boardPreset];
    } catch (error) { console.warn("Chess Study: could not read appearance settings", error); }
  }

  function saveAppearanceSettings() {
    try { localStorage.setItem(APPEARANCE_STORE, JSON.stringify(appearanceSettings)); return true; }
    catch (error) { console.warn("Chess Study: could not save appearance settings", error); notify("Не удалось сохранить настройки. Возможно, в хранилище недостаточно места."); return false; }
  }

  // Chess move sounds are separate files in ./audio so they can be replaced
  // without changing the application code.
  const CHESS_SOUND_FILES = {
    move: "./audio/move.mp3",
    capture: "./audio/capture.mp3",
    check: "./audio/check.mp3",
    castle: "./audio/castle.mp3",
    mate: "./audio/mate.mp3"
  };
  const chessAudio = {};
  let chessAudioUnlocked = false;

  function getChessAudio(kind) {
    if (!chessAudio[kind]) {
      const audio = new Audio(CHESS_SOUND_FILES[kind]);
      audio.preload = "auto";
      audio.volume = 0.9;
      chessAudio[kind] = audio;
    }
    return chessAudio[kind];
  }

  function playChessSound(kind) {
    if (appearanceSettings.soundEnabled === false || !CHESS_SOUND_FILES[kind]) return;
    try {
      const audio = getChessAudio(kind);
      audio.pause();
      audio.currentTime = 0;
      const playback = audio.play();
      if (playback && typeof playback.catch === "function") {
        playback.catch(error => console.debug("Chess Study: sound playback was blocked", error));
      }
    } catch (error) {
      console.debug("Chess Study: sound playback unavailable", error);
    }
  }

  function unlockChessAudio() {
    if (appearanceSettings.soundEnabled === false || chessAudioUnlocked) return;
    // Prime each HTMLAudioElement during a user gesture. This allows later
    // asynchronous Stockfish replies to play their sounds as well.
    chessAudioUnlocked = true;
    Object.keys(CHESS_SOUND_FILES).forEach(kind => {
      try {
        const audio = getChessAudio(kind);
        audio.muted = true;
        audio.currentTime = 0;
        const playback = audio.play();
        if (playback && typeof playback.then === "function") {
          playback.then(() => {
            window.setTimeout(() => {
              audio.pause();
              audio.currentTime = 0;
              audio.muted = false;
            }, 80);
          }).catch(() => { audio.muted = false; chessAudioUnlocked = false; });
        } else {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
        }
      } catch (error) {
        console.debug("Chess Study: audio could not be unlocked", error);
      }
    });
  }

  function playMoveSound(move) {
    if (!move) return;
    if (game.in_checkmate()) playChessSound("mate");
    else if (game.in_check()) playChessSound("check");
    else if (move.flags && (move.flags.includes("k") || move.flags.includes("q"))) playChessSound("castle");
    else if (move.captured) playChessSound("capture");
    else playChessSound("move");
  }

  function applyAppearanceSettings() {
    const boardPresets = {
      classic: ["#eeeed2", "#769656"],
      wood: ["#e8d2ad", "#9b6845"],
      blue: ["#e5edf5", "#7295bd"],
      graphite: ["#d6d6d6", "#777777"]
    };
    const boardColors = boardPresets[appearanceSettings.boardPreset] || boardPresets.classic;
    document.documentElement.style.setProperty("--main-board-light", boardColors[0]);
    document.documentElement.style.setProperty("--main-board-dark", boardColors[1]);
    document.querySelectorAll("[data-board-preset]").forEach(button => {
      const active = button.dataset.boardPreset === appearanceSettings.boardPreset;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const theme = ["system", "dark", "light"].includes(appearanceSettings.theme) ? appearanceSettings.theme : "system";
    const resolvedTheme = theme === "system"
      ? (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
      : theme;
    document.body.classList.toggle("light-theme", resolvedTheme === "light");
    document.body.classList.toggle("dark-theme", resolvedTheme === "dark");
    document.body.dataset.theme = theme;
    document.body.classList.toggle("liquid-glass", !!appearanceSettings.liquidGlass);
    const strength = Math.max(20, Math.min(100, Number(appearanceSettings.glassStrength ?? 65)));
    const opacity = Math.max(0, Math.min(100, Number(appearanceSettings.glassOpacity ?? 65)));
    document.body.style.setProperty("--glass-strength", String(strength));
    document.body.style.setProperty("--glass-alpha", String(0.82 - opacity * 0.0064));
    document.body.style.setProperty("--glass-blur", `${8 + strength * 0.21}px`);
    document.body.style.setProperty("--glass-highlight", String(0.04 + strength * 0.0012));
    if (appearanceSettings.background) {
      document.body.classList.add("has-custom-background");
      document.body.style.setProperty("--custom-bg-image", `url("${appearanceSettings.background}")`);
    } else {
      document.body.classList.remove("has-custom-background");
      document.body.style.removeProperty("--custom-bg-image");
    }
    const themeSelect = $("themeSelect");
    const glassToggle = $("liquidGlassToggle"), glassStrength = $("glassStrength"), glassOpacity = $("glassOpacity");
    const glassValue = $("glassStrengthValue"), opacityValue = $("glassOpacityValue"), animationToggle = $("pieceAnimationToggle");
    const premovesToggle = $("premovesToggle");
    if (premovesToggle) premovesToggle.checked = appearanceSettings.premovesEnabled !== false;
    const pieceSetSelect = $("pieceSetSelect");
    const soundToggle = $("soundToggle");
    if (themeSelect) themeSelect.value = theme;
    if (glassToggle) glassToggle.checked = !!appearanceSettings.liquidGlass;
    if (glassStrength) glassStrength.value = strength;
    if (glassValue) glassValue.textContent = `${strength}%`;
    if (glassOpacity) glassOpacity.value = opacity;
    if (opacityValue) opacityValue.textContent = `${opacity}%`;
    if (animationToggle) animationToggle.checked = appearanceSettings.pieceAnimation !== false;
    if (pieceSetSelect) pieceSetSelect.value = appearanceSettings.pieceSet || "images";
    if (soundToggle) soundToggle.checked = appearanceSettings.soundEnabled !== false;
    const bgStatus = $("backgroundStatus");
    if (bgStatus) bgStatus.textContent = appearanceSettings.background ? "Собственный фон установлен и сохранён в этом браузере." : "Поддерживаются JPG, PNG и WebP. Изображение будет сохранено в этом браузере.";
  }

  let activePieceAnimation = null;
  // One-render override for the input method that produced the next move.
  // "default" preserves normal navigation and Stockfish animation behavior.
  let nextMoveAnimationMode = "default";

  function clearPieceAnimation() {
    if (!activePieceAnimation) return;
    const active = activePieceAnimation;
    activePieceAnimation = null;
    if (active.animation) active.animation.cancel();
    if (active.ghost) active.ghost.remove();
    if (active.destination) active.destination.style.removeProperty("opacity");
  }

  // Capture the actual rendered piece before the board is rebuilt. This avoids
  // the size/position jump caused by cloning the already-rendered destination.
  function captureMoveAnimation(move) {
    if (!appearanceSettings.pieceAnimation || !move || !move.from || !move.to) return null;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    const board = $("board");
    const source = board && board.querySelector(`[data-square="${move.from}"] .piece`);
    if (!source) return null;
    const rect = source.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return { piece: source.cloneNode(true), rect };
  }

  function animatePieceMove(move, snapshot) {
    if (!snapshot || !move) return;
    const board = $("board");
    const destinationSquare = board && board.querySelector(`[data-square="${move.to}"]`);
    const destination = destinationSquare && destinationSquare.querySelector(".piece");
    if (!destination || typeof Element.prototype.animate !== "function") return;

    clearPieceAnimation();
    const targetRect = destination.getBoundingClientRect();
    const startRect = snapshot.rect;
    const dx = targetRect.left - startRect.left;
    const dy = targetRect.top - startRect.top;
    const ghost = snapshot.piece;
    ghost.classList.add("piece-animation-ghost");
    ghost.removeAttribute("draggable");
    ghost.style.left = `${startRect.left}px`;
    ghost.style.top = `${startRect.top}px`;
    ghost.style.width = `${startRect.width}px`;
    ghost.style.height = `${startRect.height}px`;
    ghost.style.margin = "0";
    ghost.style.transform = "translate3d(0,0,0)";
    document.body.appendChild(ghost);

    // The real piece is already in its final square; hide it until the moving
    // copy arrives so the user sees one continuous piece, not two.
    destination.style.setProperty("opacity", "0", "important");
    const distance = Math.hypot(dx, dy);
    const duration = Math.max(120, Math.min(220, 105 + distance * 0.16));
    const animation = ghost.animate(
      [
        { transform: "translate3d(0,0,0)", offset: 0 },
        { transform: `translate3d(${dx}px,${dy}px,0)`, offset: 1 }
      ],
      { duration, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" }
    );
    activePieceAnimation = { animation, ghost, destination };
    const cleanup = () => {
      if (activePieceAnimation && activePieceAnimation.animation === animation) activePieceAnimation = null;
      ghost.remove();
      destination.style.removeProperty("opacity");
    };
    animation.onfinish = cleanup;
    animation.oncancel = cleanup;
  }

  function compressBackgroundImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Не удалось прочитать изображение."));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error("Файл не удалось распознать как изображение."));
        image.onload = () => {
          const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.82));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- General helpers ----------



  function readGames() {

    try {

      return JSON.parse(localStorage.getItem(STORE) || "[]");

    } catch {

      return [];

    }

  }



  function writeGames(items) {

    localStorage.setItem(STORE, JSON.stringify(items));

  }



  function notify(message) {

    const toast = $("toast");



    if (!toast) {

      console.log(message);

      return;

    }



    toast.textContent = message;

    toast.classList.add("show");



    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {

      toast.classList.remove("show");

    }, 2400);

  }



  function sameMove(a, b) {

    return Boolean(a && b) &&

      a.from === b.from &&

      a.to === b.to &&

      (a.promotion || "") === (b.promotion || "");

  }



  function getActivePathNodes() {
    return moveTree.getNodePath(activeLeaf);
  }

  function setActiveLeafFromNode(node) {
    activeLeaf = moveTree.mainLeafFrom(node || moveTree.root);
    history = moveTree.getPath(activeLeaf);
  }

  function findBranchOnActivePath() {
    return moveTree.firstAlternativeOnPath(activeLeaf);
  }

    function sameMoves(a, b) {

    return a.length === b.length &&

      a.every((move, i) => sameMove(move, b[i]));

  }



  function makeId() {

    return "variation-" + Date.now() + "-" +

      Math.random().toString(36).slice(2, 8);

  }



  function squareName(file, rank) {

    return "abcdefgh"[file] + (rank + 1);

  }



  // ---------- Additional styling ----------



  function installStyles() {

    if ($("chessStudyEnhancements")) return;



    const style = document.createElement("style");

    style.id = "chessStudyEnhancements";



    style.textContent = `

      #board {
        position: relative;
        transition: none !important;
        animation: none !important;
      }



      #board .piece {

        display: inline-flex;

        align-items: center;

        justify-content: center;

        width: 100%;

        height: 100%;

        cursor: grab;

        user-select: none;

        -webkit-user-select: none;

        animation: none !important;

        transition: none !important;

      }



      #board .piece img {
        display: block;
        width: 89%;
        height: 89%;
        object-fit: contain;
        pointer-events: none;        user-select: none;
        -webkit-user-drag: none;
      }

      #board .piece:active {

        cursor: grabbing;

      }



      #board .square {

        position: relative;

        min-width: 0;

        min-height: 0;

        padding: 0;

        touch-action: manipulation;

      }



      #board .square.selected {

        box-shadow: inset 0 0 0 4px rgba(246, 220, 70, .85);

      }



      #board .square.legal::after {

        content: "";

        position: absolute;

        width: 26%;

        height: 26%;

        border-radius: 50%;

        background: rgba(20, 20, 20, .27);

        pointer-events: none;

      }



      #board .square.legal.has-piece::after {

        width: 88%;

        height: 88%;

        background: transparent;

        border: 5px solid rgba(20, 20, 20, .25);

        box-sizing: border-box;

      }



      #board .square.last-move {

        background-image: linear-gradient(

          rgba(246, 220, 70, .32),

          rgba(246, 220, 70, .32)

        );

      }

      .chess-load-error {
        grid-column: 1 / -1;
        padding: 24px 16px;
        color: #ffb5aa;
        text-align: center;
        background: #201f1c;
        border-radius: 8px;
      }
      
      #board svg.chess-arrow-layer {

        position: absolute;

        inset: 0;

        width: 100%;

        height: 100%;

        pointer-events: none;

        overflow: visible;

        z-index: 5;

      }



      .chess-variation-tools {

        display: flex;

        flex-wrap: wrap;

        gap: 8px;

        align-items: center;

        margin: 8px 0 12px;

      }



      .chess-variation-tools select,

      .chess-variation-tools button,

      .chess-rating-field input {

        border: 1px solid rgba(255,255,255,.15);

        border-radius: 7px;

        padding: 8px 10px;

        color: inherit;

        background: #302e2b;

        font: inherit;

      }



      .chess-variation-tools button {

        cursor: pointer;

      }



      .chess-variation-tools button:disabled {

        opacity: .45;

        cursor: not-allowed;

      }



      .chess-rating-fields {

        display: grid;

        grid-template-columns: 1fr 1fr;

        gap: 10px;

        margin: 10px 0;

      }



      .chess-rating-field {

        display: flex;

        flex-direction: column;

        gap: 5px;

        font-size: 12px;

      }



      .chess-rating-field input {

        box-sizing: border-box;

        width: 100%;

      }



      @media (prefers-reduced-motion: reduce) {

        #board, #board .piece {

          animation: none !important;

          transition: none !important;

        }

      }



      @media (max-width: 600px) {

        .chess-rating-fields {

          grid-template-columns: 1fr;

        }

      }

    `;



    document.head.appendChild(style);

  }



  // ---------- Ratings ----------



  function installRatingFields() {

    if (!$("whiteRatingInput") && $("whiteInput")) {

      const wrapper = document.createElement("div");

      wrapper.className = "chess-rating-fields";

      wrapper.innerHTML = `

        <label class="chess-rating-field">

          White rating (Elo)

          <input id="whiteRatingInput" type="number"

                 min="0" max="4000" step="1"

                 placeholder="e.g. 1800">

        </label>

        <label class="chess-rating-field">

          Black rating (Elo)

          <input id="blackRatingInput" type="number"

                 min="0" max="4000" step="1"

                 placeholder="e.g. 1750">

        </label>

      `;



      const notes = $("notesInput");



      if (notes && notes.parentElement) {

        notes.parentElement.insertAdjacentElement("afterend", wrapper);

      } else {

        $("blackInput").parentElement.insertAdjacentElement(

          "afterend", wrapper

        );

      }



      wrapper.querySelectorAll("input").forEach(input => {

        input.addEventListener("input", updateHeading);

      });

    }

  }



  function getRating(id) {

    const input = $(id);

    if (!input || input.value.trim() === "") return "";



    const value = Number(input.value);



    if (!Number.isFinite(value) || value < 0 || value > 4000) {

      return "";

    }



    return String(Math.round(value));

  }



  function metaFromInputs() {

    return {

      white: $("whiteInput").value.trim() || "White",

      black: $("blackInput").value.trim() || "Black",

      whiteElo: getRating("whiteRatingInput"),

      blackElo: getRating("blackRatingInput"),

      event: $("eventInput").value.trim() || "Casual game",

      date: $("dateInput").value || "",

      notes: $("notesInput").value.trim()

    };

  }



  function loadMeta(m = {}) {

    $("whiteInput").value = m.white || "White";

    $("blackInput").value = m.black || "Black";

    $("eventInput").value = m.event || "Casual game";

    $("dateInput").value = m.date || "";

    $("notesInput").value = m.notes || "";



    if ($("whiteRatingInput")) {

      $("whiteRatingInput").value = m.whiteElo || "";

    }



    if ($("blackRatingInput")) {

      $("blackRatingInput").value = m.blackElo || "";

    }



    updateHeading();

  }



  function renderPartyComments() {
    const output = $("partyCommentsText");
    const input = $("notesInput");
    if (!output || !input) return;
    const notes = input.value.trim();
    output.textContent = notes || "Комментариев пока нет.";
    output.classList.toggle("is-empty", !notes);
  }


  function updateHeading() {

    const m = metaFromInputs();
    renderPartyComments();



    if ($("whiteName")) {

      $("whiteName").textContent =

        m.white + (m.whiteElo ? " (" + m.whiteElo + ")" : "");

    }



    if ($("blackName")) {

      $("blackName").textContent =

        m.black + (m.blackElo ? " (" + m.blackElo + ")" : "");

    }



    if ($("gameTitle")) {

      $("gameTitle").textContent = m.event || "Untitled game";

    }



    if ($("gameMeta")) {

      $("gameMeta").textContent =

        `${m.white} vs ${m.black}` +

        (m.date ? " · " + m.date : "");

    }

  }



  // ---------- Position and lines ----------



  function replayPosition(n) {
    const nodes = getActivePathNodes();
    history = nodes.map(node => ({ ...node.move }));
    cursor = Math.max(0, Math.min(Number(n) || 0, nodes.length));
    currentNode = cursor ? nodes[cursor - 1] : moveTree.root;

    game = new Chess(gameStartFen);
    for (let i = 0; i < cursor; i++) {
      const move = nodes[i].move;
      const result = game.move({
        from: move.from,
        to: move.to,
        promotion: move.promotion || "q"
      });
      if (!result) {
        console.error("Could not replay move-tree node:", nodes[i]);
        break;
      }
    }
  }

  function goToMoveNode(node) {
    if (!node || !moveTree.isAncestor(moveTree.root, node)) return;
    setActiveLeafFromNode(node);
    // Keep the full selected continuation available, but show the exact node
    // the user clicked rather than jumping to the end of that continuation.
    goTo(moveTree.getNodePath(node).length);
    // In analysis mode, recalculate the graph for this selected continuation.
    if (analysisViewMode) analyzeGameGraph();
  }

  function goTo(n) {
    const previousCursor = cursor;
    replayPosition(n);
    if (cursor !== previousCursor && cursor > 0) playMoveSound(history[cursor - 1]);
    selected = null;
    legalTargets = [];
    renderAll();
    requestPositionEvaluation();
  }

    function getCurrentLineResult() {

    const temp = new Chess();


    for (const move of history) {

      temp.move({

        from: move.from,

        to: move.to,

        promotion: move.promotion || "q"

      });

    }



    if (temp.in_checkmate()) {

      return temp.turn() === "w" ? "0-1" : "1-0";

    }



    return "*";

  }



  function gameResult() {

    return getCurrentLineResult();

  }



  // ---------- Board rendering ----------



  function ensureBoardFrame() {
    const board = $("board");
    if (!board) return;
    let frame = board.parentElement && board.parentElement.classList.contains("chess-board-frame")
      ? board.parentElement : null;
    if (!frame) {
      frame = document.createElement("div");
      frame.className = "chess-board-frame";
      board.parentNode.insertBefore(frame, board);
      frame.appendChild(board);
    }
    let ranks = frame.querySelector(".chess-outside-ranks");
    let files = frame.querySelector(".chess-outside-files");
    if (!ranks) {
      ranks = document.createElement("div");
      ranks.className = "chess-outside-ranks";
      frame.insertBefore(ranks, board);
    }
    if (!files) {
      files = document.createElement("div");
      files.className = "chess-outside-files";
      frame.appendChild(files);
    }
    ranks.innerHTML = "";
    files.innerHTML = "";
    for (let row = 0; row < 8; row++) {
      const label = document.createElement("span");
      label.textContent = String(flipped ? row + 1 : 8 - row);
      ranks.appendChild(label);
    }
    for (let col = 0; col < 8; col++) {
      const label = document.createElement("span");
      label.textContent = "abcdefgh"[flipped ? 7 - col : col];
      files.appendChild(label);
    }
  }

  // Move the full player rows with the board orientation. This keeps each
  // player's avatar, name, and WHITE/BLACK tag together when the board flips.
  function updatePlayerRows() {
    const board = $("board");
    const frame = board && board.parentElement;
    const panel = frame && frame.parentElement;
    if (!board || !frame || !panel || !frame.classList.contains("chess-board-frame")) return;

    const blackRow = panel.querySelector(".black-player");
    const whiteRow = panel.querySelector(".white-player");
    if (!blackRow || !whiteRow) return;

    const topRow = flipped ? whiteRow : blackRow;
    const bottomRow = flipped ? blackRow : whiteRow;

    blackRow.classList.remove("top-player-row");
    whiteRow.classList.remove("top-player-row");
    topRow.classList.add("top-player-row");

    panel.insertBefore(topRow, frame);
    frame.insertAdjacentElement("afterend", bottomRow);
  }

  function getAnnotationPositionKey() {
    return currentNode && currentNode.id ? currentNode.id : moveTree.root.id;
  }

  function getCurrentAnnotations() {
    const key = getAnnotationPositionKey();
    if (!annotationsByPosition.has(key)) annotationsByPosition.set(key, { arrows: [], squares: {} });
    return annotationsByPosition.get(key);
  }

  function syncAnnotationsForCurrentPosition() {
    const key = getAnnotationPositionKey();
    activeAnnotationPosition = key;
    const annotations = getCurrentAnnotations();
    arrows = annotations.arrows;
  }

  function clearCurrentAnnotations() {
    const annotations = getCurrentAnnotations();
    annotations.arrows = [];
    annotations.squares = {};
    arrows = annotations.arrows;
  }

  function renderBoard() {

    const board = $("board");
    const previousCursor = lastRenderedCursor;
    const animationMode = nextMoveAnimationMode;
    nextMoveAnimationMode = "default";
    const animatedMove = animationMode !== "none" && previousCursor !== null && cursor === previousCursor + 1 ? history[cursor - 1] : null;
    clearPieceAnimation();
    const animationSnapshot = animatedMove ? captureMoveAnimation(animatedMove) : null;

    if (!board) return;

    syncAnnotationsForCurrentPosition();
    ensureBoardFrame();
    updatePlayerRows();



    board.innerHTML = "";



    const lastMove = cursor > 0 ? history[cursor - 1] : null;

    const lastSquares = lastMove ? [lastMove.from, lastMove.to] : [];



    for (let row = 0; row < 8; row++) {

      for (let col = 0; col < 8; col++) {

        const file = flipped ? 7 - col : col;

        const rank = flipped ? row : 7 - row;

        const sq = squareName(file, rank);



        const pieceAtSquare = game.get(sq);

        const square = document.createElement("button");



        square.type = "button";

        square.className = "square " +

          (((file + rank) % 2 === 0) ? "dark" : "light");



        square.dataset.square = sq;

        square.setAttribute(

          "aria-label",

          sq + (pieceAtSquare

            ? " " + pieceAtSquare.color + " " + pieceAtSquare.type

            : "")

        );



        if (lastSquares.includes(sq)) {

          square.classList.add("last-move");

        }
        const squareMark = getCurrentAnnotations().squares[sq];
        if (squareMark === "red") square.classList.add("annotation-red");
        else if (squareMark === "green") square.classList.add("annotation-green");



        if (selected === sq) {

          square.classList.add("selected");

        }



        if (legalTargets.includes(sq)) {

          square.classList.add("legal");



          if (pieceAtSquare) {

            square.classList.add("has-piece");

          }

        }



        if (pieceAtSquare) {

          const piece = document.createElement("span");

          piece.className = "piece " +

            (pieceAtSquare.color === "w" ? "white" : "black");



          const colorName = pieceAtSquare.color === "w" ? "white" : "black";
          const pieceName = pieceNames[pieceAtSquare.type];
          if (appearanceSettings.pieceSet === "symbols") {
            piece.textContent = glyph[pieceAtSquare.color][pieceAtSquare.type];
            piece.classList.add("unicode-piece");
          } else {
            const pieceImage = document.createElement("img");
            pieceImage.src = pieceAssetPath(pieceAtSquare.color, pieceAtSquare.type);
            pieceImage.alt = `${colorName} ${pieceName}`;
            pieceImage.draggable = false;
            pieceImage.setAttribute("aria-hidden", "true");
            pieceImage.addEventListener("error", () => {
              // Keep the board playable even if the asset folder is moved or renamed.
              piece.textContent = glyph[pieceAtSquare.color][pieceAtSquare.type];
            }, { once: true });
            piece.appendChild(pieceImage);
          }


          piece.draggable = false;
          piece.dataset.from = sq;
          piece.addEventListener("pointerdown", event => {
            const premoveInput = engineMode &&
              appearanceSettings.premovesEnabled !== false &&
              !engineGameEnded &&
              game.turn() === engineColor &&
              pieceAtSquare.color === (engineColor === "w" ? "b" : "w");
            if (event.button !== 0 || activePointerDrag ||
                (pieceAtSquare.color !== game.turn() && !premoveInput)) return;

            // Do not cancel or move the element on pointerdown: a normal click
            // must reach the square's click handler. Dragging starts only after
            // the pointer has moved beyond the small movement threshold.
            activePointerDrag = {
              from: sq,
              pointerId: event.pointerId,
              element: piece,
              startX: event.clientX,
              startY: event.clientY,
              dragging: false,
              premoveInput
            };
          });
          if (activePointerDrag && activePointerDrag.from === sq) piece.style.visibility = "hidden";
          square.appendChild(piece);

        }
square.addEventListener("click", event => {

          if (event.button !== 0) return;
          if (suppressNextSquareClick) { suppressNextSquareClick = false; return; }
          const annotations = getCurrentAnnotations();
          if (annotations.arrows.length || Object.keys(annotations.squares).length) {
            clearCurrentAnnotations();
            renderBoard();
          }
          onSquareClick(sq);

        });



        square.addEventListener("contextmenu", event => {

          event.preventDefault();

        });



        board.appendChild(square);

      }

    }



    renderArrows();
    if (animatedMove && animationSnapshot) animatePieceMove(animatedMove, animationSnapshot);
    lastRenderedCursor = cursor;

  }



  document.addEventListener("contextmenu", event => {
    if (!engineMode || appearanceSettings.premovesEnabled === false || game.turn() !== engineColor || engineGameEnded) return;
    event.preventDefault();
    if (premoveFrom) { premoveFrom = null; selected = null; legalTargets = []; }
    else if (premoveQueue.length) premoveQueue.pop();
    setEngineStatus(`Премувы в очереди: ${premoveQueue.length}/4`);
    renderBoard();
  });

  function executeNextPremove() {
    if (!engineMode || engineGameEnded || engineThinking || !premoveQueue.length || game.turn() === engineColor) return false;
    const next = premoveQueue.shift();
    let move = null;
    try { move = game.move({ from: next.from, to: next.to, promotion: "q" }); } catch {}
    if (!move) {
      setEngineStatus("Премув отменён: ход больше невозможен");
      if (premoveQueue.length) return executeNextPremove();
      renderBoard();
      return false;
    }
    // Record the premove exactly like a normal move.
    playMoveSound(move);
    completeEngineClockMove(move.color);
    const recorded = moveTree.addMove(currentNode, move);
    currentNode = recorded.node; setActiveLeafFromNode(currentNode);
    cursor = moveTree.getNodePath(currentNode).length;
    selected = null; legalTargets = [];
    goTo(cursor); updateEngineEndUI();
    if (!isCompletedPosition() && engineWorker && game.turn() === engineColor) {
      engineMoveTimer = setTimeout(() => { engineMoveTimer = null; requestEngineMove(); }, ENGINE_MOVE_DELAY_MS);
    }
    return true;
  }

  function finishPointerDrag(event, cancelled = false) {
    if (!activePointerDrag || (event && event.pointerId !== activePointerDrag.pointerId)) return;
    const drag = activePointerDrag;
    activePointerDrag = null;

    // A press without meaningful movement is an ordinary click. Let the
    // browser's click event reach the square handler unchanged.
    if (!drag.dragging) {
      dragFrom = null;
      return;
    }

    dragFrom = null;
    drag.element.remove();
    suppressNextSquareClick = true;
    setTimeout(() => { suppressNextSquareClick = false; }, 250);
    if (!cancelled && event) {
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const square = target && target.closest ? target.closest(".square") : null;
      const to = square && square.dataset.square;
      if (to && to !== drag.from) {
        if (engineMode && game.turn() === engineColor && appearanceSettings.premovesEnabled !== false && !engineGameEnded) {
          const draggedPiece = game.get(drag.from);
          const humanColor = engineColor === "w" ? "b" : "w";
          if (draggedPiece && draggedPiece.color === humanColor) queueEnginePremove(drag.from, to);
          else renderBoard();
        } else tryMove(drag.from, to, "drag");
      } else renderBoard();
    } else renderBoard();
  }

  document.addEventListener("pointermove", event => {
    if (!activePointerDrag || event.pointerId !== activePointerDrag.pointerId) return;
    const drag = activePointerDrag;

    if (!drag.dragging) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) < 7) return;

      drag.dragging = true;
      dragFrom = drag.from;
      selected = drag.from;
      legalTargets = drag.premoveInput
        ? []
        : game.moves({ square: drag.from, verbose: true }).map(move => move.to);

      const rect = drag.element.getBoundingClientRect();
      const floating = drag.element;
      floating.classList.add("piece-dragging");
      floating.style.position = "fixed";
      floating.style.left = `${event.clientX - rect.width / 2}px`;
      floating.style.top = `${event.clientY - rect.height / 2}px`;
      floating.style.width = `${rect.width}px`;
      floating.style.height = `${rect.height}px`;
      floating.style.margin = "0";
      floating.style.zIndex = "99999";
      floating.style.pointerEvents = "none";
      floating.style.transform = "none";
      document.body.appendChild(floating);
      renderBoard();
      floating.style.position = "fixed";
      floating.style.left = `${event.clientX - rect.width / 2}px`;
      floating.style.top = `${event.clientY - rect.height / 2}px`;
      floating.style.width = `${rect.width}px`;
      floating.style.height = `${rect.height}px`;
      floating.style.zIndex = "99999";
      floating.style.pointerEvents = "none";
      return;
    }

    event.preventDefault();
    const el = drag.element;
    el.style.left = `${event.clientX - el.offsetWidth / 2}px`;
    el.style.top = `${event.clientY - el.offsetHeight / 2}px`;
  }, { passive: false });
  document.addEventListener("pointerup", event => finishPointerDrag(event, false));
  document.addEventListener("pointercancel", event => finishPointerDrag(event, true));

  function queueEnginePremove(from, to) {
    if (!engineMode || game.turn() !== engineColor || appearanceSettings.premovesEnabled === false || engineGameEnded) return false;
    if (premoveQueue.length >= 4) { notify("Максимум 4 премува."); return false; }
    premoveQueue.push({ from, to });
    premoveFrom = null;
    selected = null;
    legalTargets = [];
    setEngineStatus(`Премувы в очереди: ${premoveQueue.length}/4`);
    renderBoard();
    return true;
  }

  function onSquareClick(sq) {
    if (engineMode && game.turn() === engineColor && appearanceSettings.premovesEnabled !== false && !engineGameEnded) {
      const pieceForPremove = game.get(sq);
      if (!premoveFrom) {
        if (pieceForPremove && pieceForPremove.color === (engineColor === "w" ? "b" : "w")) {
          premoveFrom = sq; selected = sq;
          legalTargets = game.moves({ square: sq, verbose: true }).map(move => move.to);
          renderBoard();
        }
      } else {
        if (sq === premoveFrom) { premoveFrom = null; selected = null; legalTargets = []; renderBoard(); return; }
        queueEnginePremove(premoveFrom, sq);
      }
      return;
    }

    const piece = game.get(sq);



    if (selected && legalTargets.includes(sq)) {

      tryMove(selected, sq);

      return;

    }



    if (selected === sq) {
      selected = null;
      legalTargets = [];
      renderBoard();
      return;
    }

    if (piece && piece.color === game.turn()) {

      selected = sq;

      legalTargets = game.moves({

        square: sq,

        verbose: true

      }).map(move => move.to);



      renderBoard();

    } else {

      selected = null;

      legalTargets = [];

      renderBoard();

    }

  }



  function isCompletedPosition() {
    return game.game_over() || (typeof game.in_threefold_repetition === "function" && game.in_threefold_repetition());
  }

  function updateEngineEndUI() {
    const button = $("resignBtn");
    const bar = $("evaluationBar");
    const value = $("evaluationValue");
    const ended = engineMode && isCompletedPosition();
    if (ended) { engineGameEnded = true; stopEngineClock(); }
    if (button) {
      button.hidden = !engineMode;
      button.disabled = !engineMode || engineGameEnded;
      button.setAttribute("aria-disabled", String(button.disabled));
    }
    if (bar) bar.hidden = engineMode && !engineGameEnded;
    if (value) value.hidden = engineMode && !engineGameEnded;
    if (engineMode && engineGameEnded) requestPositionEvaluation();
  }

  function resignEngineGame() {
    if (!engineMode || engineGameEnded || isCompletedPosition()) return;
    engineGameEnded = true;
    stopEngineClock();
    stopEngineSearch();
    setEngineStatus("Resigned");
    if (typeof game.turn === "function") {
      // Record resignation as PGN metadata without inventing a chess move.
      game.header("Result", game.turn() === "w" ? "0-1" : "1-0");
    }
    updateEngineEndUI();
    notify("Вы сдались. Партия завершена.");
  }

  function showPromotionChooser(from, to, inputMethod = "click") {
    pendingPromotion = { from, to, inputMethod };
    let modal = $("promotionModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "promotionModal";
      modal.className = "modal-backdrop";
      modal.innerHTML = '<div class="engine-dialog panel promotion-dialog" role="dialog" aria-modal="true" aria-labelledby="promotionTitle"><div class="section-title"><h2 id="promotionTitle">Promote pawn</h2></div><p>Choose a piece:</p><div class="promotion-options"><button data-promotion="q">♕<span>Queen</span></button><button data-promotion="r">♖<span>Rook</span></button><button data-promotion="b">♗<span>Bishop</span></button><button data-promotion="n">♘<span>Knight</span></button></div><button class="btn ghost" id="promotionCancelBtn" type="button">Cancel</button></div>';
      document.body.appendChild(modal);
      modal.querySelectorAll("[data-promotion]").forEach(button => button.addEventListener("click", () => {
        const choice = button.dataset.promotion;
        const move = pendingPromotion;
        pendingPromotion = null;
        modal.hidden = true;
        if (move) commitMove(move.from, move.to, choice, move.inputMethod);
      }));
      modal.querySelector("#promotionCancelBtn").addEventListener("click", () => { pendingPromotion = null; modal.hidden = true; });
    }
    modal.hidden = false;
  }

  function renderEvaluation(score, mate = null, mateWinner = null) {
    const valueEl = $("evaluationValue");
    const whiteEl = $("evalWhite");
    const blackEl = $("evalBlack");
    if (mate !== null) {
      const whiteMate = mateWinner ? mateWinner === "w" : mate > 0;
      if (valueEl) valueEl.textContent = `M${Math.abs(mate)}`;
      const whiteShare = whiteMate ? 0.96 : 0.04;
      if (whiteEl) whiteEl.style.height = `${whiteShare * 100}%`;
      if (blackEl) blackEl.style.height = `${(1 - whiteShare) * 100}%`;
      return;
    }
    const pawns = Math.max(-10, Math.min(10, score / 100));
    lastEvaluation = pawns;
    if (valueEl) valueEl.textContent = `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
    const whiteShare = 1 / (1 + Math.exp(-pawns * 0.55));
    if (whiteEl) whiteEl.style.height = `${whiteShare * 100}%`;
    if (blackEl) blackEl.style.height = `${(1 - whiteShare) * 100}%`;
  }

  function renderMaterial() {
    const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let white = 0, black = 0;
    game.board().flat().forEach(piece => {
      if (!piece) return;
      if (piece.color === "w") white += values[piece.type] || 0;
      else black += values[piece.type] || 0;
    });
    const diff = white - black;
    const whiteEl = $("whiteMaterial"), blackEl = $("blackMaterial");
    if (whiteEl) whiteEl.textContent = diff > 0 ? `+${diff}` : "";
    if (blackEl) blackEl.textContent = diff < 0 ? `+${Math.abs(diff)}` : "";
  }

  function updateEvaluationFromInfo(message) {
    // Ignore aspiration-window bounds: they are not final positional scores.
    if (/\b(?:lowerbound|upperbound)\b/.test(message)) return;
    const depthMatch = message.match(/\bdepth\s+(\d+)/);
    const depth = depthMatch ? Number(depthMatch[1]) : 0;
    if (depth < evaluationInfoDepth) return;
    const scoreMatch = message.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
    if (!scoreMatch) return;
    evaluationInfoDepth = depth;
    const type = scoreMatch[1];
    const raw = Number(scoreMatch[2]);
    // UCI score is expressed from the side-to-move perspective; convert to White's perspective.
    const whitePerspective = evaluationTurn === "w" ? raw : -raw;
    renderEvaluation(type === "mate" ? 0 : whitePerspective, type === "mate" ? whitePerspective : null);
  }

  function setEngineStatus(message) {
    const element = $("engineStatus");
    if (element) element.textContent = message;
  }

  function stopEngineSearch() {
    if (engineMoveTimer !== null) {
      clearTimeout(engineMoveTimer);
      engineMoveTimer = null;    }
    engineRequest++;
    if (engineWorker && (engineThinking || engineAnalysisOnly)) {
      ignoreNextBestmove = true;
      try { engineWorker.postMessage("stop"); } catch {}
    }
    engineThinking = false;
    engineAnalysisOnly = false;
  }

  function closeEngine() {
    stopEngineSearch();
    engineAnalysisOnly = false;
    ignoreNextBestmove = false;
    if (engineWorker) {
      try { engineWorker.terminate(); } catch {}
      engineWorker = null;
    }
  }

  function createEngine() {
    if (engineWorker) return true;
    ignoreNextBestmove = false;
    try {
      // This is the same single-threaded browser build tested locally.
      engineWorker = new Worker("./stockfish-19-lite-single.js");
      engineWorker.addEventListener("message", event => {
        const message = String(event.data || "").trim();
        if (!message) return;

        if (message.startsWith("info ")) {
          return; // Position evaluation is handled by the dedicated analysis worker.
        }
        if (message === "uciok") {
          engineWorker.postMessage("isready");
          return;
        }
        if (message === "readyok") {
          setEngineStatus("Ready");
          if (engineMode && game.turn() === engineColor) requestEngineMove();
          return;
        }
        if (message.startsWith("bestmove")) {
          if (engineAnalysisOnly) {
            engineAnalysisOnly = false;
            return;
          }
          if (ignoreNextBestmove) {
            ignoreNextBestmove = false;
            return;
          }
          engineThinking = false;
          if (!engineMode || game.game_over()) return;

          const uci = message.split(/\s+/)[1];
          if (!uci || uci === "(none)") {
            setEngineStatus("Game over");
            updateEngineEndUI();
            return;
          }
          const from = uci.slice(0, 2);
          const to = uci.slice(2, 4);
          const promotion = uci[4] || "q";
          const movingSide = game.turn();
          const move = game.move({ from, to, promotion });
          if (!move) {
            setEngineStatus("Engine move error");
            notify("Stockfish вернул недопустимый ход");
            return;
          }
          playMoveSound(move);
          completeEngineClockMove(movingSide);
          const recorded = moveTree.addMove(currentNode, move);
          currentNode = recorded.node;
          setActiveLeafFromNode(currentNode);
          cursor = moveTree.getNodePath(currentNode).length;
          selected = null;
          legalTargets = [];
          goTo(cursor);
          updateEngineEndUI();
          setEngineStatus(isCompletedPosition() ? "Game over" : "Your turn");
          if (!isCompletedPosition() && premoveQueue.length && appearanceSettings.premovesEnabled !== false) {
            executeNextPremove();
          }
          if (!isCompletedPosition() && engineWorker) requestEngineEvaluation();
          return;
        }
      });
      engineWorker.addEventListener("error", error => {
        console.error("Stockfish worker error:", error);
        setEngineStatus("Engine failed to load");
        engineThinking = false;
        notify("Не удалось загрузить Stockfish. Проверь наличие JS и WASM файлов.");
      });
      engineWorker.postMessage("uci");
      return true;
    } catch (error) {
      console.error("Could not start Stockfish:", error);
      setEngineStatus("Engine unavailable");
      notify("Не удалось запустить Stockfish. Проверь файлы движка рядом с index.html.");
      return false;
    }
  }

  async function copyCurrentFen() {
    const fen = game.fen();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(fen);
        } catch {
          const field = document.createElement("textarea");
          field.value = fen;
          field.setAttribute("readonly", "");
          field.style.position = "fixed";
          field.style.opacity = "0";
          document.body.appendChild(field);
          field.select();
          const copied = document.execCommand("copy");
          field.remove();
          if (!copied) throw new Error("Clipboard copy was rejected");
        }
      } else {
        const field = document.createElement("textarea");
        field.value = fen;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Clipboard copy was rejected");
      }
      notify("FEN текущей позиции скопирован");
    } catch (error) {
      console.warn("Chess Study: could not copy FEN", error);
      notify("Не удалось скопировать FEN. Попробуй разрешить доступ к буферу обмена.");
    }
  }

  function uciLineToSan(fen, pv) {
    try {
      const temp = new Chess(fen);
      const san = [];
      const tokens = String(pv || "").trim().split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(token)) break;
        const move = temp.move({ from: token.slice(0, 2), to: token.slice(2, 4), promotion: token[4] || "q" });
        if (!move) break;
        san.push(move.san);
      }
      return san.join(" ");
    } catch { return String(pv || ""); }
  }

  function renderEngineLines() {
    const list = $("engineLinesList");
    const panel = list && list.closest(".engine-lines");
    if (!list) return;
    if (panel) panel.hidden = !engineLinesEnabled;
    list.style.setProperty("--engine-line-count", String(engineLinesCount));
    if (!engineLinesEnabled) return;
    // Always render exactly the selected number of rows. Empty rows reserve
    // their space while Stockfish is still calculating the corresponding PV.
    list.innerHTML = Array.from({ length: engineLinesCount }, (_, index) => {
      const line = engineLines[index];
      return `<div class="engine-line"><span class="engine-line-number">${index + 1}.</span><span class="engine-line-moves">${line?.moves || "…"}</span><span class="engine-line-eval">${line?.eval || ""}</span></div>`;
    }).join("");
  }

  function updateEngineLineFromInfo(message, fen) {
    if (/\b(?:lowerbound|upperbound)\b/.test(message)) return;
    const multipvMatch = message.match(/\bmultipv\s+(\d+)/);
    const pvMatch = message.match(/\bpv\s+(.+)$/);
    const depthMatch = message.match(/\bdepth\s+(\d+)/);
    if (!pvMatch) return;
    const index = multipvMatch ? Math.max(1, Number(multipvMatch[1])) : 1;
    const depth = depthMatch ? Number(depthMatch[1]) : 0;
    if (depth < (engineLineDepths[index - 1] || 0)) return;
    const scoreMatch = message.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
    let evalText = "";
    if (scoreMatch) {
      const raw = Number(scoreMatch[2]) * (evaluationTurn === "w" ? 1 : -1);
      evalText = scoreMatch[1] === "mate" ? `M${Math.abs(raw)}` : `${raw >= 0 ? "+" : ""}${(raw / 100).toFixed(2)}`;
    }
    engineLineDepths[index - 1] = depth;
    engineLines[index - 1] = { moves: uciLineToSan(fen, pvMatch[1]), eval: evalText };
    renderEngineLines();
  }

  function requestPositionEvaluation() {
    // One dedicated worker analyses the currently displayed position.
    const requestId = ++evaluationRequestId;
    if (evaluationWorker) {
      try { evaluationWorker.terminate(); } catch {}
      evaluationWorker = null;
    }
    engineLines = [];
    evaluationInfoDepth = 0;
    engineLineDepths = [];
    renderEngineLines();

    if (game.in_checkmate()) {
      const winner = game.turn() === "w" ? "b" : "w";
      renderEvaluation(0, 0, winner);
      return;
    }

    evaluationTurn = game.turn();
    const fen = game.fen();
    const depth = engineAnalysisDepth;
    const multipv = engineLinesEnabled ? engineLinesCount : 1;

    try {
      const worker = new Worker("./stockfish-19-lite-single.js");
      evaluationWorker = worker;
      worker.addEventListener("message", event => {
        if (requestId !== evaluationRequestId || evaluationWorker !== worker) return;
        const message = String(event.data || "").trim();
        if (message.startsWith("info ")) {
          const pvIndex = Number(message.match(/\bmultipv\s+(\d+)/)?.[1] || 1);
          if (pvIndex === 1) updateEvaluationFromInfo(message);
          if (engineLinesEnabled) updateEngineLineFromInfo(message, fen);
          return;
        }
        if (message === "uciok") {
          worker.postMessage("setoption name MultiPV value " + multipv);
          worker.postMessage("isready");
          return;
        }
        if (message === "readyok") {
          worker.postMessage("position fen " + fen);
          worker.postMessage("go depth " + depth);
        }
      });
      worker.addEventListener("error", error => {
        if (requestId !== evaluationRequestId) return;
        console.error("Stockfish evaluation worker error:", error);
        if ($("evaluationValue")) $("evaluationValue").textContent = "—";
      });
      worker.postMessage("uci");
    } catch (error) {
      console.error("Could not start Stockfish evaluation worker:", error);
      if ($("evaluationValue")) $("evaluationValue").textContent = "—";
    }
  }


  // ---------- Game evaluation graph ----------
  let graphWorker = null;
  let graphRequestId = 0;

  function ensureEvaluationGraph() {
    let panel = $("evaluationGraph");
    if (panel) return panel;
    panel = document.createElement("section");
    panel.id = "evaluationGraph";
    panel.className = "evaluation-graph panel";
    panel.hidden = true;
    panel.innerHTML = `
      <div class="evaluation-graph-heading"><strong>Перевес по ходам</strong><span id="graphStatus">Подготовка анализа…</span></div>
      <canvas id="evaluationGraphCanvas" height="150" aria-label="График оценки позиции по ходам"></canvas>
      <div class="evaluation-graph-legend"><span>Белые: +</span><span>Чёрные: −</span></div>`;
    const movesPanel = document.querySelector(".moves-panel");
    if (movesPanel) movesPanel.insertAdjacentElement("afterend", panel);
    return panel;
  }

  function drawEvaluationGraph(values) {
    const canvas = $("evaluationGraphCanvas");
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(280, Math.round(rect.width || 320));
    const height = 190;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pad = { l: 38, r: 12, t: 12, b: 25 };
    const plotW = width - pad.l - pad.r;
    const plotH = height - pad.t - pad.b;
    const max = Math.max(2, ...values.map(v => Math.abs(v.score)));
    const bound = Math.min(12, Math.ceil(max / 2) * 2);
    const y = score => pad.t + (bound - score) / (bound * 2) * plotH;
    const zeroY = y(0);

    ctx.fillStyle = "#343434";
    ctx.fillRect(pad.l, pad.t, plotW, plotH);

    ctx.font = "10px sans-serif";
    ctx.textBaseline = "middle";
    [-bound, 0, bound].forEach(v => {
      const yy = y(v);
      ctx.beginPath();
      ctx.setLineDash(v === 0 ? [6, 5] : []);
      ctx.strokeStyle = v === 0 ? "rgba(235,235,235,.48)" : "rgba(220,220,220,.14)";
      ctx.lineWidth = 1;
      ctx.moveTo(pad.l, yy);
      ctx.lineTo(width - pad.r, yy);
      ctx.stroke();
      ctx.fillStyle = "rgba(220,220,220,.72)";
      ctx.fillText(v > 0 ? `+${v}` : `${v}`, 3, yy);
    });
    ctx.setLineDash([]);

    if (values.length) {
      const points = values.map((v, i) => ({
        x: pad.l + (values.length === 1 ? plotW / 2 : i / (values.length - 1) * plotW),
        y: y(v.score),
        score: v.score
      }));

      // White area for White's advantage, black area for Black's advantage.
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const segments = [{ x: a.x, y: a.y, score: a.score }, { x: b.x, y: b.y, score: b.score }];
        if ((a.score < 0 && b.score > 0) || (a.score > 0 && b.score < 0)) {
          const t = a.score / (a.score - b.score);
          segments.splice(1, 0, { x: a.x + (b.x - a.x) * t, y: zeroY, score: 0 });
        }
        for (let j = 0; j < segments.length - 1; j++) {
          const p1 = segments[j], p2 = segments[j + 1];
          const midScore = (p1.score + p2.score) / 2;
          ctx.beginPath();
          ctx.moveTo(p1.x, zeroY);
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p2.x, zeroY);
          ctx.closePath();
          ctx.fillStyle = midScore >= 0 ? "rgba(255,255,255,.92)" : "rgba(8,8,8,.96)";
          ctx.fill();
        }
      }

      ctx.beginPath();
      points.forEach((point, i) => {
        if (!i) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.strokeStyle = "#8bcf75";
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();

      points.forEach((point, i) => {
        ctx.beginPath();
        ctx.arc(point.x, point.y, i === cursor ? 4 : 2.2, 0, Math.PI * 2);
        ctx.fillStyle = i === cursor ? "#f4d35e" : "#8bcf75";
        ctx.fill();
      });
    }

    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgba(220,220,220,.72)";
    ctx.font = "10px sans-serif";
    ctx.fillText("Начало", pad.l, height - 5);
    ctx.fillText("Ходы", width - pad.r - 25, height - 5);
  }

  function analyzeGameGraph() {
    const panel = ensureEvaluationGraph();
    panel.hidden = false;
    const status = $("graphStatus");
    if (graphWorker) { try { graphWorker.terminate(); } catch {} graphWorker = null; }
    const request = ++graphRequestId;
    const moves = history.slice();
    const positions = [];
    const replay = new Chess();
    positions.push({ fen: replay.fen(), turn: replay.turn() });
    for (const move of moves) {
      replay.move({ from: move.from, to: move.to, promotion: move.promotion || "q" });
      positions.push({ fen: replay.fen(), turn: replay.turn(), mate: replay.in_checkmate() });
    }
    if (!moves.length) { status.textContent = "В партии пока нет ходов"; drawEvaluationGraph([{score:0}]); return; }
    const depth = 8;
    const results = [];
    let index = 0, waitingReady = false;
    try {
      const worker = new Worker("./stockfish-19-lite-single.js");
      graphWorker = worker;
      worker.addEventListener("message", e => {
        if (request !== graphRequestId || graphWorker !== worker) return;
        const msg = String(e.data || "").trim();
        if (msg === "uciok") { worker.postMessage("isready"); return; }
        if (msg === "readyok") { evaluateNext(); return; }
        if (msg.startsWith("info ")) {
          const score = msg.match(/\bscore (cp|mate) (-?\d+)/);
          if (score) {
            const raw = Number(score[2]);
            const cp = score[1] === "mate" ? (raw > 0 ? 10 : -10) : raw / 100;
            const whiteScore = positions[index].turn === "w" ? cp : -cp;
            results[index] = { score: Math.max(-12, Math.min(12, whiteScore)) };
          }
          return;
        }
        if (msg.startsWith("bestmove")) {
          if (!results[index]) results[index] = { score: 0 };
          index++;
          if (index < positions.length) evaluateNext();
          else {
            status.textContent = `${results.length} позиций · глубина ${depth}`;
            drawEvaluationGraph(results);
            try { worker.terminate(); } catch {}
            graphWorker = null;
          }
        }
      });
      worker.addEventListener("error", () => {
        if (request === graphRequestId) status.textContent = "Ошибка запуска Stockfish";
      });
      function evaluateNext() {
        if (request !== graphRequestId || index >= positions.length) return;
        if (positions[index].mate) {
          results[index] = { score: positions[index].turn === "w" ? -10 : 10 };
          index++;
          if (index < positions.length) evaluateNext();
          else { status.textContent = `${results.length} позиций`; drawEvaluationGraph(results); worker.terminate(); graphWorker = null; }
          return;
        }
        status.textContent = `Анализ ${index+1}/${positions.length}…`;
        worker.postMessage("position fen " + positions[index].fen);
        worker.postMessage("go depth " + depth);
      }
      worker.postMessage("uci");
    } catch (err) { status.textContent = "Не удалось запустить Stockfish"; }
  }

  function requestEngineEvaluation() {
    // Kept as a compatibility wrapper for existing call sites.
    requestPositionEvaluation();
  }

  function requestEngineMove() {
    if (!engineMode || !engineWorker || engineThinking || game.game_over()) return;
    if (game.turn() !== engineColor) return;

    if (engineAnalysisOnly) {
      ignoreNextBestmove = true;
      engineAnalysisOnly = false;
      try { engineWorker.postMessage("stop"); } catch {}
    }
    engineThinking = true;
    evaluationTurn = game.turn();
    const request = ++engineRequest;
    setEngineStatus("Stockfish is thinking…");
    engineWorker.postMessage("position fen " + game.fen());
    engineWorker.postMessage("go depth " + Number($("engineDepth").value || 10));
  }

  function formatClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  function renderOnlineClocks() {
    const white = $("whiteClock");
    const black = $("blackClock");
    if (!white || !black) return;
    white.hidden = black.hidden = !onlineClock.visible || !onlineClock.enabled;
    if (!onlineClock.visible || !onlineClock.enabled) return;
    const elapsed = onlineClock.active ? Math.max(0, Date.now() - onlineClock.receivedAt) : 0;
    const whiteMs = Math.max(0, onlineClock.whiteMs - (onlineClock.active === "white" ? elapsed : 0));
    const blackMs = Math.max(0, onlineClock.blackMs - (onlineClock.active === "black" ? elapsed : 0));
    white.textContent = formatClock(whiteMs);
    black.textContent = formatClock(blackMs);
    white.classList.toggle("low-time", whiteMs <= 10000);
    black.classList.toggle("low-time", blackMs <= 10000);
    white.classList.toggle("active-clock", onlineClock.active === "white");
    black.classList.toggle("active-clock", onlineClock.active === "black");
    white.setAttribute("aria-label", `White ${white.textContent}`);
    black.setAttribute("aria-label", `Black ${black.textContent}`);
  }

  function setOnlineClock(snapshot) {
    if (!snapshot || typeof snapshot.whiteMs !== "number" || typeof snapshot.blackMs !== "number") return;
    onlineClock.visible = true;
    onlineClock.enabled = true;
    onlineClock.whiteMs = Math.max(0, snapshot.whiteMs);
    onlineClock.blackMs = Math.max(0, snapshot.blackMs);
    onlineClock.active = snapshot.active || null;
    onlineClock.serverNow = Number(snapshot.serverNow) || Date.now();
    onlineClock.receivedAt = Date.now();
    if (onlineClock.interval === null) onlineClock.interval = setInterval(renderOnlineClocks, 100);
    renderOnlineClocks();
  }

  function stopOnlineClock(hide = false) {
    onlineClock.active = null;
    if (hide) {
      onlineClock.visible = false;
      onlineClock.enabled = false;
      if (onlineClock.interval !== null) clearInterval(onlineClock.interval);
      onlineClock.interval = null;
      const white = $("whiteClock"), black = $("blackClock");
      if (white && black) {
        white.hidden = black.hidden = true;
        white.classList.remove("active-clock", "low-time");
        black.classList.remove("active-clock", "low-time");
      }
    } else renderOnlineClocks();
  }

  function renderEngineClocks() {
    if (onlineClock.visible) { renderOnlineClocks(); return; }
    const white = $("whiteClock");
    const black = $("blackClock");
    if (!white || !black) return;
    white.hidden = black.hidden = !engineMode || !engineClock.enabled;
    if (!engineClock.enabled) return;
    white.textContent = formatClock(engineClock.whiteMs);
    black.textContent = formatClock(engineClock.blackMs);
    white.classList.toggle("low-time", engineClock.whiteMs <= 10000);
    black.classList.toggle("low-time", engineClock.blackMs <= 10000);
    white.setAttribute("aria-label", `White ${white.textContent}`);
    black.setAttribute("aria-label", `Black ${black.textContent}`);
  }

  function stopEngineClock() {
    if (engineClock.interval !== null) clearInterval(engineClock.interval);
    engineClock.interval = null;
    engineClock.active = null;
    engineClock.lastTick = 0;
  }

  function tickEngineClock() {
    if (!engineClock.enabled || !engineClock.active || engineGameEnded) return;
    const now = Date.now();
    const elapsed = Math.max(0, now - engineClock.lastTick);
    engineClock.lastTick = now;
    const key = engineClock.active === "w" ? "whiteMs" : "blackMs";
    engineClock[key] = Math.max(0, engineClock[key] - elapsed);
    renderEngineClocks();
    if (engineClock[key] <= 0) {
      const flaggedSide = engineClock.active;
      stopEngineClock();
      engineGameEnded = true;
      stopEngineSearch();
      const winner = flaggedSide === "w" ? "Black" : "White";
      setEngineStatus(`${winner} wins on time`);
      if (typeof game.header === "function") game.header("Result", winner === "White" ? "1-0" : "0-1");
      updateEngineEndUI();
      notify(`${winner} wins on time.`);
    }
  }

  function startEngineClock() {
    stopEngineClock();
    const minutes = Number($("engineBaseTime")?.value || 0);
    engineClock.enabled = minutes > 0;
    engineClock.initialMs = minutes * 60000;
    engineClock.incrementMs = Number($("engineIncrement")?.value || 0) * 1000;
    engineClock.whiteMs = engineClock.blackMs = engineClock.initialMs;
    if (engineClock.enabled) {
      engineClock.active = game.turn();
      engineClock.lastTick = Date.now();
      engineClock.interval = setInterval(tickEngineClock, 100);
    }
    renderEngineClocks();
  }

  function completeEngineClockMove(mover) {
    if (!engineClock.enabled || engineGameEnded) return;
    const key = mover === "w" ? "whiteMs" : "blackMs";
    engineClock[key] += engineClock.incrementMs;
    if (isCompletedPosition()) {
      stopEngineClock();
    } else {
      engineClock.active = game.turn();
      engineClock.lastTick = Date.now();
    }
    renderEngineClocks();
  }

  function startEngineGame() {
    closeEngine();
    stopOnlineClock(true);
    engineMode = true;
    engineGameEnded = false;
    engineColor = $("engineSide").value === "w" ? "b" : "w";
    flipped = engineColor === "w";
    resetGame();

    const humanName = "You";
    loadMeta({
      white: engineColor === "w" ? "Stockfish" : humanName,
      black: engineColor === "b" ? "Stockfish" : humanName,
      event: "Game vs Stockfish",
      date: new Date().toISOString().slice(0, 10),
      notes: ""
    });
    renderAll();
    updateEngineEndUI();
    setEngineStatus("Loading Stockfish…");
    $("engineUndoBtn").disabled = false;
    startEngineClock();

    if (!createEngine()) {
      stopEngineClock();
      engineMode = false;
      $("engineUndoBtn").disabled = true;
      return;
    }
    // The worker's readyok response starts the engine if it has the first move.
    if (game.turn() !== engineColor) setEngineStatus("Your turn");
  }

  function undoEngineTurn() {
    if (!engineMode) return;
    const wasThinking = engineThinking;
    if (wasThinking) closeEngine();
    else stopEngineSearch();

    // Remove the player's move and the engine's reply as one complete turn.
    const target = Math.max(0, cursor - 2);
    goTo(target);
    if (engineClock.enabled) { engineClock.active = game.turn(); engineClock.lastTick = Date.now(); }

    if (wasThinking && createEngine()) {
      setEngineStatus("Loading Stockfish…");
    } else if (game.turn() === engineColor) {
      requestEngineMove();
    } else {
      setEngineStatus("Your turn");
    }
  }

  function tryMove(from, to, inputMethod = "click") {
    if (engineMode && (engineGameEnded || isCompletedPosition() || engineThinking || game.turn() === engineColor || cursor !== history.length)) return;
    const movingPiece = game.get(from);
    if (movingPiece && movingPiece.type === "p" && (to[1] === "1" || to[1] === "8")) {
      showPromotionChooser(from, to, inputMethod);
      return;
    }
    commitMove(from, to, "q", inputMethod);
  }

  function commitMove(from, to, promotion, inputMethod = "click") {
    if (onlineGameActive && !onlineApplyingRemoteMove) {
      const expectedColor = onlineRoomRole === "white" ? "w" : "b";
      if (game.turn() !== expectedColor) {
        notify("Сейчас ход соперника.");
        return;
      }
      if (!onlineSocket?.connected) {
        notify("Нет соединения с сервером. Ход не отправлен.");
        return;
      }
      onlineSocket.emit("room:move", { from, to, promotion });
      return;
    }
    if (engineMode && (engineGameEnded || isCompletedPosition() || engineThinking || game.turn() === engineColor || cursor !== history.length)) return;

    nextMoveAnimationMode = inputMethod === "drag" ? "none" : "default";

    if (cursor < history.length && sameMove(history[cursor], { from, to, promotion })) {
      goTo(cursor + 1);
      return;
    }

    const parentNode = currentNode;
    const movingSide = game.turn();
    let move;
    try {
      move = game.move({ from, to, promotion });
    } catch {
      move = null;
    }

    if (!move) {
      selected = null;
      legalTargets = [];
      renderBoard();
      notify("Недопустимый ход");
      return;
    }

    playMoveSound(move);
    if (engineMode) completeEngineClockMove(movingSide);
    const recorded = moveTree.addMove(parentNode, move);
    currentNode = recorded.node;
    setActiveLeafFromNode(currentNode);
    cursor = moveTree.getNodePath(currentNode).length;
    selected = null;
    legalTargets = [];

    goTo(cursor);
    updateEngineEndUI();
    if (engineMode && !isCompletedPosition() && engineWorker && game.turn() === engineColor) {
      if (engineMoveTimer !== null) clearTimeout(engineMoveTimer);
      setEngineStatus("Stockfish is preparing…");
      engineMoveTimer = setTimeout(() => {
        engineMoveTimer = null;
        requestEngineMove();
      }, ENGINE_MOVE_DELAY_MS);
    }
  }

    // ---------- Arrows with the right mouse button ----------



  function squareAtPoint(x, y) {

    const element = document.elementFromPoint(x, y);

    const square = element && element.closest

      ? element.closest("#board [data-square]")

      : null;



    return square ? square.dataset.square : null;

  }



  function installArrowControls() {

    const board = $("board");

    if (!board) return;



    board.addEventListener("contextmenu", event => {

      event.preventDefault();

    });


    board.addEventListener("mousedown", event => {

      if (event.button !== 2) return;



      event.preventDefault();

      rightMouseFrom = squareAtPoint(event.clientX, event.clientY);

    });



    document.addEventListener("mouseup", event => {

      if (event.button !== 2 || !rightMouseFrom) return;



      const from = rightMouseFrom;

      const to = squareAtPoint(event.clientX, event.clientY);



      rightMouseFrom = null;



      if (!to) return;



      const annotations = getCurrentAnnotations();
      if (from === to) {
        const current = annotations.squares[from];
        if (!current) annotations.squares[from] = "red";
        else if (current === "red") annotations.squares[from] = "green";
        else delete annotations.squares[from];
        renderBoard();
      } else {
        const color = event.shiftKey ? "#e85a5a" : "#83c64c";
        const idx = annotations.arrows.findIndex(arrow =>
          arrow.from === from && arrow.to === to && arrow.color === color
        );
        if (idx >= 0) annotations.arrows.splice(idx, 1);
        else annotations.arrows.push({ from, to, color });
        arrows = annotations.arrows;
        renderArrows();
      }

    });

  }



  function renderArrows() {

    const board = $("board");

    if (!board) return;



    const previous = board.querySelector(".chess-arrow-layer");

    if (previous) previous.remove();



    if (!arrows.length) return;



    const svgNS = "http://www.w3.org/2000/svg";

    const svg = document.createElementNS(svgNS, "svg");

    svg.classList.add("chess-arrow-layer");

    svg.setAttribute("viewBox", "0 0 1000 1000");

    svg.setAttribute("preserveAspectRatio", "none");



    const defs = document.createElementNS(svgNS, "defs");



    const colors = [...new Set(arrows.map(arrow => arrow.color))];



    colors.forEach((color, i) => {

      const marker = document.createElementNS(svgNS, "marker");

      marker.setAttribute("id", "chessArrowHead" + i);
      marker.setAttribute("markerWidth", "42");

      marker.setAttribute("markerHeight", "42");

      marker.setAttribute("viewBox", "0 0 6 6");

      marker.setAttribute("refX", "5");

      marker.setAttribute("refY", "3");

      marker.setAttribute("orient", "auto");

      marker.setAttribute("markerUnits", "userSpaceOnUse");



      const polygon = document.createElementNS(svgNS, "polygon");

      polygon.setAttribute("points", "0 0, 6 3, 0 6");

      polygon.setAttribute("fill", color);



      marker.appendChild(polygon);

      defs.appendChild(marker);

    });



    svg.appendChild(defs);



    const boardRect = board.getBoundingClientRect();



    function centerOf(squareNameValue) {

      const square = board.querySelector(

        `[data-square="${squareNameValue}"]`

      );



      if (!square) return null;



      const rect = square.getBoundingClientRect();



      return {

        x: ((rect.left + rect.width / 2 - boardRect.left) /

          boardRect.width) * 1000,

        y: ((rect.top + rect.height / 2 - boardRect.top) /

          boardRect.height) * 1000

      };

    }



    arrows.forEach(arrow => {

      const a = centerOf(arrow.from);

      const b = centerOf(arrow.to);

      if (!a || !b) return;



      const colorIndex = colors.indexOf(arrow.color);



      const line = document.createElementNS(svgNS, "line");

      line.setAttribute("x1", a.x);

      line.setAttribute("y1", a.y);

      line.setAttribute("x2", b.x);

      line.setAttribute("y2", b.y);

      line.setAttribute("stroke", arrow.color);

      line.setAttribute("stroke-width", "9");

      line.setAttribute("stroke-linecap", "round");

      line.setAttribute("opacity", ".85");

      line.setAttribute(

        "marker-end",

        "url(#chessArrowHead" + colorIndex + ")"

      );



      svg.appendChild(line);

    });



    board.appendChild(svg);

  }





  // ---------- Move list and variations ----------



  function renderMoves() {
    const list = $("moveList");
    if (!list) return;

    let tools = $("variationTools");
    if (!tools) {
      tools = document.createElement("div");
      tools.id = "variationTools";
      tools.className = "chess-variation-tools";
      list.parentElement.insertBefore(tools, list);
    }
    tools.innerHTML = "";

    const deleteMoveNode = node => {
      if (!node || node === moveTree.root || !node.parent) return;
      const parent = node.parent;
      const parentPly = moveTree.getNodePath(parent).length;
      // Remove this move and its continuation; sibling variations remain intact.
      moveTree.removeBranch(node);
      setActiveLeafFromNode(parent);
      clearCurrentAnnotations();
      goTo(parentPly);
      notify("Ход и его продолжение удалены; альтернативные варианты сохранены");
    };

    const openMoveContextMenu = (node, event) => {
      const existing = document.querySelector(".move-context-menu");
      if (existing) existing.remove();
      const menu = document.createElement("div");
      menu.className = "move-context-menu";
      menu.setAttribute("role", "menu");
      menu.style.left = Math.max(8, Math.min(event.clientX, window.innerWidth - 210)) + "px";
      menu.style.top = Math.max(8, Math.min(event.clientY, window.innerHeight - 190)) + "px";

      const branchNode = moveTree.branchPointForNode(node);
      const siblings = branchNode && branchNode.parent ? branchNode.parent.children : [];
      const branchIndex = siblings.indexOf(branchNode);
      const canMakeVariation = Boolean(branchNode && branchIndex === 0 && siblings.length > 1);
      const canMakeMain = Boolean(branchNode && branchIndex > 0);

      const makeVariation = document.createElement("button");
      makeVariation.type = "button";
      makeVariation.textContent = "Сделать вариантом";
      makeVariation.disabled = !canMakeVariation;
      makeVariation.title = canMakeVariation
        ? "Переместить эту линию в альтернативные варианты"
        : "Нужна другая линия в этой позиции";
      makeVariation.addEventListener("click", () => {
        menu.remove();
        if (!canMakeVariation || !moveTree.demoteToVariation(branchNode)) return;
        setActiveLeafFromNode(node);
        goTo(moveTree.getNodePath(node).length);
        notify("Линия перемещена в варианты");
      });

      const makeMain = document.createElement("button");
      makeMain.type = "button";
      makeMain.textContent = "Сделать главной линией";
      makeMain.disabled = !canMakeMain;
      makeMain.title = "Сделать эту линию основной, сохранив прежнюю главную линию как вариант";
      makeMain.addEventListener("click", () => {
        menu.remove();
        if (!canMakeMain || !moveTree.promoteToMain(branchNode)) return;
        setActiveLeafFromNode(node);
        goTo(moveTree.getNodePath(node).length);
        notify("Вариант стал главной линией");
      });

      const separator = document.createElement("div");
      separator.className = "move-context-separator";
      separator.setAttribute("aria-hidden", "true");

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Удалить ход";
      remove.addEventListener("click", () => { menu.remove(); deleteMoveNode(node); });

      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "move-context-cancel";
      cancel.textContent = "Отмена";
      cancel.addEventListener("click", () => menu.remove());

      menu.append(makeVariation, makeMain, separator, remove, cancel);
      document.body.appendChild(menu);
      const close = e => {
        if (!menu.contains(e.target)) {
          menu.remove();
          document.removeEventListener("pointerdown", close, true);
        }
      };
      document.addEventListener("pointerdown", close, true);
      makeVariation.focus();
    };

    const branch = findBranchOnActivePath();
    const promoteButton = document.createElement("button");
    promoteButton.type = "button";
    promoteButton.textContent = "Сделать основным";
    promoteButton.disabled = !branch;
    promoteButton.title = "Переместить выбранный вариант на первое место";
    promoteButton.addEventListener("click", () => {
      const selectedBranch = findBranchOnActivePath();
      if (!selectedBranch || !moveTree.promoteToMain(selectedBranch)) return;
      setActiveLeafFromNode(selectedBranch);
      goTo(cursor);
      notify("Вариант стал основным");
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "Удалить вариант";
    deleteButton.disabled = !branch;
    deleteButton.addEventListener("click", () => {
      const selectedBranch = findBranchOnActivePath();
      if (!selectedBranch) {
        notify("Выберите вариант, который нужно удалить");
        return;
      }
      const parent = selectedBranch.parent;
      const parentPly = moveTree.getNodePath(parent).length;
      moveTree.removeBranch(selectedBranch);
      setActiveLeafFromNode(parent);
      clearCurrentAnnotations();
      goTo(parentPly);
      notify("Вариант удалён");
    });

    const viewToggle = document.createElement("button");
    viewToggle.type = "button";
    viewToggle.className = "move-view-toggle";
    viewToggle.textContent = analysisViewMode ? "Обычные ходы" : "Дерево ходов";
    viewToggle.setAttribute("aria-pressed", String(analysisViewMode));
    viewToggle.addEventListener("click", () => {
      analysisViewMode = !analysisViewMode;
      renderMoves();
    });
    tools.append(promoteButton, deleteButton, viewToggle);
    list.innerHTML = "";
    list.classList.add("move-tree-list");

    if (analysisViewMode) {
      if (!moveTree.root.children.length) {
        list.innerHTML = '<div class="empty">В партии пока нет ходов.</div>';
        return;
      }

      const treeRoot = document.createElement("div");
      treeRoot.className = "analysis-tree";

      function appendTreeMove(container, node, ply) {
        const token = document.createElement("button");
        token.type = "button";
        token.className = "analysis-tree-move";
        token.classList.toggle("active", currentNode === node);
        token.dataset.nodeId = node.id;
        const moveNo = Math.floor((ply - 1) / 2) + 1;
        const prefix = node.move.color === "w" ? moveNo + "." : (ply === 1 ? moveNo + "..." : "");
        token.textContent = (prefix ? prefix + " " : "") + node.move.san;
        token.setAttribute("aria-label", "Ход " + node.move.san);
        token.addEventListener("click", () => goToMoveNode(node));
        token.addEventListener("contextmenu", event => {
          event.preventDefault();
          openMoveContextMenu(node, event);
        });
        token.title = "Левый клик — перейти к ходу; правый клик — действия с ходом";
        container.appendChild(token);
      }

      function renderTreeLine(parent, ply, line) {
        if (!parent.children.length) return;
        const main = parent.children[0];
        appendTreeMove(line, main, ply);

        // Side branches are shown as separate indented lines attached to
        // the position before the main continuation.
        for (let i = 1; i < parent.children.length; i++) {
          const variation = parent.children[i];
          const branch = document.createElement("div");
          branch.className = "analysis-tree-variation";
          const label = document.createElement("span");
          label.className = "analysis-tree-branch-label";
          label.textContent = "Вариант";
          branch.appendChild(label);
          appendTreeMove(branch, variation, ply);
          renderTreeLine(variation, ply + 1, branch);
          line.appendChild(branch);
        }

        renderTreeLine(main, ply + 1, line);
      }

      const mainLine = document.createElement("div");
      mainLine.className = "analysis-tree-line";
      renderTreeLine(moveTree.root, 1, mainLine);
      treeRoot.appendChild(mainLine);
      list.appendChild(treeRoot);
      const active = list.querySelector(".analysis-tree-move.active");
      if (active) active.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }

    if (!moveTree.root.children.length) {
      list.innerHTML = '<div class="empty">Moves will appear here.</div>';
      return;
    }

    const fragment = document.createDocumentFragment();

    function appendMove(target, node, ply, forceNumber) {
      const move = node.move;
      const number = Math.floor((ply - 1) / 2) + 1;
      if (move.color === "w") target.appendChild(document.createTextNode(number + ". "));
      else if (forceNumber) target.appendChild(document.createTextNode(number + "... "));

      const button = document.createElement("button");
      button.type = "button";
      button.className = "move-cell move-tree-cell";
      button.textContent = move.san;
      button.dataset.nodeId = node.id;
      button.classList.toggle("active", currentNode === node);
      button.setAttribute("aria-label", "Ход " + move.san);
      button.addEventListener("click", () => goToMoveNode(node));
      button.addEventListener("contextmenu", event => {
        event.preventDefault();
        openMoveContextMenu(node, event);
      });
      button.title = "Левый клик — перейти к ходу; правый клик — действия с ходом";
      target.appendChild(button);
    }

    function renderSequence(parent, ply, target) {
      if (!parent.children.length) return;
      const main = parent.children[0];
      const alternatives = parent.children.slice(1);

      appendMove(target, main, ply, false);

      alternatives.forEach(alternative => {
        target.appendChild(document.createTextNode(" "));
        const group = document.createElement("span");
        group.className = "move-variation";
        group.appendChild(document.createTextNode("("));
        appendMove(group, alternative, ply, true);
        if (alternative.children.length) {
          group.appendChild(document.createTextNode(" "));
          renderSequence(alternative, ply + 1, group);
        }
        group.appendChild(document.createTextNode(")"));
        target.appendChild(group);
      });

      if (main.children.length) {
        target.appendChild(document.createTextNode(" "));
        renderSequence(main, ply + 1, target);
      }
    }

    renderSequence(moveTree.root, 1, fragment);
    list.appendChild(fragment);

    const active = list.querySelector(".move-tree-cell.active");
    if (active) {
      const activeTop = active.offsetTop - list.offsetTop;
      const activeBottom = activeTop + active.offsetHeight;
      if (activeTop < list.scrollTop) list.scrollTop = activeTop;
      else if (activeBottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = activeBottom - list.clientHeight;
      }
    }
  }

    // ---------- Status and navigation ----------



  function renderStatus() {

    let text = game.turn() === "w"

      ? "White to move"

      : "Black to move";



    if (game.in_checkmate()) {

      text = "Checkmate — " +

        (game.turn() === "w" ? "Black" : "White") + " wins";

    } else if (game.in_stalemate()) {

      text = "Draw — stalemate";

    } else if (typeof game.in_threefold_repetition === "function" && game.in_threefold_repetition()) {

      text = "Draw — threefold repetition";

    } else if (game.in_draw()) {

      text = "Draw position";

    } else if (game.in_check()) {

      text += " · Check";

    }



    if ($("status")) $("status").textContent = text;



    if ($("moveCounter")) {

      $("moveCounter").textContent = cursor === 0
        ? "Start position"

        : `Move ${Math.ceil(cursor / 2)} of ${Math.ceil(history.length / 2)}`;

    }



    if ($("backBtn")) $("backBtn").disabled = cursor === 0;

    if ($("firstBtn")) $("firstBtn").disabled = cursor === 0;



    if ($("forwardBtn")) {

      $("forwardBtn").disabled = cursor === history.length;

    }



    if ($("lastBtn")) {

      $("lastBtn").disabled = cursor === history.length;

    }

  }



  function renderAll() {

    renderBoard();

    renderMoves();

    renderStatus();

    renderMaterial();

    updateHeading();

  }



  function installKeyboardNavigation() {

    document.addEventListener("keydown", event => {

      const target = event.target;



      if (

        target &&

        (

          target.matches("input, textarea, select") ||

          target.isContentEditable

        )

      ) {

        return;

      }



      if (event.altKey || event.ctrlKey || event.metaKey) return;



      switch (event.key) {

        case "ArrowLeft":

          event.preventDefault();

          goTo(cursor - 1);

          break;



        case "ArrowRight":

          event.preventDefault();

          goTo(cursor + 1);

          break;



        case "ArrowUp":

          event.preventDefault();

          goTo(0);

          break;



        case "ArrowDown":

          event.preventDefault();

          goTo(history.length);

          break;

      }

    });

  }



  // ---------- PGN ----------



  function buildPgn() {
    const m = metaFromInputs();
    const date = m.date ? m.date.replaceAll("-", ".") : "????.??.??";
    const headers = [
      ["Event", m.event], ["Site", "?"], ["Date", date], ["Round", "?"],
      ["White", m.white], ["Black", m.black], ["Result", gameResult()]
    ];
    if (m.whiteElo) headers.push(["WhiteElo", m.whiteElo]);
    if (m.blackElo) headers.push(["BlackElo", m.blackElo]);

    const headerText = headers.map(([key, value]) => {
      const safeValue = String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"');
      return "[" + key + ' "' + safeValue + '"]';
    }).join("\n");

    const formatMove = (move, ply, forceNumber) => {
      const number = Math.floor((ply - 1) / 2) + 1;
      if (move.color === "w") return number + ". " + move.san;
      return forceNumber ? number + "... " + move.san : move.san;
    };

    function emit(parent, ply) {
      if (!parent.children.length) return "";
      const main = parent.children[0];
      let output = formatMove(main.move, ply, false);
      for (const alternative of parent.children.slice(1)) {
        const continuationInVariation = emit(alternative, ply + 1);
        const variation = formatMove(alternative.move, ply, true) +
          (continuationInVariation ? " " + continuationInVariation : "");
        output += " (" + variation + ")";
      }
      const continuation = emit(main, ply + 1);
      if (continuation) output += " " + continuation;
      return output;
    }

    const moveText = emit(moveTree.root, 1).trim() + " " + gameResult();
    // Store the game description as a standard PGN brace comment at the end.
    // Braces inside the description are converted to parentheses to keep PGN valid.
    const notes = String(m.notes || "").trim().replace(/[{}]/g, char => char === "{" ? "(" : ")");
    return headerText + "\n\n" + moveText + (notes ? "\n\n{" + notes + "}" : "");
  }

    function parsePgnToTree(pgnText) {
    const headers = {};
    const headerPattern = /^\s*\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"])*)"\]\s*$/gm;
    let body = String(pgnText || "").replace(headerPattern, (_, key, value) => {
      headers[key] = value.replace(/\\(["\\])/g, "$1");
      return " ";
    });
    // PGN brace comments are collected as the game's description before being
    // removed from the movetext parser.
    const comments = [];
    body = body.replace(/\{([\s\S]*?)\}/g, (_, comment) => {
      const text = comment.trim();
      if (text) comments.push(text);
      return " ";
    }).replace(/;[^\r\n]*/g, " ");
    body = body.replace(/\(/g, " ( ").replace(/\)/g, " ) ");
    const tokens = body.match(/\(|\)|[^\s]+/g) || [];
    const tree = new window.ChessStudyMoveTree();
    let node = tree.root;
    let parser = new Chess();
    const stack = [];

    const restorePosition = target => {
      parser = new Chess();
      for (const move of tree.getPath(target)) {
        const restored = parser.move({
          from: move.from, to: move.to, promotion: move.promotion || "q"
        });
        if (!restored) throw new Error("Не удалось восстановить позицию при разборе PGN");
      }
    };

    for (const raw of tokens) {
      if (raw === "(") {
        if (!node || node === tree.root || !node.parent) throw new Error("Некорректное начало варианта PGN");
        stack.push(node);
        node = node.parent;
        restorePosition(node);
        continue;
      }
      if (raw === ")") {
        if (!stack.length) throw new Error("Лишняя закрывающая скобка в PGN");
        node = stack.pop();
        restorePosition(node);
        continue;
      }

      let san = raw.replace(/^\d+\.(?:\.\.)?/, "");
      if (!san || /^\$\d+$/.test(san) ||
          /^(1-0|0-1|1\/2-1\/2|\*)$/.test(san)) continue;
      if (/^(e\.p\.|!?|\?+|!+)$/.test(san)) continue;
      san = san.replace(/[!?]+$/, "");

      let move = null;
      try { move = parser.move(san, { sloppy: true }); } catch {}
      if (!move && /[+#]$/.test(san)) {
        try { move = parser.move(san.replace(/[+#]+$/, ""), { sloppy: true }); } catch {}
      }
      if (!move) throw new Error("Не удалось распознать ход PGN: " + san);

      const recorded = tree.addMove(node, move);
      node = recorded.node;
    }

    if (stack.length) throw new Error("Не закрыты скобки варианта в PGN");
    return { tree, headers, comments };
  }

  function importPgnText(text) {
    let parsed;
    try {
      parsed = parsePgnToTree(text);
    } catch (error) {
      console.error("PGN import error:", error);
      notify(error.message || "PGN could not be loaded. Check the file format.");
      return;
    }

    moveTree = parsed.tree;
    activeLeaf = moveTree.mainLeafFrom(moveTree.root);
    currentNode = activeLeaf;
    history = moveTree.getPath(activeLeaf);
    cursor = history.length;
    analysisViewMode = false;
    currentId = null;
    arrows = [];
    annotationsByPosition.clear();

    const h = parsed.headers;
    const validDate = h.Date && /^\d{4}\.\d{2}\.\d{2}$/.test(h.Date);
    loadMeta({
      white: h.White || "White",
      black: h.Black || "Black",
      whiteElo: h.WhiteElo || "",
      blackElo: h.BlackElo || "",
      event: h.Event || "Imported game",
      date: validDate ? h.Date.replaceAll(".", "-") : "",
      notes: (parsed.comments || []).join("\n\n")
    });

    goTo(history.length);
    notify("PGN imported with variations");
  }

    // ---------- Save / load / database ----------



  function saveGame() {
    const m = metaFromInputs();
    const games = readGames();
    const flattened = moveTree.toLines();
    const item = {
      id: currentId || ("g" + Date.now() + Math.random().toString(16).slice(2, 7)),
      folderId: (games.find(g => g.id === currentId)?.folderId) || null,
      ...m,
      pgn: buildPgn(),
      moveTree: moveTree.serialize(),
      activePath: moveTree.getPath(activeLeaf),
      activeCursor: cursor,
      lines: flattened.map((moves, index) => ({
        id: index === 0 ? "main" : "variation-" + index,
        name: index === 0 ? "Основная линия" : "Вариант " + index,
        moves: moves.map(move => ({ ...move }))
      })),
      activeLineId: "main",
      updatedAt: new Date().toISOString(),
      plies: history.length
    };

    const idx = games.findIndex(g => g.id === item.id);
    if (idx >= 0) games[idx] = item;
    else games.unshift(item);

    writeGames(games);
    currentId = item.id;
    renderSavedGames();
    notify("Game and variations saved");
  }

    function openSaved(id) {
    const item = readGames().find(g => g.id === id);
    if (!item) return;

    let parsedPgn = null;
    if (item.pgn) {
      try { parsedPgn = parsePgnToTree(item.pgn); }
      catch (error) { console.warn("Saved PGN tree parse failed:", error); }
    }

    if (item.moveTree) {
      moveTree = window.ChessStudyMoveTree.fromSerialized(item.moveTree);
    } else if (Array.isArray(item.lines) && item.lines.length) {
      moveTree = window.ChessStudyMoveTree.fromLegacyLines(item.lines);
    } else if (parsedPgn) {
      moveTree = parsedPgn.tree;
    } else {
      const temp = new Chess();
      if (!temp.load_pgn(item.pgn || "")) {
        notify("Could not read this PGN");
        return;
      }
      moveTree = new window.ChessStudyMoveTree(temp.history({ verbose: true }));
    }

    let restoredNode = null;
    if (Array.isArray(item.activePath)) restoredNode = moveTree.atPath(item.activePath);
    if (!restoredNode && Array.isArray(item.lines) && item.activeLineId) {
      const oldLine = item.lines.find(line => line.id === item.activeLineId);
      if (oldLine) restoredNode = moveTree.atPath(oldLine.moves || []);
    }

    activeLeaf = moveTree.mainLeafFrom(restoredNode || moveTree.root);
    currentNode = activeLeaf;
    history = moveTree.getPath(activeLeaf);
    cursor = Math.max(0, Math.min(Number(item.activeCursor ?? history.length), history.length));
    currentId = item.id;
    arrows = [];
    annotationsByPosition.clear();

    loadMeta(item);
    goTo(cursor);
    notify("Game loaded");
  }

    const FOLDERS_STORE = "chess-study-game-folders-v1";
    const FOLDER_FILTER_STORE = "chess-study-game-folder-filter-v1";
    let activeGamesFolder = (() => { try { return localStorage.getItem(FOLDER_FILTER_STORE) || "all"; } catch { return "all"; } })();
    function readGameFolders() {
      try { const value = JSON.parse(localStorage.getItem(FOLDERS_STORE) || "[]"); return Array.isArray(value) ? value.filter(x => x && typeof x.id === "string" && typeof x.name === "string") : []; }
      catch { return []; }
    }
    function writeGameFolders(folders) { localStorage.setItem(FOLDERS_STORE, JSON.stringify(folders)); }
    function renderGameFolderFilter() {
      const select = $("gamesFolderFilter"); if (!select) return;
      const folders = readGameFolders();
      select.innerHTML = '<option value="all">Все партии</option><option value="none">Без папки</option>';
      folders.forEach(folder => { const option = document.createElement("option"); option.value = folder.id; option.textContent = folder.name; select.appendChild(option); });
      if (activeGamesFolder !== "all" && activeGamesFolder !== "none" && !folders.some(x => x.id === activeGamesFolder)) activeGamesFolder = "all";
      select.value = activeGamesFolder;
      const hasFolder = folders.some(x => x.id === activeGamesFolder);
      $("renameGamesFolderBtn").disabled = !hasFolder;
      $("deleteGamesFolderBtn").disabled = !hasFolder;
    }

    function renderSavedGames() {

    const games = readGames();
    renderGameFolderFilter();

    const search = $("searchInput");



    const query = search ? search.value.toLowerCase().trim() : "";



    const filtered = games.filter(gameItem => {
      const folderMatches = activeGamesFolder === "all" || (activeGamesFolder === "none" ? !gameItem.folderId : gameItem.folderId === activeGamesFolder);
      if (!folderMatches) return false;
      return [

      gameItem.white,

      gameItem.black,

      gameItem.event,

      gameItem.notes,

      gameItem.date

    ].join(" ").toLowerCase().includes(query);
    });



    if ($("gameCount")) {

      $("gameCount").textContent = `${games.length} saved`;

    }



    const list = $("savedGames");

    if (!list) return;



    list.innerHTML = "";



    if (!filtered.length) {

      list.innerHTML = '<div class="empty">No matching games.</div>';

      return;

    }



    filtered.forEach(gameItem => {

      const row = document.createElement("div");

      row.className = "saved-game";



      const main = document.createElement("div");

      main.className = "saved-game-main";



      const title = document.createElement("div");

      title.className = "saved-game-title";



      title.textContent =

        `${gameItem.white}${gameItem.whiteElo ? " (" + gameItem.whiteElo + ")" : ""}` +

        " — " +

        `${gameItem.black}${gameItem.blackElo ? " (" + gameItem.blackElo + ")" : ""}`;



      const meta = document.createElement("div");

      meta.className = "saved-game-meta";



      meta.textContent =

        `${gameItem.event}${gameItem.date ? " · " + gameItem.date : ""}` +

        ` · ${Math.ceil((gameItem.plies || 0) / 2)} moves`;



      main.append(title, meta);

      main.addEventListener("click", () => openSaved(gameItem.id));

      const folderSelect = document.createElement("select");
      folderSelect.className = "saved-game-folder-select";
      folderSelect.setAttribute("aria-label", "Переместить партию в папку");
      const noFolder = document.createElement("option"); noFolder.value = ""; noFolder.textContent = "Без папки"; folderSelect.appendChild(noFolder);
      readGameFolders().forEach(folder => { const option = document.createElement("option"); option.value = folder.id; option.textContent = folder.name; folderSelect.appendChild(option); });
      folderSelect.value = gameItem.folderId || "";
      folderSelect.addEventListener("change", () => {
        const updated = readGames(); const target = updated.find(x => x.id === gameItem.id);
        if (target) { target.folderId = folderSelect.value || null; writeGames(updated); }
        renderSavedGames();
        notify(folderSelect.value ? "Партия перемещена в папку" : "Партия перемещена в «Без папки»");
      });

      const del = document.createElement("button");

      del.className = "delete-btn";

      del.textContent = "Delete";

      del.title = "Delete saved game";



      del.addEventListener("click", () => {

        if (!confirm("Delete this saved game?")) return;



        writeGames(readGames().filter(x => x.id !== gameItem.id));

        renderSavedGames();



        if (currentId === gameItem.id) currentId = null;



        notify("Game deleted");

      });



      // Keep the per-game folder selector visible between the game details and delete action.
      row.append(main, folderSelect, del);

      list.appendChild(row);

    });

  }



  function resetGame() {
    if (!engineMode) { stopEngineClock(); engineClock.enabled = false; renderEngineClocks(); }
    engineGameEnded = false;
    pendingPromotion = null;
    if ($("promotionModal")) $("promotionModal").hidden = true;    renderEvaluation(0);
    engineAnalysisOnly = false;

    if (engineMode) stopEngineSearch();
    game = new Chess();
    gameStartFen = game.fen();



    moveTree = new window.ChessStudyMoveTree();
    activeLeaf = moveTree.root;
    currentNode = moveTree.root;
    history = [];
    cursor = 0;



    selected = null;

    legalTargets = [];

    currentId = null;

    arrows = [];
    annotationsByPosition.clear();
    loadMeta({

      white: "White",

      black: "Black",

      whiteElo: "",

      blackElo: "",

      event: "Casual game",

      date: new Date().toISOString().slice(0, 10),

      notes: ""

    });



    renderAll();
    requestPositionEvaluation();

  }




  // ---------- Custom position editor ----------
  const editorPieceTypes = ["k", "q", "r", "b", "n", "p"];
  let editorBoard = {};
  let editorColor = "w";
  let editorTool = null;
  let editorEraseMode = false;

  function editorReadFen(fen) {
    const parts = String(fen || "").trim().split(/\s+/);
    if (parts.length < 4) throw new Error("FEN должен содержать расстановку, сторону хода, рокировку и поле en passant.");
    const ranks = parts[0].split("/");
    if (ranks.length !== 8) throw new Error("В FEN должно быть ровно 8 горизонталей.");
    const next = {};
    const types = "kqrbnp";
    ranks.forEach((rankText, rankIndex) => {
      let file = 0;
      for (const char of rankText) {
        if (/^[1-8]$/.test(char)) file += Number(char);
        else {
          const type = char.toLowerCase();
          if (!types.includes(type) || file > 7) throw new Error("Некорректная расстановка фигур в FEN.");
          const square = "abcdefgh"[file] + String(8 - rankIndex);
          next[square] = { type, color: char === char.toUpperCase() ? "w" : "b" };
          file++;
        }
      }
      if (file !== 8) throw new Error("В каждой горизонтали FEN должно быть ровно 8 клеток.");
    });
    editorBoard = next;
    $("editorTurn").value = parts[1] === "b" ? "b" : "w";
    const rights = parts[2] === "-" ? "" : parts[2];
    $("editorCastleK").checked = rights.includes("K");
    $("editorCastleQ").checked = rights.includes("Q");
    $("editorCastlek").checked = rights.includes("k");
    $("editorCastleq").checked = rights.includes("q");
    $("editorEp").value = parts[3] === "-" ? "" : parts[3];
    editorTool = null;
    editorEraseMode = false;
    editorRenderPalette();
    editorRenderBoard();
    editorRefreshFen(true);
  }

  function editorBuildFen() {
    const ranks = [];
    for (let rank = 8; rank >= 1; rank--) {
      let row = "", empty = 0;
      for (const file of "abcdefgh") {
        const piece = editorBoard[file + rank];
        if (!piece) empty++;
        else {
          if (empty) { row += empty; empty = 0; }
          const letter = piece.type;
          row += piece.color === "w" ? letter.toUpperCase() : letter;
        }
      }
      if (empty) row += empty;
      ranks.push(row);
    }
    let rights = "";
    if ($("editorCastleK").checked) rights += "K";
    if ($("editorCastleQ").checked) rights += "Q";
    if ($("editorCastlek").checked) rights += "k";
    if ($("editorCastleq").checked) rights += "q";
    const ep = $("editorEp").value.trim().toLowerCase() || "-";
    return `${ranks.join("/")} ${$("editorTurn").value} ${rights || "-"} ${ep} 0 1`;
  }

  function editorRefreshFen(updateField = true) {
    const fen = editorBuildFen();
    if (updateField) $("editorFenInput").value = fen;
    return fen;
  }

  function editorRenderPalette() {
    const palette = $("editorPiecePalette");
    if (!palette) return;
    palette.innerHTML = "";
    editorPieceTypes.forEach(type => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "editor-piece-choice" +
        (editorTool && editorTool.type === type && editorTool.color === editorColor && !editorEraseMode ? " active" : "");
      button.title = `${editorColor === "w" ? "Белая" : "Чёрная"} ${pieceNames[type]}`;
      if (appearanceSettings.pieceSet === "symbols") {
        button.textContent = glyph[editorColor][type];
        button.classList.add("unicode-piece");
      } else {
        const img = document.createElement("img");
        img.src = pieceAssetPath(editorColor, type);
        img.alt = "";
        img.draggable = false;
        img.addEventListener("error", () => { button.textContent = glyph[editorColor][type]; }, { once: true });
        button.appendChild(img);
      }
      button.addEventListener("click", () => {
        editorTool = { type, color: editorColor };
        editorEraseMode = false;
        $("editorEraseBtn").classList.remove("active");
        editorRenderPalette();
      });
      palette.appendChild(button);
    });
    $("editorWhiteColorBtn").classList.toggle("active", editorColor === "w");
    $("editorBlackColorBtn").classList.toggle("active", editorColor === "b");
  }

  function editorRenderBoard() {
    const board = $("positionEditorBoard");
    if (!board) return;
    board.innerHTML = "";
    const rankLabels = $("positionEditorRanks");
    const fileLabels = $("positionEditorFiles");
    if (rankLabels) {
      rankLabels.innerHTML = "";
      for (let row = 0; row < 8; row++) {
        const label = document.createElement("span");
        label.textContent = String(flipped ? row + 1 : 8 - row);
        rankLabels.appendChild(label);
      }
    }
    if (fileLabels) {
      fileLabels.innerHTML = "";
      for (let col = 0; col < 8; col++) {
        const label = document.createElement("span");
        label.textContent = "abcdefgh"[flipped ? 7 - col : col];
        fileLabels.appendChild(label);
      }
    }
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = flipped ? 7 - col : col;
        const rank = flipped ? row + 1 : 8 - row;
        const squareNameValue = "abcdefgh"[file] + rank;
        const square = document.createElement("button");
        square.type = "button";
        // Standard chessboard parity: a1 is dark, b1 is light.
        square.className = "position-editor-square " + (((file + rank) % 2 === 1) ? "dark" : "light");
        square.dataset.square = squareNameValue;
        square.setAttribute("aria-label", squareNameValue);
        const piece = editorBoard[squareNameValue];
        if (piece) {
          const pieceSpan = document.createElement("span");
          pieceSpan.className = "piece " + (piece.color === "w" ? "white" : "black");
          if (appearanceSettings.pieceSet === "symbols") {
            pieceSpan.textContent = glyph[piece.color][piece.type];
            pieceSpan.classList.add("unicode-piece");
          } else {
            const img = document.createElement("img");
            img.src = pieceAssetPath(piece.color, piece.type);
            img.alt = "";
            img.draggable = false;
            img.addEventListener("error", () => { pieceSpan.textContent = glyph[piece.color][piece.type]; }, { once: true });
            pieceSpan.appendChild(img);
          }
          square.appendChild(pieceSpan);
        }
        square.addEventListener("click", () => editorHandleSquare(squareNameValue));
        board.appendChild(square);
      }
    }
  }

  function editorHandleSquare(square) {
    if (editorEraseMode) {
      delete editorBoard[square];
    } else if (editorTool) {
      editorBoard[square] = { ...editorTool };
    } else if (editorBoard[square]) {
      // Pick up an existing piece, then place it on another square.
      editorTool = { ...editorBoard[square] };
      editorColor = editorTool.color;
      delete editorBoard[square];
      editorRenderPalette();
    } else {
      return;
    }
    editorRenderBoard();
    editorRefreshFen();
  }

  function editorOpen() {
    try { editorReadFen(game.fen()); }
    catch (error) { editorReadFen(new Chess().fen()); }
    $("positionEditorModal").hidden = false;
    $("positionEditorCloseBtn").focus();
  }

  function editorApplyPosition() {
    const fen = editorRefreshFen();
    const candidate = new Chess();
    let loaded = false;
    try { loaded = candidate.load(fen); } catch (error) { loaded = false; }
    if (!loaded) {
      notify("Не удалось применить позицию. Проверь королей, пешки на крайних горизонталях, права рокировки и FEN.");
      return;
    }
    if (engineMode) {
      closeEngine();
      stopEngineClock();
      engineClock.enabled = false;
      engineMode = false;
      renderEngineClocks();
      engineGameEnded = false;
      $("engineUndoBtn").disabled = true;
      setEngineStatus("Engine is off");
    }
    resetGame();
    game = candidate;
    gameStartFen = fen;
    moveTree = new window.ChessStudyMoveTree();
    activeLeaf = moveTree.root;
    currentNode = moveTree.root;
    history = [];
    cursor = 0;
    selected = null;
    legalTargets = [];
    $("positionEditorModal").hidden = true;
    renderAll();
    requestPositionEvaluation();
    notify("Позиция применена. Можно продолжать партию или запустить анализ.");
  }


  // ---------- Event registration ----------



  function downloadFile(content, filename, mimeType) {

    const blob = new Blob([content], { type: mimeType });

    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");



    a.href = url;

    a.download = filename;

    document.body.appendChild(a);

    a.click();

    a.remove();



    setTimeout(() => URL.revokeObjectURL(url), 1000);

  }



  function installEvents() {
    $("positionEditorOpenBtn").addEventListener("click", editorOpen);
    $("positionEditorCloseBtn").addEventListener("click", () => { $("positionEditorModal").hidden = true; });
    $("positionEditorModal").addEventListener("click", event => {
      if (event.target === $("positionEditorModal")) $("positionEditorModal").hidden = true;
    });
    $("editorWhiteColorBtn").addEventListener("click", () => { editorColor = "w"; editorTool = null; editorEraseMode = false; editorRenderPalette(); });
    $("editorBlackColorBtn").addEventListener("click", () => { editorColor = "b"; editorTool = null; editorEraseMode = false; editorRenderPalette(); });
    $("editorEraseBtn").addEventListener("click", () => {
      editorEraseMode = !editorEraseMode; editorTool = null;
      $("editorEraseBtn").classList.toggle("active", editorEraseMode);
      editorRenderPalette();
    });
    $("editorClearBtn").addEventListener("click", () => {
      if (!confirm("Удалить все фигуры с доски редактора?")) return;
      editorBoard = {}; editorTool = null; editorEraseMode = false;
      $("editorEraseBtn").classList.remove("active"); editorRenderPalette(); editorRenderBoard(); editorRefreshFen();
    });
    $("editorInitialBtn").addEventListener("click", () => editorReadFen(new Chess().fen()));
    ["editorTurn","editorCastleK","editorCastleQ","editorCastlek","editorCastleq","editorEp"].forEach(id => {
      $(id).addEventListener("change", () => editorRefreshFen());
    });
    $("editorFenRefreshBtn").addEventListener("click", () => {
      $("editorFenInput").value = editorBuildFen();
      notify("FEN обновлён.");
    });
    $("editorFenLoadBtn").addEventListener("click", () => {
      try { editorReadFen($("editorFenInput").value); notify("FEN загружен в редактор."); }
      catch (error) { notify(error.message || "Некорректный FEN."); }
    });
    $("editorApplyBtn").addEventListener("click", editorApplyPosition);
    const analyzeButton = $("analyzeBtn");
    if (analyzeButton) analyzeButton.addEventListener("click", () => analyzeGameGraph());

    const copyFenButton = $("copyFenBtn");
    if (copyFenButton) copyFenButton.addEventListener("click", copyCurrentFen);

    const linesToggle = $("engineLinesEnabled");
    const linesRange = $("engineLinesCount");
    const linesOutput = $("engineLinesCountValue");
    const analysisDepthRange = $("engineAnalysisDepth");
    const analysisDepthOutput = $("engineAnalysisDepthValue");
    if (analysisDepthRange) {
      analysisDepthRange.value = String(engineAnalysisDepth);
      if (analysisDepthOutput) analysisDepthOutput.textContent = String(engineAnalysisDepth);
      analysisDepthRange.addEventListener("input", () => {
        engineAnalysisDepth = Math.max(5, Math.min(30, Number(analysisDepthRange.value) || 20));
        if (analysisDepthOutput) analysisDepthOutput.textContent = String(engineAnalysisDepth);
      });
      analysisDepthRange.addEventListener("change", () => {
        try { localStorage.setItem("chess-study-analysis-depth", String(engineAnalysisDepth)); }
        catch (error) { console.warn("Chess Study: could not save analysis depth", error); }
        requestPositionEvaluation();
      });
    }
    if (linesToggle) linesToggle.addEventListener("change", () => {
      engineLinesEnabled = linesToggle.checked;
      renderEngineLines();
      requestPositionEvaluation();
    });
    if (linesRange) {
      const setLineCount = value => {
        engineLinesCount = Math.max(1, Math.min(5, Number(value) || 1));
        linesRange.value = String(engineLinesCount);
        if (linesOutput) linesOutput.textContent = String(engineLinesCount);
        requestPositionEvaluation();
      };
      linesRange.addEventListener("input", () => setLineCount(linesRange.value));
      linesRange.addEventListener("wheel", event => {
        event.preventDefault();
        setLineCount(engineLinesCount + (event.deltaY < 0 ? 1 : -1));
      }, { passive: false });
    }
    renderEngineLines();

    // Unlock browser audio on the first genuine user interaction so that
    // Stockfish replies can also produce sounds later in the game.
    document.addEventListener("pointerdown", unlockChessAudio);
    const onlineModal = $("onlineModal");
    const onlineCreateTab = $("onlineCreateTab");
    const onlineJoinTab = $("onlineJoinTab");
    const setOnlineTab = tab => {
      const creating = tab === "create";
      $("onlineCreatePanel").hidden = !creating;
      $("onlineJoinPanel").hidden = creating;
      onlineCreateTab.classList.toggle("active", creating);
      onlineJoinTab.classList.toggle("active", !creating);
      onlineCreateTab.setAttribute("aria-selected", String(creating));
      onlineJoinTab.setAttribute("aria-selected", String(!creating));
    };
    $("playOnlineOpenBtn").addEventListener("click", () => { onlineModal.hidden = false; setOnlineTab("create"); });
    $("onlineModalCloseBtn").addEventListener("click", () => { onlineModal.hidden = true; });
    onlineModal.addEventListener("click", event => { if (event.target === onlineModal) onlineModal.hidden = true; });
    onlineCreateTab.addEventListener("click", () => setOnlineTab("create"));
    onlineJoinTab.addEventListener("click", () => setOnlineTab("join"));
    const onlineTimePresets = {
      bullet: { times: [1, 2], selected: 1, increment: 1 },
      blitz: { times: [3, 5], selected: 5, increment: 0 },
      rapid: { times: [10, 15, 30], selected: 10, increment: 0 }
    };
    const updateOnlineTimeCategory = category => {
      const preset = onlineTimePresets[category] || onlineTimePresets.bullet;
      document.querySelectorAll(".online-time-category").forEach(button => {
        const active = button.dataset.timeCategory === category;
        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
      });
      const timeSelect = $("onlineBaseTime");
      timeSelect.innerHTML = preset.times.map(minutes => `<option value="${minutes}">${minutes} ${minutes === 1 ? "минута" : "минут"}</option>`).join("");
      timeSelect.value = String(preset.selected);
      $("onlineIncrement").value = String(preset.increment);
    };
    document.querySelectorAll(".online-time-category").forEach(button => button.addEventListener("click", () => updateOnlineTimeCategory(button.dataset.timeCategory)));
    updateOnlineTimeCategory("bullet");
    const ONLINE_SERVER_URL = "https://chess-study-server.onrender.com";
    let onlineRoomCode = null;
    let onlineSocketReady = false;
    let onlineExpectedPly = 0;
    const onlineNotice = $("onlineConnectionNotice");
    const onlineCreateButton = $("onlineCreateRoomBtn");
    const onlineJoinButton = $("onlineJoinRoomBtn");
    const setOnlineNotice = (title, detail, state = "ok") => {
      if (!onlineNotice) return;
      onlineNotice.classList.toggle("is-connected", state === "ok");
      onlineNotice.classList.toggle("is-error", state === "error");
      onlineNotice.querySelector("strong").textContent = title;
      onlineNotice.querySelector("small").textContent = detail;
    };
    const setOnlineBusy = busy => {
      onlineCreateButton.disabled = busy || !onlineSocketReady || !!onlineRoomCode;
      onlineJoinButton.disabled = busy || !onlineSocketReady || !!onlineRoomCode;
      onlineCreateButton.textContent = busy ? "Подключение…" : "Создать комнату";
      onlineJoinButton.textContent = busy ? "Подключение…" : "Присоединиться";
    };
    const showOnlineRoom = (code, role, status) => {
      onlineRoomCode = String(code);
      onlineRoomRole = role;
      $("onlineRoomResult").hidden = false;
      $("onlineRoomCodeValue").textContent = onlineRoomCode;
      $("onlineRoomStateText").textContent = status === "ready"
        ? "Оба игрока в комнате. Можно переходить к следующему этапу — синхронизации партии."
        : "Комната создана. Отправь код или приглашение другу и дождись его подключения.";
      setOnlineBusy(false);
      onlineCreateButton.disabled = true;
      onlineJoinButton.disabled = true;
    };
    const clearOnlineRoom = message => {
      onlineRoomCode = null;
      onlineRoomRole = null;
      stopOnlineClock(true);
      $("onlineRoomResult").hidden = true;
      setOnlineBusy(false);
      if (message) notify(message);
    };
    const connectOnlineSocket = () => {
      if (onlineSocket?.connected) return;
      if (typeof window.io !== "function") {
        setOnlineNotice("Не удалось загрузить Socket.IO", "Проверь подключение к интернету и перезагрузи страницу.", "error");
        return;
      }
      if (!onlineSocket) {
        onlineSocket = window.io(ONLINE_SERVER_URL, { transports: ["websocket", "polling"], reconnection: true });
        onlineSocket.on("connect", () => {
          onlineSocketReady = true;
          setOnlineNotice("Сервер подключён", "Соединение с Render установлено.", "ok");
          setOnlineBusy(false);
          const inviteCode = new URLSearchParams(location.search).get("room");
          if (inviteCode && !onlineRoomCode) {
            $("onlineRoomCodeInput").value = inviteCode;
            setOnlineTab("join");
            joinOnlineRoom(inviteCode);
          }
        });
        onlineSocket.on("disconnect", () => {
          onlineSocketReady = false;
          setOnlineNotice("Соединение потеряно", "Пытаемся восстановить связь с сервером…", "error");
          setOnlineBusy(true);
        });
        onlineSocket.on("connect_error", error => {
          onlineSocketReady = false;
          setOnlineNotice("Не удалось подключиться", error?.message || "Сервер временно недоступен.", "error");
          setOnlineBusy(true);
        });
        const onlineColorLabel = color => color === "white" ? "белые" : color === "black" ? "чёрные" : "не назначен";
        const updateOnlineRoomPlayers = colors => {
          const playerColors = colors && typeof colors === "object" ? colors : {};
          const ownColor = playerColors[onlineSocket.id] || onlineRoomRole;
          if (ownColor) onlineRoomRole = ownColor;
          const opponentColor = ownColor === "white" ? "black" : ownColor === "black" ? "white" : null;
          $("onlineRoomStateText").textContent = opponentColor
            ? `Твой цвет: ${onlineColorLabel(ownColor)}. Соперник: ${onlineColorLabel(opponentColor)}. Оба игрока в комнате.`
            : `Твой цвет: ${onlineColorLabel(ownColor)}. Ожидаем соперника.`;
        };
        onlineSocket.on("room:created", data => {
          showOnlineRoom(data.code, data.color, data.status || "waiting");
          $("onlineRoomStateText").textContent = `Твой цвет: ${onlineColorLabel(data.color)}. Ожидаем соперника.`;
          setOnlineNotice("Комната создана", `Твой цвет: ${onlineColorLabel(data.color)}. Ожидаем соперника.`, "ok");
        });
        onlineSocket.on("room:joined", data => {
          showOnlineRoom(data.code, data.color, data.status || "ready");
          updateOnlineRoomPlayers(data.colors);
          setOnlineNotice("Ты присоединился к комнате", `Твой цвет: ${onlineColorLabel(data.color)}.`, "ok");
        });
        onlineSocket.on("room:player-joined", data => {
          updateOnlineRoomPlayers(data?.colors);
          setOnlineNotice("Соперник подключился", "Комната готова к следующему этапу — запуску партии.", "ok");
          notify("Друг подключился к комнате!");
        });
        onlineSocket.on("game:start", data => {
          onlineGameActive = true;
          onlineModal.hidden = true;
          onlineExpectedPly = Number(data?.ply) || 0;
          if (data?.clocks) setOnlineClock(data.clocks);
          onlineApplyingRemoteMove = true;
          flipped = onlineRoomRole === "black";
          resetGame();
          onlineApplyingRemoteMove = false;
          $("onlineRoomStateText").textContent = "Партия началась! Белые ходят первыми.";
          setOnlineNotice("Партия началась", "Белые ходят первыми. Ходы передаются автоматически.", "ok");
          notify("Онлайн-партия началась!");
        });
        const applyOnlineMove = data => {
          if (!onlineGameActive || !data?.move) return;
          const receivedPly = Number(data.ply);
          if (receivedPly <= onlineExpectedPly) return;
          if (receivedPly !== onlineExpectedPly + 1) {
            setOnlineNotice("Потеряна синхронизация", `Ожидался ход №${onlineExpectedPly + 1}, получен №${receivedPly}. Переподключись к комнате.`, "error");
            notify("Не удалось синхронизировать ход.");
            return;
          }
          let move = null;
          try {
            onlineApplyingRemoteMove = true;
            move = game.move({
              from: data.move.from,
              to: data.move.to,
              promotion: data.move.promotion || "q"
            });
          } catch {}
          if (!move) {
            onlineApplyingRemoteMove = false;
            onlineGameActive = false;
            setOnlineNotice("Ошибка синхронизации", "Полученный ход не подходит к текущей позиции.", "error");
            notify("Ошибка синхронизации партии.");
            return;
          }
          const recorded = moveTree.addMove(currentNode, move);
          currentNode = recorded.node;
          setActiveLeafFromNode(currentNode);
          cursor = moveTree.getNodePath(currentNode).length;
          onlineExpectedPly = receivedPly;
          selected = null;
          legalTargets = [];
          playMoveSound(move);
          goTo(cursor);
          updateEngineEndUI();
          onlineApplyingRemoteMove = false;
          if (data.clocks) setOnlineClock(data.clocks);
          $("onlineRoomStateText").textContent = `Ход ${onlineExpectedPly}. Сейчас ходят ${data.turn === "white" ? "белые" : "чёрные"}.`;
        };
        onlineSocket.on("game:move", applyOnlineMove);
        onlineSocket.on("game:move-accepted", applyOnlineMove);
        onlineSocket.on("game:over", data => {
          onlineGameActive = false;
          stopOnlineClock(false);
          const message = data?.result === "timeout"
            ? `Время вышло. Победили ${data.winner === "white" ? "белые" : "чёрные"}.`
            : data?.result === "mate" ? "Мат! Партия завершена." : "Ничья. Партия завершена.";
          $("onlineRoomStateText").textContent = message;
          setOnlineNotice("Партия завершена", message, "ok");
          notify(message);
        });
        onlineSocket.on("game:move-rejected", data => {
          notify(data?.message || "Сервер отклонил ход.");
          setOnlineNotice("Ход не принят", data?.message || "Проверь соединение и очередь хода.", "error");
        });
        onlineSocket.on("room:player-left", data => {
          onlineGameActive = false;
          stopOnlineClock(false);
          $("onlineRoomStateText").textContent = data?.message || "Соперник отключился. Можно пригласить другого игрока.";
          setOnlineNotice("Соперник отключился", "Комната ожидает второго игрока.", "error");
        });
        onlineSocket.on("room:left", () => {
          onlineGameActive = false;
          onlineExpectedPly = 0;
          stopOnlineClock(true);
          clearOnlineRoom("Ты покинул комнату.");
        });
        onlineSocket.on("room:error", data => {
          setOnlineBusy(false);
          const message = data?.message || "Ошибка комнаты.";
          notify(message);
          setOnlineNotice(data?.code === "COLOR_TAKEN" ? "Этот цвет уже занят" : "Ошибка комнаты", message, "error");
        });
      }
      if (!onlineSocket.connected) {
        setOnlineNotice("Подключаемся к серверу…", "Render может запускаться до 50 секунд после простоя.", "pending");
        onlineSocket.connect();
      }
    };
    const joinOnlineRoom = code => {
      const cleanCode = String(code || "").trim();
      if (!cleanCode) { notify("Введи код комнаты."); $("onlineRoomCodeInput").focus(); return; }
      if (!onlineSocketReady || !onlineSocket?.connected) {
        notify("Подожди подключения к серверу.");
        connectOnlineSocket();
        return;
      }
      setOnlineBusy(true);
      onlineSocket.emit("room:join", { code: cleanCode });
    };
    $("playOnlineOpenBtn").addEventListener("click", () => connectOnlineSocket());
    onlineCreateButton.addEventListener("click", () => {
      if (!onlineSocketReady || !onlineSocket?.connected) { connectOnlineSocket(); notify("Подключаемся к серверу. Попробуй ещё раз через несколько секунд."); return; }
      if (onlineRoomCode) return;
      setOnlineBusy(true);
      onlineSocket.emit("room:create", {
        colorPreference: $("onlineColorChoice").value,
        initialTimeMs: Number($("onlineBaseTime").value || 1) * 60000,
        incrementMs: Number($("onlineIncrement").value || 0) * 1000
      });
    });
    onlineJoinButton.addEventListener("click", () => joinOnlineRoom($("onlineRoomCodeInput").value));
    $("onlineRoomCodeInput").addEventListener("keydown", event => {
      if (event.key === "Enter") joinOnlineRoom($("onlineRoomCodeInput").value);
    });
    const copyOnlineText = async (value, successMessage) => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(value);
        } else {
          throw new Error("Clipboard API unavailable");
        }
        notify(successMessage);
      } catch {
        const fallback = document.createElement("textarea");
        fallback.value = value;
        fallback.setAttribute("readonly", "");
        fallback.style.position = "fixed";
        fallback.style.opacity = "0";
        document.body.appendChild(fallback);
        fallback.select();
        const copied = document.execCommand("copy");
        fallback.remove();
        notify(copied ? successMessage : "Не удалось скопировать. Выдели текст и скопируй вручную.");
      }
    };
    $("onlineCopyCodeBtn").addEventListener("click", async () => {
      const code = $("onlineRoomCodeValue")?.textContent?.trim() || onlineRoomCode;
      if (!code || code === "------") {
        notify("Код комнаты пока не создан.");
        return;
      }
      try {
        if (!navigator.clipboard || !window.isSecureContext) throw new Error("Clipboard API unavailable");
        await navigator.clipboard.writeText(code);
        notify("Код комнаты скопирован: " + code);
      } catch (error) {
        const manualCopy = window.prompt("Скопируй код комнаты:", code);
        if (manualCopy !== null) notify("Код комнаты: " + code);
      }
    });
    $("onlineCopyInviteBtn").addEventListener("click", () => {
      if (!onlineRoomCode) return;
      const inviteUrl = `${location.origin}${location.pathname}?room=${encodeURIComponent(onlineRoomCode)}`;
      copyOnlineText(inviteUrl, "Ссылка-приглашение скопирована.");
    });
    $("onlineLeaveRoomBtn").addEventListener("click", () => {
      if (onlineSocket?.connected && onlineRoomCode) onlineSocket.emit("room:leave");
      else clearOnlineRoom("Комната закрыта.");
    });
    connectOnlineSocket();

    const engineModal = $("engineModal");
    const settingsModal = $("settingsModal");
    const detailsModal = $("detailsModal");
    const gamesModal = $("gamesModal");
    const gamesButton = $("myGamesOpenBtn");
    const closeGamesPopover = () => {
      gamesModal.hidden = true;
      gamesButton.setAttribute("aria-expanded", "false");
    };
    gamesButton.addEventListener("click", () => {
      const opening = gamesModal.hidden;
      gamesModal.hidden = !opening;
      gamesButton.setAttribute("aria-expanded", String(opening));
      if (opening) { renderSavedGames(); $("searchInput").focus(); }
    });
    $("gamesModalCloseBtn").addEventListener("click", closeGamesPopover);
    document.addEventListener("pointerdown", event => {
      if (!gamesModal.hidden && !gamesModal.contains(event.target) && !gamesButton.contains(event.target)) closeGamesPopover();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !gamesModal.hidden) closeGamesPopover();
    });
    $("settingsModalOpenBtn").addEventListener("click", () => { settingsModal.hidden = false; });
    $("settingsModalCloseBtn").addEventListener("click", () => { settingsModal.hidden = true; });
    settingsModal.addEventListener("click", event => { if (event.target === settingsModal) settingsModal.hidden = true; });
    $("detailsModalOpenBtn").addEventListener("click", () => { detailsModal.hidden = false; $("whiteInput").focus(); });
    $("partyCommentsEditBtn").addEventListener("click", () => { detailsModal.hidden = false; $("notesInput").focus(); });
    $("detailsModalCloseBtn").addEventListener("click", () => { detailsModal.hidden = true; });
    detailsModal.addEventListener("click", event => { if (event.target === detailsModal) detailsModal.hidden = true; });
    const engineLinesSettingsModal = $("engineLinesSettingsModal");
    $("engineSettingsOpenBtn").addEventListener("click", () => {
      engineLinesSettingsModal.hidden = false;
      $("engineLinesEnabled").focus();
    });
    $("engineLinesSettingsCloseBtn").addEventListener("click", () => { engineLinesSettingsModal.hidden = true; });
    engineLinesSettingsModal.addEventListener("click", event => {
      if (event.target === engineLinesSettingsModal) engineLinesSettingsModal.hidden = true;
    });
    $("themeSelect").addEventListener("change", event => {
      appearanceSettings.theme = event.target.value; applyAppearanceSettings(); saveAppearanceSettings();
    });
    if (window.matchMedia) {
      const systemThemeQuery = window.matchMedia("(prefers-color-scheme: light)");
      systemThemeQuery.addEventListener?.("change", () => {
        if (appearanceSettings.theme === "system") applyAppearanceSettings();
      });
    }
    $("liquidGlassToggle").addEventListener("change", event => {
      appearanceSettings.liquidGlass = event.target.checked; applyAppearanceSettings(); saveAppearanceSettings();
    });
    $("glassStrength").addEventListener("input", event => {
      appearanceSettings.glassStrength = Number(event.target.value); applyAppearanceSettings(); saveAppearanceSettings();
    });
    $("glassOpacity").addEventListener("input", event => {
      appearanceSettings.glassOpacity = Number(event.target.value); applyAppearanceSettings(); saveAppearanceSettings();
    });
    $("pieceAnimationToggle").addEventListener("change", event => {
      appearanceSettings.pieceAnimation = event.target.checked; saveAppearanceSettings();
    });
    const premovesToggle = $("premovesToggle");
    if (premovesToggle) {
      premovesToggle.addEventListener("change", event => {
        appearanceSettings.premovesEnabled = event.target.checked;
        premoveQueue = [];
        premoveFrom = null;
        selected = null;
        legalTargets = [];
        saveAppearanceSettings();
        renderBoard();
        setEngineStatus(event.target.checked ? "Премувы включены" : "Премувы выключены");
      });
    }
    $("pieceSetSelect").addEventListener("change", event => {
      appearanceSettings.pieceSet = ["symbols", "images", "flatclassic"].includes(event.target.value) ? event.target.value : "images";
      saveAppearanceSettings();
      renderBoard();
      editorRenderPalette();
      editorRenderBoard();
    });
    document.querySelectorAll("[data-board-preset]").forEach(button => button.addEventListener("click", () => {
      const preset = button.dataset.boardPreset;
      if (!["classic", "wood", "blue", "graphite"].includes(preset)) return;
      appearanceSettings.boardPreset = preset;
      applyAppearanceSettings();
      saveAppearanceSettings();
    }));
    $("soundToggle").addEventListener("change", event => {
      appearanceSettings.soundEnabled = event.target.checked;
      saveAppearanceSettings();
      if (appearanceSettings.soundEnabled) unlockChessAudio();
    });
    $("backgroundFileInput").addEventListener("change", async event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { notify("Выбери изображение JPG, PNG или WebP."); event.target.value = ""; return; }
      try {
        const dataUrl = await compressBackgroundImage(file);
        appearanceSettings.background = dataUrl;
        if (saveAppearanceSettings()) { applyAppearanceSettings(); notify("Фон успешно установлен."); }
      } catch (error) { notify(error.message || "Не удалось установить фон."); }
      event.target.value = "";
    });
    $("removeBackgroundBtn").addEventListener("click", () => {
      appearanceSettings.background = ""; saveAppearanceSettings(); applyAppearanceSettings(); notify("Фон сброшен.");
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        settingsModal.hidden = true;
        engineModal.hidden = true;
        if (onlineModal) onlineModal.hidden = true;
        detailsModal.hidden = true;
        $("engineLinesSettingsModal").hidden = true;
        if (gamesModal) gamesModal.hidden = true;
      }
    });
    $("engineModalOpenBtn").addEventListener("click", () => { engineModal.hidden = false; });
    $("engineModalCloseBtn").addEventListener("click", () => { engineModal.hidden = true; });
    engineModal.addEventListener("click", event => { if (event.target === engineModal) engineModal.hidden = true; });
    $("engineStartBtn").addEventListener("click", () => { startEngineGame(); engineModal.hidden = true; });
    $("engineUndoBtn").addEventListener("click", undoEngineTurn);
    $("resignBtn").addEventListener("click", resignEngineGame);

    $("newGameBtn").addEventListener("click", () => {
      if (!onlineGameActive) stopOnlineClock(true);
      if (engineMode) {
        closeEngine();
        stopEngineClock();
        engineClock.enabled = false;
        engineMode = false;
        renderEngineClocks();
        engineGameEnded = false;
        $("engineUndoBtn").disabled = true;
        setEngineStatus("Engine is off");
      }

      if (

        history.length &&

        !confirm("Start a new game? Save this one first if needed.")

      ) {

        return;

      }



      resetGame();

    });



    $("flipBtn").addEventListener("click", () => {

      flipped = !flipped;

      renderBoard();

    });



    $("firstBtn").addEventListener("click", () => goTo(0));

    $("backBtn").addEventListener("click", () => goTo(cursor - 1));

    $("forwardBtn").addEventListener("click", () => goTo(cursor + 1));

    $("lastBtn").addEventListener("click", () => goTo(history.length));



    $("saveBtn").addEventListener("click", saveGame);



    $("exportBtn").addEventListener("click", () => {

      downloadFile(

        buildPgn(),

        "chess-game.pgn",

        "application/x-chess-pgn;charset=utf-8"

      );

    });



    $("importBtn").addEventListener("click", () => $("fileInput").click());



    $("fileInput").addEventListener("change", async event => {

      const file = event.target.files[0];



      if (file) importPgnText(await file.text());



      event.target.value = "";

    });



    $("searchInput").addEventListener("input", renderSavedGames);
    $("gamesFolderFilter").addEventListener("change", () => {
      activeGamesFolder = $("gamesFolderFilter").value;
      try { localStorage.setItem(FOLDER_FILTER_STORE, activeGamesFolder); } catch {}
      renderSavedGames();
    });
    $("createGamesFolderBtn").addEventListener("click", () => {
      const name = prompt("Название новой папки:");
      if (name === null) return;
      const cleanName = name.trim();
      if (!cleanName) { notify("Название папки не может быть пустым"); return; }
      const folders = readGameFolders();
      if (folders.some(x => x.name.toLowerCase() === cleanName.toLowerCase())) { notify("Папка с таким названием уже существует"); return; }
      const id = "folder-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      folders.push({ id, name: cleanName }); writeGameFolders(folders);
      activeGamesFolder = id; try { localStorage.setItem(FOLDER_FILTER_STORE, id); } catch {}
      renderSavedGames(); notify("Папка создана");
    });
    $("renameGamesFolderBtn").addEventListener("click", () => {
      const folders = readGameFolders(); const folder = folders.find(x => x.id === activeGamesFolder); if (!folder) return;
      const name = prompt("Новое название папки:", folder.name);
      if (name === null) return;
      const cleanName = name.trim();
      if (!cleanName) { notify("Название папки не может быть пустым"); return; }
      if (folders.some(x => x.id !== folder.id && x.name.toLowerCase() === cleanName.toLowerCase())) { notify("Папка с таким названием уже существует"); return; }
      folder.name = cleanName; writeGameFolders(folders); renderSavedGames(); notify("Папка переименована");
    });
    $("deleteGamesFolderBtn").addEventListener("click", () => {
      const folders = readGameFolders(); const folder = folders.find(x => x.id === activeGamesFolder); if (!folder) return;
      if (!confirm(`Удалить папку «${folder.name}»? Сами партии сохранятся и перейдут в «Без папки».`)) return;
      writeGameFolders(folders.filter(x => x.id !== folder.id));
      const games = readGames(); games.forEach(item => { if (item.folderId === folder.id) item.folderId = null; }); writeGames(games);
      activeGamesFolder = "all"; try { localStorage.setItem(FOLDER_FILTER_STORE, "all"); } catch {}
      renderSavedGames(); notify("Папка удалена, партии сохранены");
    });



    $("backupInput").addEventListener("change", async event => {

      const file = event.target.files[0];

      if (!file) return;



      try {

        const data = JSON.parse(await file.text());



        if (!Array.isArray(data)) throw new Error("Invalid backup");



        writeGames(data);

        renderSavedGames();

        notify("Database backup restored");

      } catch {

        notify("Invalid backup JSON");

      }



      event.target.value = "";

    });



    document.querySelectorAll("input, textarea").forEach(element => {

      element.addEventListener("input", updateHeading);

    });



    // Click Backup to export. Shift-click to restore a backup.

    $("backupBtn").addEventListener("click", event => {

      if (event.shiftKey) {

        $("backupInput").click();

        return;

      }



      downloadFile(

        JSON.stringify(readGames(), null, 2),

        "chess-study-backup.json",

        "application/json"

      );

    });

  }



  // ---------- Start ----------



  function initialize() {

    const required = [

      "board", "moveList", "whiteInput", "blackInput",

      "eventInput", "dateInput", "notesInput", "newGameBtn",

      "flipBtn", "firstBtn", "backBtn", "forwardBtn", "lastBtn",

      "saveBtn", "exportBtn", "importBtn", "fileInput",

      "searchInput", "backupInput", "backupBtn",
      "engineSide", "engineDepth", "engineStartBtn", "engineUndoBtn", "engineStatus",
      "copyFenBtn", "engineAnalysisDepth", "engineAnalysisDepthValue", "positionEditorOpenBtn", "positionEditorBoard", "positionEditorCloseBtn",
      "editorWhiteColorBtn", "editorBlackColorBtn", "editorPiecePalette", "editorEraseBtn",
      "editorClearBtn", "editorInitialBtn", "editorTurn", "editorCastleK", "editorCastleQ",
      "editorCastlek", "editorCastleq", "editorEp", "editorFenInput", "editorFenRefreshBtn",
      "editorFenLoadBtn", "editorApplyBtn"

    ];



    const missing = required.filter(id => !$(id));



    if (missing.length) {

      console.error("Chess Study: missing HTML elements:", missing);

      alert(

        "Chess Study не может запуститься. Не найдены HTML-элементы: " +

        missing.join(", ") +

        ". Проверь index.html."

      );

      return;

    }



    installStyles();

    installRatingFields();
    readAppearanceSettings();
    applyAppearanceSettings();

    installArrowControls();

    installKeyboardNavigation();

    installEvents();



    resetGame();

    renderSavedGames();

  }



  // Keep the evaluation bar exactly as tall as the visible chessboard.
  function syncEvaluationBarHeight() {
    const board = $("board");
    const bar = $("evaluationBar");
    if (!board || !bar) return;
    const height = board.getBoundingClientRect().height;
    if (height > 0) bar.style.setProperty("--board-pixel-height", `${height}px`);
  }

  window.addEventListener("resize", syncEvaluationBarHeight);
  if (typeof ResizeObserver !== "undefined") {
    const boardSizeObserver = new ResizeObserver(syncEvaluationBarHeight);
    const boardElement = $("board");
    if (boardElement) boardSizeObserver.observe(boardElement);
  }
  requestAnimationFrame(syncEvaluationBarHeight);

  initialize();

})();