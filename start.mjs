// start.mjs - Verbindet das Python-Spiel mit dem Handy-Browser.
// Pyodide = Python, das im Browser laeuft. Python zeichnet ein Bild, hier kommt es auf den Bildschirm.

const $ = (id) => document.getElementById(id);
const balken = $("balken").firstElementChild;
const SPEICHER = "tschach-spielstand";
const SCHAERFE = 2;                       // Bildpunkte pro pt (3 waere schaerfer, aber langsamer)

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
    const r = $("rahmen");
    const b = Math.min(r.clientWidth, Math.round(r.clientHeight * 0.62)), h = r.clientHeight;
    if (r.clientWidth > r.clientHeight && r.clientHeight < 500) return;   // quer: Hinweis ist zu sehen
    if (b * SCHAERFE === B && h * SCHAERFE === H) return;
    B = b * SCHAERFE; H = h * SCHAERFE;
    canvas.width = B; canvas.height = H;
    canvas.style.width = b + "px"; canvas.style.height = h + "px";
    spiel.groesse(B, H, SCHAERFE, localStorage.getItem(SPEICHER) || "");
  }

  function sichern() {
    const daten = spiel.speichern();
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
  document.addEventListener("visibilitychange", () => { if (document.hidden) sichern(); });
  addEventListener("pagehide", sichern);

  let bildNr = 0;
  function bild() {
    requestAnimationFrame(bild);
    const stufe = spiel.braucht_bild();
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
  window.tschach = { py, spiel };          // zum Testen
}

start().catch((e) => {
  console.error(e);
  schritt(1, "Das hat leider nicht geklappt. Bitte mit Internet neu öffnen. (" + String(e.message || e).slice(-160) + ")");
});
