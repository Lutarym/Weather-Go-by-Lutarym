# Weather Go by Lutarym

[English](README.md) · [Deutsch](README.de.md) · **Français** · [日本語](README.ja.md)

![Weather Go](docs/Weather-go.png)

Version 1.8.0

Carte Lovelace pour Home Assistant : la météo convient-elle aujourd’hui à votre activité ?

Chaque activité a sa propre scène animée en vraie 3D, dans laquelle se joue la météo prévue :

| Activité | Scène |
|---|---|
| `bike` | Une balade aux scènes variées : allure tranquille, sprint en danseuse, montée, descente rapide en position aérodynamique, arrêt pour boire à la gourde et redémarrage en douceur ; la route suit les collines |
| `running` | Un coureur avec un chien en laisse : à travers les collines, avec un saut par-dessus un tronc, une pause pour s’étirer et boire, et un sprint à travers le ruban d’arrivée avec des confettis |
| `walking` | Un couple, homme et femme, marche main dans la main sur de douces collines : il trébuche sur une racine, un dinosaure les poursuit (il s’enfuit et la laisse derrière, elle se retourne et le gronde jusqu’à ce qu’il rétrécisse et s’éclipse, puis lui revient un peu gêné), ils se reposent sur un banc où il s’endort jusqu’à ce qu’elle le pousse du doigt, ils prennent un selfie, et à la plage ils s’assoient dans le sable, elle pose la tête sur son épaule et ils regardent passer un voilier et un bateau à moteur ; par pluie légère, il tient le parapluie au-dessus des deux |
| `boating` | Un couple en bateau à moteur : croisière, course rapide sur les vagues et passage tranquille, le long d’une côte avec phares, bouées et autres bateaux ; dauphins et mouettes les accompagnent |
| `sailing` | Un dériveur toutes voiles dehors : il gîte dans le vent, les voiles se gonflent, et dans une rafale le marin se penche loin dehors |
| `football` | Un attaquant contre un gardien, avec quatre tentatives à tour de rôle : un but qui fait trembler le filet, un arrêt, un tir sur la barre qui lui retombe sur la tête, et un lob ; deux supporters applaudissent |
| `bbq` | Toute une grillade au jardin : le cuisinier enlève le couvercle, pose des steaks sur la grille, les retourne, les sert et remet le couvercle ; les flammes montent et les steaks dorent, une invitée attend sur sa chaise, et à la fin le chien vole le steak du dessus |

La météo de la scène suit la prévision de 06:00 à 18:00 (aujourd’hui, ou demain après 18:00) :

- **Pluie :** le nombre de gouttes suit la quantité, les nuages suivent la probabilité, éclaboussures au sol
- **Neige :** tombe à la place de la pluie à partir de zéro et en dessous, le sol et les arbres deviennent blancs
- **Vent :** les arbres penchent et se balancent, la pluie tombe en biais, les nuages vont plus vite, lignes de rafales, vagues et moutons sur l’eau
- **Température :** horizon chaud et soleil plus grand par forte chaleur, buée et givre par temps froid ; sous environ 6 °C les feuilles jaunissent, rougissent et brunissent, dès environ 3 °C elles tombent, vers zéro les feuillus sont nus et la prairie couleur paille (les sapins restent verts)
- **Verdict :** le personnage bouge à pleine allure pour « Oui, c’est parti ! », plus lentement pour « Possible avec réserve », et s’arrête pour « Plutôt pas »

Quand la météo ne convient pas, le personnage s’arrête et réagit à la raison :

- **Trop froid :** épaules remontées, il se frotte les bras, le haut du corps frissonne, il passe d’un pied sur l’autre, buée en rythme, givre sur les bords ; le cycliste souffle dans ses mains
- **Trop chaud :** il s’essuie le front, s’évente, une goutte de sueur coule de temps en temps, air qui vibre, lumière chaude
- **Trop de vent :** jambes écartées, il résiste aux rafales et protège ses yeux, des feuilles volent, le parapluie se retourne, la grand-voile est réduite
- **Trop humide :** il se baisse, met les mains au-dessus de la tête et piétine sur place
- **Pas assez de vent (voile) :** les voiles pendent et battent mollement

Le cycliste a en plus une petite comédie pour chaque raison : dans la tempête, son casque s’envole, puis lui avec son vélo, qu’il ramène en poussant contre le vent ; sous la pluie, une voiture roule dans la flaque et le trempe, il se secoue pour sécher ; dans le froid, un glaçon pousse sur son nez jusqu’à ce qu’il l’éternue ; dans la chaleur, une flaque de sueur grandit et il se verse la gourde sur la tête. Par beau temps, un oiseau voyage un moment sur son casque, et après avoir bu il fait une roue arrière.

Le couple de promeneurs a ses propres comédies : dans la tempête, sa moumoute s’envole, il cache sa calvitie pendant qu’elle rit, et le vent la ramène un peu de travers ; sous la pluie, il tient le parapluie au-dessus d’elle et se fait tremper, le garde un moment pour lui jusqu’à ce qu’elle croise les bras, puis recule dans une flaque ; dans le froid ou la neige, ils se serrent l’un contre l’autre et son nez se met à briller en rouge, ce qu’elle trouve très drôle ; dans la chaleur, il l’évente avec tant de zèle que sa boule de glace lui atterrit au visage.

Les autres activités ont aussi leurs comédies :

| Activité | Tempête | Pluie | Froid | Chaleur |
|---|---|---|---|---|
| `running` | le chien vole au bout de la laisse comme un cerf-volant | le chien s’ébroue | course sur place, nez rouge | mains sur les genoux, puis la gourde sur la tête |
| `boating` | la casquette du capitaine s’envole et une grosse vague embarque | il écope le bateau pendant qu’elle reste sous le parapluie | un pingouin passe sur un glaçon et fait signe | un seau d’eau de mer sur la tête |
| `sailing` | voile réduite et une vague en plein visage | il écope le bateau | le pingouin sur son glaçon | un seau d’eau de mer sur la tête |
| `football` | le vent renvoie le ballon sur sa tête | il glisse dans une flaque, le gardien est sous un parapluie | un bonhomme de neige garde le but et le ballon est pris dans un bloc de glace | le ballon fond et le gardien fait la sieste |
| `bbq` | chapeau et parasol s’envolent et le cuisinier flotte au barbecue comme un drapeau | il tient le parapluie au-dessus du barbecue et non de lui-même | il se réchauffe le derrière jusqu’à ce qu’il fume | la bouteille sur la tête jusqu’à faire de la vapeur |

Chaque activité a une seconde comédie pour chaque raison. Les deux alternent :

| Activité | Tempête | Pluie | Froid | Chaleur |
|---|---|---|---|---|
| `running` | il s’appuie à plat sur le vent jusqu’à ce qu’il cesse et tombe sur le nez | une grenouille s’installe sur sa tête | un pingouin se joint à ses exercices | il fond en flaque |
| `bike` | un caleçon volant atterrit sur sa tête | masque et tuba, et un poisson passe à la nage | son haleine gèle en bloc de glace | un moustique, et il se gifle lui-même |
| `walking` | le parapluie la soulève et il la retient par le pied | il se douche en chantant, avec bonnet et brosse | bataille de boules de neige, et sa boule géante lui retombe sur la tête | elle fait cuire un œuf sur son crâne chauve |
| `boating` | un caleçon volant pour le capitaine | il pleut des poissons | haleine gelée | le ventilateur |
| `sailing` | des poissons volants le giflent | une douche à bord | il est enneigé jusqu’à devenir un bonhomme de neige | le moustique |
| `football` | appuyé sur le vent | le tuba | le bonhomme de neige | un œuf cuit sur le sol |
| `bbq` | caleçon volant | il pleut des poissons | le pingouin se joint à lui | le ventilateur |

Il y a aussi de quoi rire par beau temps :

- **Course :** le chien porte un bâton bien trop long et le coureur doit sauter par-dessus ; un essaim d’abeilles explique le sprint final
- **Vélo :** jambes tendues de joie dans la descente, et une bulle de chewing-gum qui éclate sur son visage
- **Promenade :** un bouquet de ballons l’emporte, elle le retient par la chaussure, et un oiseau crève les ballons un à un ; sa bulle de chewing-gum à elle éclate aussi
- **Bateau :** un mouton sur des skis nautiques, et il pêche une vieille botte
- **Voile :** un poisson volant à la première rafale, et une mouette qui vole son sandwich
- **Football :** un ballon qui file comme une baudruche, et un chien qui part avec le ballon, si bien qu’il tape dans le vide et tombe sur les fesses
- **Barbecue :** un jet de flamme qui noircit le visage du cuisinier, et une bouteille de ketchup qui touche la mauvaise cible

De temps en temps, quelque chose d’étrange passe à l’arrière-plan selon la météo : un OVNI avec une vache, un cochon volant, une poule sur un skateboard, un mouton sur un bâton sauteur, une vache emportée par la tempête, des canards sous un parapluie, des pingouins qui glissent, un bonhomme de neige à skis, un pingouin en vacances et d’autres.

Quand il n’y a pas assez de vent pour naviguer, le marin bâille, puis souffle lui-même dans la voile.

Les réactions apparaissent et disparaissent en douceur. Le cycliste descend de selle et pose un pied à terre. Pour « Possible avec réserve », les effets sont plus légers et le personnage continue de bouger.

Le verdict et les valeurs de pluie, vent et température sont affichés dans la scène.

## 3D

Les sept activités sont dessinées en vraies scènes 3D : personnages et objets arrondis, avec lumière, ombres et perspective. Sur le banc et pour le selfie, le couple se tourne vers vous ; à la plage, ils descendent vers l’eau et s’assoient face à la mer. Le cycliste roule sur une route avec marquages et bornes, sur de vraies collines, avec roues et pédalier qui tournent, casque et lunettes de soleil. La caméra garde les personnages au milieu de l’image quelle que soit la largeur de la carte, et le parcours forme une boucle sans couture. La 3D est dessinée par le petit moteur propre à la carte, sans bibliothèque tierce. Il lui faut WebGL 2, présent dans les navigateurs actuels et l’application Home Assistant. Sans WebGL 2, la carte affiche une scène 2D plus simple.

Prévision : [Open-Meteo](https://open-meteo.com/), modèle ICON du DWD, sans clé API.
L’animation se met en pause quand la carte n’est pas visible et respecte le réglage système de réduction des animations.

## Installation

1. Copier `weather-go-by-lutarym.js` dans `/config/www/`
2. Paramètres > Tableaux de bord > Ressources > Ajouter une ressource
   - URL : `/local/weather-go-by-lutarym.js`
   - Type : module JavaScript
3. Vider le cache du navigateur (Ctrl+F5)

## Configuration

```yaml
type: custom:weather-go-by-lutarym
activity: bike            # bike | running | walking | boating | sailing | football | bbq
lat: 52.52                # facultatif
lon: 13.405               # facultatif
title: Mon titre           # facultatif, remplace la question de l’activité
height: 220               # facultatif, hauteur de la carte en px (100 à 800)
```

Seuils facultatifs, chacun remplace le préréglage de l’activité :

| Clé | Unité |
|---|---|
| `rain_prob_ideal_max`, `rain_prob_tolerance` | % |
| `rain_amount_ideal_max`, `rain_amount_tolerance` | mm |
| `wind_ideal_max`, `wind_tolerance` | km/h |
| `wind_ideal_min` | km/h, seulement pour la voile (plage de vent) |
| `temp_ideal_min`, `temp_ideal_max`, `temp_tolerance` | °C |

## Taille

La carte est la scène animée elle-même ; le verdict, le jour et les valeurs de pluie, vent et température y sont affichés. Dans la vue sections, elle prend par défaut la moitié de la largeur et 4 lignes (6 colonnes sur 12, 248 px de haut). La largeur (3 à 12 colonnes) et la hauteur (2 lignes ou plus) se modifient dans le tableau de bord ; la scène remplit la carte. Son échelle suit la hauteur, et une carte plus étroite montre un extrait autour du personnage au lieu de réduire l’image. Sans lignes (par exemple dans la vue masonry), la carte fait 230 px de haut.

Vous pouvez aussi fixer une hauteur dans l’éditeur visuel sous **Affichage**, ou en YAML :

```yaml
height: 220   # px, 100 à 800 ; omettre pour automatique
```

Survolez une valeur pour voir tous les détails (minimum et maximum).

## Mode démo

Activez le **Mode démo** dans l’éditeur visuel (ou `demo: true`) pour voir chaque scène sans attendre la météo. La carte fait alors défiler des météos d’exemple : soleil, averses, tempête, forte pluie, gel, neige et chaleur (plus calme plat pour la voile). Aucune prévision n’est chargée tant que le mode démo est actif. La météo d’exemple actuelle est affichée en haut à droite, et une fine barre décompte jusqu’au prochain changement.

```yaml
demo: true
demo_interval: 20   # secondes entre les changements de météo, 5 à 600
```

La comédie de la tempête du cycliste dure environ 17 secondes ; choisissez un intervalle de 18 secondes ou plus pour la voir en entier.

Toutes les options existent aussi dans l’éditeur visuel. Langues : allemand, anglais, français et japonais.

## Licence

GNU General Public License v3.0 (GPL-3.0), voir LICENSE.
