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

## Fahren

Pumpen heißt: in der Senke und auf der Abfahrt drücken (Beine strecken), vor der Kuppe entlasten (einknicken).

Schweinehopp: aus dem Stand kurz einsinken und sofort ganz aufstehen (Stick runter und gleich ruckartig nach oben: die Stickgeschwindigkeit ist die Kraft in den Beinen, nur ein richtig schneller Ruck reicht für einen Hop). Das Abfangen lädt Vorspannung, die nach Sekundenbruchteilen verfliegt: aus der gehaltenen Hocke springt er weniger hoch. In der Luft wieder runter, dann zieht der Fahrer das Rad an.

Manual: tief gehen (linker Stick runter) und das Gewicht mit Schwung ganz nach hinten werfen (rechter Stick schnell runter). Der Schwerpunkt wird aus Kopf, Rumpf, Armen, Beinen und Rad einzeln berechnet; langsam zurücksetzen reicht deshalb nie, erst das Abbremsen des Körpers am Ende der Bewegung reißt das Vorderrad hoch. Der Körper beschleunigt und bremst begrenzt (shiftAccel). Nach vorn begrenzen Lenker, Vorbau und Oberrohr: bei Vorlage stoßen Brust bzw. Kopf an, er kommt dann nicht tief bzw. tief nicht weit nach vorn. Arme (2 × 35 cm) und Beine (2 × 46 cm) lassen sich nie weiter als gestreckt ziehen, auch nicht mit Schwung oder auf Steigungen: das begrenzt Verlagerung und Höhe. Wie weit er nach hinten kommt, begrenzen so die gestreckten Arme: nur tief reicht es, den Schwerpunkt knapp hinter die Hinterachse zu bringen, in Grundhaltung oder gestreckt nie; dann mit dem Stick die Balance halten. Ohne Hilfe: bleibt das Gewicht hinten, kippt das Rad weiter. Rad und Fahrer purzeln dann als ein Körper über Reifen, Hintern, Rücken, Schultern, Kopf und Lenker ab (kein Sturz, er hält sich immer fest), mit Schwung auch ganz herum, rückwärts wie vorwärts. Liegt er am Boden, schleift er und bremst; mit Gewicht vor bzw. zurück stützt er sich ab und kann sich so (mit Geschick) wieder auf die Räder bringen. In der Luft dreht Vorlehnen das Rad nach vorn, Zurücklehnen nach hinten; ohne Eingabe hält er es parallel zum Boden. Schief gelandet setzt zuerst ein Rad auf, Stürze gibt es nicht.

| | Gamepad | Tastatur |
| --- | --- | --- |
| Höhe des Oberkörpers (rein senkrecht, Mitte = leicht aufrechte Grundhaltung) | linker Stick hoch/runter (direkt) | – |
| Gewicht vor / zurück | rechter Stick hoch / runter | → / ← (oder D / A) |
| drücken | RT | ↑ oder W |
| entlasten | LT | ↓ oder S |
| neu starten | A | Leertaste oder R |
| Kamera wechseln | Y | C |
| Kamera um den Fahrer drehen / zurück | Steuerkreuz ← → / ↓ | Q E / V |
| Bot fahren lassen | X | B |
| Pause | Start | P oder Esc |

Unten läuft das Höhenprofil im Maßstab 1:1 mit, mit Rad, Fahrer-Schwerpunkt und der Last am Boden.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `src/track/` | Streckenformat `pumptrack-track` und `Track`: Höhe, Steigung, vertikale und horizontale Krümmung, Querneigung an jeder Station, glatt interpoliert |
| `src/physics/` | Fahrphysik: `sim.ts` (Rad und Fahrer als zwei Massen, Pumpen, Abheben, Anlieger), `params.ts` (Startwerte), `bot.ts` (Pump-Bot für Tests) |
| `src/input/` | Gamepad und Tastatur |
| `src/render/` | Strecke, Fahrer und Höhenprofil |
| `src/main.ts` | Spielschleife, Kamera, Anzeige |
| `public/tracks/` | mitgelieferte Strecken, zurzeit der Absberg-Pumptrack |

Die Physik bleibt frei von Grafik und Browser, damit sie testbar ist und später auch für einen Simulator zum Testen von Trailplanungen dient.

## Plan

1. Track-Export im Planer ✓
2. Projekt aufsetzen, Strecke laden und anzeigen ✓
3. Physik ohne Grafik: Rad und Fahrer als zwei Massen, Pumpen über Beinarbeit, Abheben, Kurvenkräfte; mit Tests ✓
4. Fahren in 3D mit Verfolgerkamera, Gamepad als analoge Körperhöhe, Höhenprofil 1:1 ✓
5. Abstimmen: Physikwerte im Spiel einstellbar, Live-Graphen
6. Rundenzeiten, Geist, Streckenauswahl, Sound
