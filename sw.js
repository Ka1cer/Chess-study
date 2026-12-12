const CACHE_NAME = "chess-study-pwa-v3.3.3-network-first-refresh";
const APP_SHELL = ["./","./index.html","./style.css","./move-tree.js","./app.js","./favicon.png","./apple-touch-icon.png","./manifest.webmanifest","./stockfish-19-lite-single.js","./stockfish-19-lite-single.wasm","./audio/move.mp3","./audio/capture.mp3","./audio/check.mp3","./audio/castle.mp3","./audio/mate.mp3","./chess_pieces/white-pawn.png","./chess_pieces/white-knight.png","./chess_pieces/white-bishop.png","./chess_pieces/white-rook.png","./chess_pieces/white-queen.png","./chess_pieces/white-king.png","./chess_pieces/black-pawn.png","./chess_pieces/black-knight.png","./chess_pieces/black-bishop.png","./chess_pieces/black-rook.png","./chess_pieces/black-queen.png","./chess_pieces/black-king.png","./chess_pieces/set3_flatclassic/white_pawn.svg","./chess_pieces/set3_flatclassic/white_knight.svg","./chess_pieces/set3_flatclassic/white_bishop.svg","./chess_pieces/set3_flatclassic/white_rook.svg","./chess_pieces/set3_flatclassic/white_queen.svg","./chess_pieces/set3_flatclassic/white_king.svg","./chess_pieces/set3_flatclassic/black_pawn.svg","./chess_pieces/set3_flatclassic/black_knight.svg","./chess_pieces/set3_flatclassic/black_bishop.svg","./chess_pieces/set3_flatclassic/black_rook.svg","./chess_pieces/set3_flatclassic/black_queen.svg","./chess_pieces/set3_flatclassic/black_king.svg"];
const CHESS_LIBS = ["https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js","https://cdn.jsdelivr.net/npm/chess.js@0.10.3/chess.min.js"];
self.addEventListener("install", event => { event.waitUntil((async () => { const cache=await caches.open(CACHE_NAME); await cache.addAll(APP_SHELL); let ok=false; for(const url of CHESS_LIBS){ try{const r=await fetch(url,{mode:"cors",cache:"reload"}); if(r.ok){await cache.put(url,r);ok=true;break;}}catch(_){}} if(!ok) throw new Error("Could not cache chess.js; finish first setup online."); await self.skipWaiting(); })()); });
self.addEventListener("activate", event => { event.waitUntil((async()=>{const keys=await caches.keys(); await Promise.all(keys.filter(k=>k.startsWith("chess-study-pwa-")&&k!==CACHE_NAME).map(k=>caches.delete(k))); await self.clients.claim();})()); });
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (CHESS_LIBS.includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const response = await fetch(req);
        if (response.ok) await cache.put(req, response.clone());
        return response;
      } catch {
        return new Response("Chess library unavailable offline until first online setup.", { status: 503 });
      }
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;
  const pathname = url.pathname;
  const isAppFile = /\/(?:index\.html|app\.js|move-tree\.js|style\.css|sw\.js)$/.test(pathname) || pathname.endsWith("/");
  if (isAppFile) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const networkRequest = new Request(req, { cache: "no-store" });
        const response = await fetch(networkRequest);
        if (response.ok) {
          const key = req.mode === "navigate" ? "./index.html" : req;
          await cache.put(key, response.clone());
        }
        return response;
      } catch {
        const cached = await cache.match(req) || await cache.match("./index.html");
        return cached || Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const response = await fetch(req);
      if (response.ok) (await caches.open(CACHE_NAME)).put(req, response.clone());
      return response;
    } catch {
      return Response.error();
    }
  })());
});
