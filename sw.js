// sw.js - Service Worker: ein kleines Programm, das der Browser im Hintergrund behaelt.
// Es legt alle Dateien auf dem Handy ab und liefert sie danach ohne Internet aus.
// DATEIEN wird von bauen.py eingetragen: Datei -> [Pruefsumme, Groesse].
const DATEIEN = {
 "icon-180.png": [
  "a4286d9d5ce5acb5",
  11912
 ],
 "icon-512.png": [
  "052207fb7946f6eb",
  37169
 ],
 "index.html": [
  "20486f646a2bb393",
  2714
 ],
 "manifest.webmanifest": [
  "cd3670a64e20645f",
  383
 ],
 "pyodide/pygame_ce-2.5.7-cp314-cp314-pyemscripten_2026_0_wasm32.whl": [
  "4113d62cc8dfabb1",
  1528232
 ],
 "pyodide/pyodide-lock.json": [
  "2cad60c3987b59f2",
  467
 ],
 "pyodide/pyodide.asm.mjs": [
  "22514b8be6980e28",
  1250259
 ],
 "pyodide/pyodide.asm.wasm": [
  "e14d49ceca9b4a0e",
  9597892
 ],
 "pyodide/pyodide.mjs": [
  "1bb8cc14f9405aaa",
  17758
 ],
 "pyodide/python_stdlib.zip": [
  "2bd3394a145bfbbe",
  2545550
 ],
 "spiel.zip": [
  "39607810f539fe35",
  2124012
 ],
 "start.mjs": [
  "96631cc51adfc60d",
  5525
 ]
};
const LAGER = "tschach-dateien";
const schluessel = (name) => new URL(name + "?h=" + DATEIEN[name][0], self.registration.scope).href;

async function installieren() {
  const lager = await caches.open(LAGER);
  const alle = Object.keys(DATEIEN);
  const summe = alle.reduce((s, n) => s + DATEIEN[n][1], 0);
  let fertig = 0;
  for (const name of alle) {
    // Unveraenderte Dateien sind schon da: Updates laden nur, was neu ist
    if (!(await lager.match(schluessel(name)))) {
      const antwort = await fetch(schluessel(name), { cache: "no-cache" });
      if (!antwort.ok) throw new Error(name + ": " + antwort.status);
      await lager.put(schluessel(name), antwort);
    }
    fertig += DATEIEN[name][1];
    for (const c of await self.clients.matchAll({ includeUncontrolled: true }))
      c.postMessage({ anteil: fertig / summe });
  }
  await self.skipWaiting();
}

async function aufraeumen() {
  const lager = await caches.open(LAGER);
  const gueltig = new Set(Object.keys(DATEIEN).map(schluessel));
  for (const anfrage of await lager.keys())
    if (!gueltig.has(anfrage.url)) await lager.delete(anfrage);
  await self.clients.claim();
}

self.addEventListener("install", (e) => e.waitUntil(installieren()));
self.addEventListener("activate", (e) => e.waitUntil(aufraeumen()));
self.addEventListener("message", (e) => { if (e.data === "uebernehmen") e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || !url.href.startsWith(self.registration.scope)) return;
  const name = url.href.slice(self.registration.scope.length).split(/[?#]/)[0] || "index.html";
  if (!DATEIEN[name]) return;
  e.respondWith(caches.open(LAGER).then((l) => l.match(schluessel(name))).then((a) => a || fetch(e.request)));
});
