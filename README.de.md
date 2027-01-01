# Weather Go by Lutarym

[English](README.md) · **Deutsch** · [Français](README.fr.md) · [日本語](README.ja.md)

![Weather Go](docs/Weather-go.png)

Version 1.8.0

Lovelace-Karte für Home Assistant: Passt das Wetter heute zu deiner Aktivität?

Jede Aktivität hat ihre eigene animierte Szene in echtem 3D, und darin läuft das erwartete Wetter:

| Aktivität | Szene |
|---|---|
| `bike` | Eine Fahrt mit wechselnden Szenen: gemütlich rollen, ein Sprint im Stehen, ein Anstieg, eine schnelle geduckte Abfahrt, ein Halt für einen Schluck aus der Flasche und ein lockerer Neustart; die Straße folgt den Hügeln |
| `running` | Ein Läufer mit Hund an der Leine: über Hügel, mit einem Sprung über einen Baumstamm, einer Pause zum Dehnen und Trinken und einem Sprint durch das Zielband mit Konfetti |
| `walking` | Ein Paar, Mann und Frau, geht Hand in Hand über sanfte Hügel: Er stolpert über eine Wurzel, ein Dinosaurier jagt sie (er rennt weg und lässt sie zurück, sie dreht sich um und schimpft mit ihm, bis er schrumpft und sich davonschleicht, dann kommt er etwas verlegen zurück), sie ruhen auf einer Bank, wo er einnickt, bis sie ihn anstupst, sie machen ein Selfie, und am Strand setzen sie sich in den Sand, sie lehnt den Kopf an seine Schulter und sie sehen einem Segelboot und einem Motorboot nach; bei leichtem Regen hält er den Schirm über beide |
| `boating` | Ein Paar im Motorboot: gemütliche Fahrt, schnelle Fahrt über die Wellen und ein ruhiger Abschnitt, vorbei an einer Küste mit Leuchttürmen, Bojen und anderen Booten; Delfine und Möwen begleiten sie |
| `sailing` | Eine Jolle unter vollen Segeln: Sie krängt im Wind, die Segel füllen sich, und in einer Bö lehnt sich der Segler weit hinaus |
| `football` | Ein Stürmer gegen einen Torwart, mit vier Versuchen im Wechsel: ein Tor ins zappelnde Netz, eine Parade, ein Schuss an die Latte, der auf dem eigenen Kopf landet, und ein Lupfer; zwei Fans jubeln |
| `bbq` | Eine ganze Grillrunde im Garten: Der Koch nimmt den Deckel ab, legt Steaks auf den Rost, wendet sie, serviert sie und setzt den Deckel wieder auf; Flammen schlagen hoch und die Steaks bräunen, ein Gast wartet im Stuhl, und am Ende klaut der Hund das oberste Steak |

Das Wetter in der Szene folgt der Vorhersage für 06:00 bis 18:00 Uhr (heute, nach 18:00 Uhr morgen):

- **Regen:** Die Zahl der Tropfen folgt der Menge, die Wolken folgen der Wahrscheinlichkeit, am Boden spritzt es
- **Schnee:** Er fällt statt Regen ab dem Gefrierpunkt und darunter, Boden und Bäume werden weiß
- **Wind:** Bäume neigen sich und schwanken, Regen fällt schräg, Wolken ziehen schneller, dazu Windlinien, Wellen und Schaumkronen auf dem Wasser
- **Temperatur:** warmer Horizont und größere Sonne bei Hitze, Atemwolken und Frost bei Kälte; unter etwa 6 °C werden die Blätter gelb, orange und braun, ab etwa 3 °C fallen sie, um den Gefrierpunkt sind die Laubbäume kahl und die Wiese ist strohfarben (Tannen bleiben grün)
- **Urteil:** Die Figur bewegt sich bei „Ja, los geht's!“ in vollem Tempo, bei „Bedingt möglich“ langsamer und bleibt bei „Besser nicht“ stehen

Passt das Wetter nicht, bleibt die Figur stehen und reagiert auf den Grund:

- **Zu kalt:** hochgezogene Schultern, reibt sich die Oberarme, der Oberkörper zittert leicht, tritt von einem Fuß auf den anderen, Atemwolken im Takt, Frost an den Rändern; der Radfahrer pustet in die Hände
- **Zu heiß:** wischt sich die Stirn, fächelt sich Luft zu, ab und zu läuft ein Schweißtropfen herunter, Hitzeflimmern, warmes Licht
- **Zu windig:** stemmt sich breitbeinig gegen die Böen und schützt die Augen, Blätter fliegen vorbei, der Schirm klappt um, das Großsegel ist gerefft
- **Zu nass:** duckt sich, hält die Hände über den Kopf und tritt auf der Stelle
- **Zu wenig Wind (Segeln):** Die Segel hängen schlaff und flattern

Der Radfahrer hat außerdem zu jedem Grund eine kleine Komödie: Im Sturm fliegt sein Helm weg und dann er samt Rad, das er gegen den Wind zurückschiebt; im Regen fährt ein Auto durch die Pfütze und macht ihn klatschnass, sodass er sich trocken schüttelt; in der Kälte wächst ein Eiszapfen an seiner Nase, bis er ihn wegniest; in der Hitze wächst eine Schweißpfütze und er gießt sich die Flasche über den Kopf. Bei gutem Wetter fährt eine Zeit lang ein Vogel auf seinem Helm mit, und nach dem Trinken macht er einen Wheelie.

Das spazierende Paar hat eigene Komödien: Im Sturm fliegt sein Toupet davon, er bedeckt die Glatze, während sie lacht, und der Wind weht es etwas schief zurück; im Regen hält er den Schirm über sie und wird klatschnass, behält ihn kurz für sich, bis sie die Arme verschränkt, und tritt dann rückwärts in eine Pfütze; bei Kälte oder Schnee kuscheln sie sich aneinander und seine Nase beginnt rot zu leuchten, was sie sehr lustig findet; in der Hitze fächelt er ihr so eifrig Luft zu, dass ihre Eiskugel in seinem Gesicht landet.

Auch die anderen Aktivitäten haben eigene Komödien:

| Aktivität | Sturm | Regen | Kälte | Hitze |
|---|---|---|---|---|
| `running` | der Hund fliegt an der Leine wie ein Drachen | der Hund schüttelt sich trocken | Traben auf der Stelle mit roter Nase | Hände auf den Knien, dann die Flasche über den Kopf |
| `boating` | die Kapitänsmütze fliegt weg und eine große Welle schwappt ins Boot | er schöpft das Boot aus, während sie unter dem Schirm sitzt | ein Pinguin treibt auf einer Eisscholle vorbei und winkt | ein Eimer Meerwasser über den Kopf |
| `sailing` | gerefftes Segel und eine Welle ins Gesicht | er schöpft das Boot aus | der Pinguin auf seiner Scholle | ein Eimer Meerwasser über den Kopf |
| `football` | der Wind weht den Ball zurück auf seinen Kopf | er rutscht in eine Pfütze, der Torwart steht unter einem Schirm | ein Schneemann hütet das Tor und der Ball steckt in einem Eisblock | der Ball schmilzt und der Torwart macht ein Nickerchen |
| `bbq` | Mütze und Sonnenschirm fliegen weg und der Koch flattert am Grill wie eine Fahne | er hält den Schirm über den Grill statt über sich | er wärmt sich den Hintern, bis er raucht | die Flasche über den Kopf, bis es dampft |

Jede Aktivität hat zu jedem Grund eine zweite Komödie. Beide wechseln sich ab:

| Aktivität | Sturm | Regen | Kälte | Hitze |
|---|---|---|---|---|
| `running` | er lehnt flach auf dem Wind, bis der aufhört und er aufs Gesicht fällt | ein Frosch zieht auf seinem Kopf ein | ein Pinguin macht bei seinen Übungen mit | er schmilzt zu einer Pfütze |
| `bike` | eine fliegende Unterhose landet auf seinem Kopf | Schnorchel und Maske, und ein Fisch schwimmt vorbei | sein Atem gefriert zu einem Eisblock | eine Mücke, und er haut sich selbst |
| `walking` | der Schirm hebt sie hoch und er hält sie am Fuß fest | er duscht singend mit Haube und Bürste | eine Schneeballschlacht, und sein Riesenschneeball landet auf dem eigenen Kopf | sie brät ein Ei auf seiner Glatze |
| `boating` | fliegende Unterhose für den Kapitän | es regnet Fische | gefrorener Atem | der Ventilator |
| `sailing` | fliegende Fische klatschen ihm ins Gesicht | eine Dusche an Bord | er schneit ein, bis er ein Schneemann ist | die Mücke |
| `football` | auf dem Wind lehnen | der Schnorchel | der Schneemann | ein Ei, auf dem Boden gebraten |
| `bbq` | fliegende Unterhose | es regnet Fische | der Pinguin macht mit | der Ventilator |

Auch bei gutem Wetter gibt es mehr zu lachen:

- **Laufen:** Der Hund trägt einen viel zu langen Stock und der Läufer muss darüberspringen; ein Bienenschwarm erklärt den Endspurt
- **Radfahren:** vor Freude ausgestreckte Beine bei der Abfahrt und eine Kaugummiblase, die in seinem Gesicht platzt
- **Spazieren:** Ein Bündel Luftballons trägt ihn davon, sie hält ihn am Schuh fest, und ein Vogel zersticht die Ballons einen nach dem anderen; auch ihre Kaugummiblase platzt
- **Bootfahren:** ein Schaf auf Wasserskiern, und er angelt einen alten Stiefel
- **Segeln:** ein fliegender Fisch in der ersten Bö und eine Möwe, die sein Brot stiehlt
- **Fußball:** ein Ball, der wie ein Luftballon davonsaust, und ein Hund, der mit dem Ball wegläuft, sodass er in die Luft tritt und auf dem Hintern landet
- **Grillen:** eine Stichflamme, die das Gesicht des Kochs schwärzt, und eine Ketchupflasche, die das falsche Ziel trifft

Ab und zu zieht je nach Wetter etwas Seltsames im Hintergrund vorbei: ein UFO mit Kuh, ein fliegendes Schwein, ein Huhn auf einem Skateboard, ein Schaf auf einem Springstock, eine vom Sturm verwehte Kuh, Enten unter einem Regenschirm, rutschende Pinguine, ein Schneemann auf Skiern, ein Pinguin im Urlaub und andere.

Bei zu wenig Wind zum Segeln gähnt der Segler und pustet dann selbst ins Segel.

Die Reaktionen blenden weich ein und aus. Der Radfahrer steigt vom Sattel und setzt einen Fuß auf den Boden. Bei „Bedingt möglich“ sind die Effekte schwächer und die Figur bewegt sich weiter.

Das Urteil und die Werte für Regen, Wind und Temperatur stehen in der Szene.

## 3D

Alle sieben Aktivitäten sind als echte 3D-Szenen gezeichnet: runde 3D-Figuren und Gegenstände mit Licht, Schatten und Perspektive. Auf der Bank und beim Selfie dreht sich das Paar zu dir, am Strand gehen sie zum Wasser und sitzen mit Blick aufs Meer. Der Radfahrer fährt auf einer Straße mit Markierungen und Leitpfosten über echte Hügel, mit drehenden Rädern und Kurbeln, Helm und Sonnenbrille. Die Kamera hält die Figuren bei jeder Kartenbreite in der Bildmitte, und die Strecke läuft als nahtlose Schleife. Das 3D zeichnet eine eigene kleine Engine der Karte, ohne fremde Bibliothek. Sie braucht WebGL 2, das aktuelle Browser und die Home-Assistant-App mitbringen. Ohne WebGL 2 zeigt die Karte stattdessen eine einfachere 2D-Szene.

Vorhersage: [Open-Meteo](https://open-meteo.com/) mit dem DWD-Modell ICON, kein API-Schlüssel nötig.
Die Animation pausiert, solange die Karte nicht zu sehen ist, und beachtet die Systemeinstellung für reduzierte Bewegung.

## Installation

1. `weather-go-by-lutarym.js` nach `/config/www/` kopieren
2. Einstellungen > Dashboards > Ressourcen > Ressource hinzufügen
   - URL: `/local/weather-go-by-lutarym.js`
   - Typ: JavaScript-Modul
3. Browser-Cache leeren (Strg+F5)

## Konfiguration

```yaml
type: custom:weather-go-by-lutarym
activity: bike            # bike | running | walking | boating | sailing | football | bbq
lat: 52.52                # optional
lon: 13.405               # optional
title: Mein Titel           # optional, ersetzt die Frage der Aktivität
height: 220               # optional, Kartenhöhe in px (100 bis 800)
```

Optionale Schwellen, jede überschreibt die Vorgabe der Aktivität:

| Schlüssel | Einheit |
|---|---|
| `rain_prob_ideal_max`, `rain_prob_tolerance` | % |
| `rain_amount_ideal_max`, `rain_amount_tolerance` | mm |
| `wind_ideal_max`, `wind_tolerance` | km/h |
| `wind_ideal_min` | km/h, nur beim Segeln (Windbereich) |
| `temp_ideal_min`, `temp_ideal_max`, `temp_tolerance` | °C |

## Größe

Die Karte ist die animierte Szene selbst; Urteil, Tag und die Werte für Regen, Wind und Temperatur stehen darin. In der Abschnittsansicht nimmt sie ab Werk die halbe Breite und 4 Zeilen ein (6 von 12 Spalten, 248 px hoch). Breite (3 bis 12 Spalten) und Höhe (ab 2 Zeilen) lassen sich im Dashboard ändern; die Szene füllt die Karte. Ihr Maßstab folgt der Höhe, und eine schmalere Karte zeigt einen Ausschnitt um die Figur, statt das Bild zu verkleinern. Ohne Zeilen (zum Beispiel in der Masonry-Ansicht) ist die Karte 230 px hoch.

Eine feste Höhe lässt sich auch im visuellen Editor der Karte unter **Anzeige** oder in YAML setzen:

```yaml
height: 220   # px, 100 bis 800; weglassen für automatisch
```

Zeige mit der Maus auf einen Wert, um alle Einzelheiten zu sehen (Minimum und Maximum).

## Demo-Modus

Schalte im visuellen Editor den **Demo-Modus** ein (oder `demo: true`), um jede Szene zu sehen, ohne auf das Wetter zu warten. Die Karte wechselt dann durch Beispielwetter: sonnig, Schauer, Sturm, Starkregen, Frost, Schnee und Hitze (beim Segeln zusätzlich Flaute). Solange der Demo-Modus an ist, wird keine Vorhersage geladen. Oben rechts steht das aktuelle Beispielwetter, und ein schmaler Balken zählt bis zum nächsten Wechsel herunter.

```yaml
demo: true
demo_interval: 20   # Sekunden zwischen den Wetterwechseln, 5 bis 600
```

Die Sturmkomödie des Radfahrers dauert etwa 17 Sekunden; mit einem Abstand von 18 Sekunden oder mehr siehst du sie ganz.

Alle Optionen gibt es auch im visuellen Editor. Sprachen: Deutsch, Englisch, Französisch und Japanisch.

## Lizenz

GNU General Public License v3.0 (GPL-3.0), siehe LICENSE.
