// start.mjs - Verbindet das Python-Spiel mit dem Handy-Browser.
// Pyodide = Python, das im Browser laeuft. Python zeichnet ein Bild, hier kommt es auf den Bildschirm.

const $ = (id) => document.getElementById(id);
const balken = $("balken").firstElementChild;
const SPEICHER = "tschach-spielstand";
const SCHAERFE = 2;                       // Bildpunkte pro pt (3 waere schaerfer, aber langsamer)

// Wie viel Platz bleibt oben (Uhrzeit, Kamera-Insel) und unten (Strich) frei?
// iOS macht das Bild einer Home-Bildschirm-App oft um die Hoehe der Statusleiste zu niedrig
// (WebKit-Fehler 313800). Bei alten Symbolen ("black-translucent") klebt es dann oben unter der Uhrzeit,
// und unten bleibt ein Streifen, den eine Webseite nicht benutzen kann. Neue Symbole haben eine eigene
// schwarze Statusleiste ueber dem Bild. Man erkennt sie an "?leiste=1" (start_url im Manifest).
function raender() {
  const stil = getComputedStyle($("messen"));
  let oben = parseFloat(stil.paddingTop) || 0, unten = parseFloat(stil.paddingBottom) || 0;
  const app = navigator.standalone === true, hoch = innerHeight > innerWidth;
  const fehlt = screen.height - innerHeight;
  if (app && hoch) {
    const zuNiedrig = fehlt > 15 && fehlt < 90;
    if (zuNiedrig && location.search.includes("leiste=1")) {
      oben = 0;                                          // die Leiste liegt schon ueber dem Bild
    } else if (screen.height >= 812) {                   // iPhone mit Kamera-Insel oder Kerbe
      oben = oben || (zuNiedrig ? fehlt : 59);
      if (zuNiedrig) unten = 0;                          // unten ist schon der leere Streifen
    }
  }
  unten = Math.max(unten - 12, 0);
  const css = document.documentElement.style;
  css.setProperty("--oben", oben + "px");
  css.setProperty("--unten", unten + "px");
  return `Version 2 | Bildschirm ${screen.width}x${screen.height}, Bild ${innerWidth}x${innerHeight}, ` +
         `Rand ${Math.round(oben)}/${Math.round(unten)}` + (location.search.includes("leiste=1") ? ", neu" : "");
}

function schritt(anteil, text) {
  balken.style.width = Math.round(anteil * 100) + "%";
  if (text) $("text").textContent = text;
}

function melden(text) {
  $("meldung").textContent = text;
  $("meldung").hidden = false;
  setTimeout(() => { $("meldung").hidden = true; }, 3500);
}

// Der Service Worker (sw.js) speichert alle Dateien auf dem Handy.
// Beim ersten Mal warten wir auf ihn: danach laeuft das Spiel ohne Internet.
async function offlineSpeichern() {
  if (!("serviceWorker" in navigator)) return false;
  const schonDa = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (!schonDa && e.data.anteil !== undefined)
      schritt(e.data.anteil * 0.8, "Wird auf dem Handy gespeichert. Das passiert nur beim ersten Mal (ca. 15 MB).");
  });
  const reg = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  if (schonDa) return true;
  await new Promise((fertig, fehler) => {
    navigator.serviceWorker.addEventListener("controllerchange", fertig, { once: true });
    if (navigator.serviceWorker.controller) fertig();
    const neu = reg.installing || reg.waiting || reg.active;
    if (reg.active && !reg.installing && !reg.waiting) reg.active.postMessage("uebernehmen");
    neu.addEventListener("statechange", () => {
      if (neu.state === "redundant") fehler(new Error("Speichern abgebrochen"));
    });
  });
  try { await navigator.storage?.persist?.(); } catch { /* nicht schlimm */ }
  melden("Fertig gespeichert: Tschach läuft jetzt auch offline");
  return true;
}

async function start() {
  try {
    await offlineSpeichern();
  } catch (e) {
    console.warn("Offline-Speicher:", e);
    melden("Hinweis: Offline-Speichern hat nicht geklappt");
  }
  schritt(0.82, "Startet …");
  const { loadPyodide } = await import("./pyodide/pyodide.mjs");
  const py = await loadPyodide({ indexURL: new URL("./pyodide/", location.href).href,
                                 env: { SDL_VIDEODRIVER: "dummy", SDL_AUDIODRIVER: "dummy", HOME: "/home/pyodide" } });
  schritt(0.92);
  await py.loadPackage("pygame-ce", { messageCallback() {} });
  schritt(0.96);
  const zip = await (await fetch("spiel.zip")).arrayBuffer();
  py.unpackArchive(zip, "zip", { extractDir: "/home/pyodide/spiel" });
  py.runPython("import sys; sys.path.insert(0, '/home/pyodide/spiel')");
  const spiel = py.pyimport("web_start");

  const canvas = $("canvas");
  const stift = canvas.getContext("2d", { alpha: false });
  let B = 0, H = 0;

  function groesse() {
    const geraet = raender();
    const r = $("rahmen");
    const b = Math.min(r.clientWidth, Math.round(r.clientHeight * 0.62)), h = r.clientHeight;
    if (r.clientWidth > r.clientHeight && r.clientHeight < 500) return;   // quer: Hinweis ist zu sehen
    if (b * SCHAERFE === B && h * SCHAERFE === H) { spiel.geraet(geraet); return; }
    B = b * SCHAERFE; H = h * SCHAERFE;
    canvas.width = B; canvas.height = H;
    canvas.style.width = b + "px"; canvas.style.height = h + "px";
    spiel.groesse(B, H, SCHAERFE, localStorage.getItem(SPEICHER) || "");
    spiel.geraet(geraet);
  }

  function sichern(immer = false) {
    const daten = spiel.speichern(immer);
    if (daten) try { localStorage.setItem(SPEICHER, daten); } catch (e) { console.warn(e); }
  }

  // Finger (und Maus) -> Python. Nur der erste Finger zaehlt.
  let finger = null;
  function melde(art, e) {
    const r = canvas.getBoundingClientRect();
    spiel.finger(art, Math.round((e.clientX - r.left) * SCHAERFE), Math.round((e.clientY - r.top) * SCHAERFE));
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    try { canvas.setPointerCapture(finger); } catch { /* egal */ }
    melde("runter", e);
  });
  canvas.addEventListener("pointermove", (e) => { if (e.pointerId === finger) melde("bewegt", e); });
  canvas.addEventListener("pointerup", (e) => { if (e.pointerId === finger) { finger = null; melde("hoch", e); } });
  canvas.addEventListener("pointercancel", (e) => { if (e.pointerId === finger) { finger = null; melde("abbruch", e); } });
  for (const art of ["touchstart", "touchmove", "gesturestart", "contextmenu"])
    document.addEventListener(art, (e) => e.preventDefault(), { passive: false });

  addEventListener("resize", groesse);
  document.addEventListener("visibilitychange", () => { if (document.hidden) sichern(true); });
  addEventListener("pagehide", () => sichern(true));

  // --- Geraeusche. iOS erlaubt Ton erst, nachdem der Finger den Bildschirm beruehrt hat ---
  let audio = null, warVersteckt = false;
  const klaenge = {};
  async function tonAn() {
    try {
      if (!audio) {
        // "ambient": Musik laeuft weiter, und der Stumm-Schalter gilt auch fuer das Spiel
        if (navigator.audioSession) navigator.audioSession.type = "ambient";
        audio = new (window.AudioContext || window.webkitAudioContext)();
        const ordner = "/home/pyodide/spiel/handy/toene";
        for (const datei of py.FS.readdir(ordner))
          if (datei.endsWith(".wav"))
            audio.decodeAudioData(py.FS.readFile(ordner + "/" + datei).slice().buffer,
                                  (k) => { klaenge[datei.slice(0, -4)] = k; });
      }
      // Nach einem App-Wechsel bleibt iOS manchmal stumm, obwohl "running" gemeldet wird (WebKit-Fehler 263627)
      if (warVersteckt) { warVersteckt = false; if (audio.state === "running") await audio.suspend(); }
      if (audio.state !== "running") await audio.resume();
    } catch (e) { console.warn("Ton:", e); }
  }
  for (const art of ["pointerup", "touchend"]) document.addEventListener(art, tonAn);
  document.addEventListener("visibilitychange", () => { if (document.hidden) warVersteckt = true; });

  function toeneAbspielen() {
    const liste = spiel.toene();
    if (!liste || !audio || audio.state !== "running") return;
    for (const eintrag of liste.split(",")) {
      const [name, ms] = eintrag.split(":");
      if (!klaenge[name]) continue;
      const quelle = audio.createBufferSource();
      quelle.buffer = klaenge[name];
      quelle.connect(audio.destination);
      quelle.start(audio.currentTime + ms / 1000);
      gespielt.push(name);
      if (gespielt.length > 50) gespielt.shift();
    }
  }
  const gespielt = [];

  let bildNr = 0;
  function bild() {
    requestAnimationFrame(bild);
    const stufe = spiel.braucht_bild();
    toeneAbspielen();
    if (stufe === 0 || (stufe === 1 && ++bildNr % 3)) return;   // Effekte: 20 Bilder pro Sekunde reichen
    const daten = spiel.bild();
    const puffer = daten.getBuffer("u8clamped");
    stift.putImageData(new ImageData(puffer.data, B, H), 0, 0);
    puffer.release(); daten.destroy();
    if (spiel.soll_speichern()) sichern();
  }
  groesse();
  $("laden").hidden = true;
  requestAnimationFrame(bild);
  window.tschach = { py, spiel, gespielt, ton: () => audio?.state };          // zum Testen
}

start().catch((e) => {
  console.error(e);
  schritt(1, "Das hat leider nicht geklappt. Bitte mit Internet neu öffnen. (" + String(e.message || e).slice(-160) + ")");
});
