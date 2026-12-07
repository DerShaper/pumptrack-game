# Pumptrack-Game

Pumptrack-Spiel mit realistischer Fahrphysik. Die Strecken kommen aus dem [Flowtrail Planer](https://github.com/DerShaper/trail-tools) (Knopf **Fürs Game** im Bereich *Datei*).

## Starten

```sh
npm install
npm run dev     # Entwicklungsserver, öffnet http://localhost:5173
npm test        # Tests (Vitest)
npm run build   # Typprüfung und Build nach dist/
```

Eine eigene Strecke lädt man, indem man die `.track.json` aus dem Planer ins Browserfenster zieht. Mit `?s=30` hinter der Adresse schaut die Kamera auf Station 30 m, praktisch zum Ansehen der Anlieger.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `src/track/` | Streckenformat `pumptrack-track` und `Track`: Höhe, Steigung, vertikale und horizontale Krümmung, Querneigung an jeder Station, glatt interpoliert |
| `src/physics/` | Fahrphysik: `sim.ts` (Rad und Fahrer als zwei Massen, Pumpen, Abheben, Anlieger), `params.ts` (Startwerte), `bot.ts` (Pump-Bot für Tests) |
| `src/main.ts` | Streckenansicht mit Three.js und Höhenprofil |
| `public/tracks/` | mitgelieferte Strecken, zurzeit der Absberg-Pumptrack |

Die Physik bleibt frei von Grafik und Browser, damit sie testbar ist und später auch für einen Simulator zum Testen von Trailplanungen dient.

## Plan

1. Track-Export im Planer ✓
2. Projekt aufsetzen, Strecke laden und anzeigen ✓
3. Physik ohne Grafik: Rad und Fahrer als zwei Massen, Pumpen über Beinarbeit, Abheben, Kurvenkräfte; mit Tests ✓
4. Seitenansicht zum Abstimmen mit Live-Graphen
5. 3D-Fahren mit Verfolgerkamera, Gamepad als analoge Körperhöhe
6. Rundenzeiten, Geist, Streckenauswahl, Sound
