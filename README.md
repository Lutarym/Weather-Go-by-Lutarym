# Weather Go by Lutarym

**English** · [Deutsch](README.de.md) · [Français](README.fr.md) · [日本語](README.ja.md)

![Weather Go](docs/Weather-go.png)

Version 1.8.0

Lovelace custom card for Home Assistant: is the weather right for your activity today?

Each activity has its own animated scene in real 3D, and the expected weather plays in it:

| Activity | Scene |
|---|---|
| `bike` | A ride with changing scenes: cruising, a sprint out of the saddle, a climb, a fast tucked descent, a stop for a drink from the bottle and an easy restart; the road follows the hills |
| `running` | A runner with a dog on the leash: over hills, with a leap over a log, a stop to stretch and drink, and a sprint through the finishing tape with confetti |
| `walking` | A couple, man and woman, walking hand in hand over gentle hills: he trips over a root, a dinosaur chases them (he runs off and leaves her behind, she turns round and tells it off until it shrinks and slinks away, then he comes back a little embarrassed), they rest on a bench where he nods off until she pokes him, they take a selfie, and at a beach they sit down in the sand, she leans her head on his shoulder and they watch a sailboat and a motorboat go by; with light rain he holds the umbrella over both |
| `boating` | A couple in a motorboat: cruising, a fast run over the waves and an easy stretch, past a coast with lighthouses, buoys and other boats; dolphins and gulls come along |
| `sailing` | A dinghy under full sail: it heels in the wind, the sails fill, and in a gust the sailor leans far out |
| `football` | A striker against a goalkeeper, with four attempts in turn: a goal into the bulging net, a save, a shot against the bar that lands on his own head, and a chip; two fans cheer |
| `bbq` | A full grilling round in the garden: the cook takes the lid off, lays steaks on the grate, turns them, serves them and puts the lid back on; flames flare up and the steaks brown, a guest waits in her chair, and at the end the dog steals the top steak |

Weather in the scene follows the forecast for 06:00 to 18:00 (today, or tomorrow after 18:00):

- **Rain:** number of drops follows the amount, clouds follow the probability, splashes on the ground
- **Snow:** falls instead of rain at or below freezing, ground and trees turn white
- **Wind:** trees lean and sway, rain falls at an angle, clouds drift faster, gust lines, waves and white caps on the water
- **Temperature:** warm horizon and a larger sun when hot, breath clouds and frost when cold; below about 6 °C the leaves turn yellow, orange and brown, from about 3 °C they fall, around freezing the leaf trees are bare and the meadow is straw coloured (firs stay green)
- **Verdict:** the figure moves at full pace for "Yes", slower for "Maybe", and stops for "Better not"

When the weather is not suitable, the figure stops and reacts to the reason:

- **Too cold:** shoulders drawn up, rubs its upper arms, the upper body shivers finely, steps from foot to foot, breath clouds in rhythm, frost at the edges; the cyclist blows into his hands
- **Too hot:** wipes its forehead, fans some air, a drop of sweat runs down now and then, heat shimmer, warm light
- **Too windy:** leans into the gusts with a wide stance and shields its eyes, leaves fly past, the umbrella turns inside out, the mainsail is reefed
- **Too wet:** ducks, holds its hands over its head and steps on the spot
- **Too little wind (sailing):** sails hang slack and flap

The cyclist also has a little comedy for each reason: in a storm his helmet blows away and then he flies off with his bike, pushing it back in against the wind; in rain a car drives through the puddle and soaks him, so he shakes himself dry; in the cold an icicle grows on his nose until he sneezes it off; in the heat a puddle of sweat grows and he pours his bottle over his head. In good weather a bird rides along on his helmet for a while, and after the drink he pulls a wheelie.

The walking couple has its own comedy: in a storm his toupee flies away, he covers his bald head while she laughs, and the wind blows it back, slightly askew; in rain he holds the umbrella over her and gets soaked, keeps it for himself for a moment until she crosses her arms, then steps back into a puddle; in the cold or snow they huddle together and his nose starts to glow red, which she finds very funny; in the heat he fans her so eagerly that the scoop of her ice cream lands in his face.

The other activities have their own comedy too:

| Activity | Storm | Rain | Cold | Heat |
|---|---|---|---|---|
| `running` | the dog flies on the leash like a kite | the dog shakes itself dry | jogging on the spot with a red nose | hands on the knees, then the bottle over the head |
| `boating` | the captain's cap flies off and a big wave comes aboard | he bails out the boat while she sits under the umbrella | a penguin drifts past on an ice floe and waves | a bucket of sea water over the head |
| `sailing` | reefed sail and a wave in the face | he bails out the boat | the penguin on its floe | a bucket of sea water over the head |
| `football` | the wind blows the ball back onto his head | he slips into a puddle, the keeper stands under an umbrella | a snowman keeps goal and the ball is frozen in a block of ice | the ball melts and the keeper takes a nap |
| `bbq` | hat and parasol fly away and the cook flutters at the grill like a flag | he holds the umbrella over the grill instead of himself | he warms his backside until it smokes | the bottle over the head until it steams |

Every activity has a second comedy for each reason. The two take turns:

| Activity | Storm | Rain | Cold | Heat |
|---|---|---|---|---|
| `running` | he leans flat on the wind until it stops and he falls on his face | a frog moves in on his head | a penguin joins his exercises | he melts into a puddle |
| `bike` | flying underpants land on his head | snorkel and mask, and a fish swims past | his breath freezes into a block of ice | a mosquito, and he slaps himself |
| `walking` | the umbrella lifts her off and he holds on to her foot | he takes a shower with cap and brush, singing | a snowball fight, and his giant snowball lands on his own head | she fries an egg on his bald head |
| `boating` | flying underpants for the captain | it rains fish | frozen breath | the fan |
| `sailing` | flying fish slap him in the face | a shower on board | he is snowed in until he is a snowman | the mosquito |
| `football` | leaning on the wind | the snorkel | the snowman | an egg fried on the ground |
| `bbq` | flying underpants | it rains fish | the penguin joins in | the fan |

There is more to laugh about in good weather as well:

- **Running:** the dog carries a stick that is far too long and the runner has to jump over it; a swarm of bees explains the final sprint
- **Cycling:** legs stretched out for joy on the descent, and a chewing gum bubble that bursts in his face
- **Walking:** a bunch of balloons carries him off, she holds him by the shoe, and a bird pops the balloons one by one; her chewing gum bubble bursts as well
- **Boating:** a sheep on water skis, and he fishes up an old boot
- **Sailing:** a flying fish in the first gust, and a gull that steals his sandwich
- **Football:** a ball that whizzes away like a balloon, and a dog that runs off with the ball so that he kicks into the air and lands on his seat
- **Grilling:** a jet of flame that blackens the cook's face, and a ketchup bottle that hits the wrong target

Now and then something odd passes in the background, depending on the weather: a UFO with a cow, a flying pig, a hen on a skateboard, a sheep on a pogo stick, a cow blown away by the storm, ducks under an umbrella, sliding penguins, a snowman on skis, a penguin on holiday and others.

When there is too little wind for sailing, the sailor yawns and then blows into the sail himself.

Reactions fade in and out smoothly. The cyclist gets off the saddle and puts a foot down. For "Maybe" the effects are lighter and the figure keeps moving.

The verdict and the values for rain, wind and temperature are shown inside the scene.

## 3D

All seven activities are drawn as real 3D scenes: rounded 3D figures and objects with light, shadows and perspective. On the bench and at the selfie the couple turns to face you, at the beach they walk down to the water and sit facing the sea. The cyclist rides on a road with markings and roadside posts over real hills, with turning wheels and cranks, helmet and sunglasses. The camera keeps the figures in the middle of the picture at any card width, and the route runs as a seamless loop. The 3D drawing is done by the card's own small engine, without any third-party library. It needs WebGL 2, which current browsers and the Home Assistant app provide. Without WebGL 2 the card shows a simpler 2D scene instead.

Forecast: [Open-Meteo](https://open-meteo.com/) DWD ICON model, no API key required.
The animation pauses while the card is out of view and respects the system setting for reduced motion.

## Installation

1. Copy `weather-go-by-lutarym.js` to `/config/www/`
2. Settings > Dashboards > Resources > Add resource
   - URL: `/local/weather-go-by-lutarym.js`
   - Type: JavaScript Module
3. Clear your browser cache (Ctrl+F5)

## Configuration

```yaml
type: custom:weather-go-by-lutarym
activity: bike            # bike | running | walking | boating | sailing | football | bbq
lat: 52.52                # optional
lon: 13.405               # optional
title: My Title           # optional, replaces the activity's question
height: 220               # optional, card height in px (100 to 800)
```

Optional thresholds, each overrides the activity preset:

| Key | Unit |
|---|---|
| `rain_prob_ideal_max`, `rain_prob_tolerance` | % |
| `rain_amount_ideal_max`, `rain_amount_tolerance` | mm |
| `wind_ideal_max`, `wind_tolerance` | km/h |
| `wind_ideal_min` | km/h, only for sailing (wind range) |
| `temp_ideal_min`, `temp_ideal_max`, `temp_tolerance` | °C |

## Size

The card is the animated scene itself; verdict, day and the values for rain, wind and temperature are shown inside it. In the sections view it takes half the width and 4 rows by default (6 of 12 columns, 248 px high). Width (3 to 12 columns) and height (2 rows or more) can be changed in the dashboard; the scene fills the card. Its scale follows the height, and a narrower card shows a cut-out around the figure instead of shrinking the picture. Without rows (for example in the masonry view) the card is 230 px high.

You can also set a fixed height in the card's visual editor under **Display**, or in YAML:

```yaml
height: 220   # px, 100 to 800; leave out for automatic
```

Hover a value to see all details (minimum and maximum).

## Demo mode

Switch on **Demo mode** in the visual editor (or `demo: true`) to see every scene without waiting for the weather. The card then cycles through sample weather: sunny, showers, storm, heavy rain, frost, snow and heat (plus calm for sailing). No forecast is loaded while demo mode is on. The top right shows the current sample weather and a thin bar counts down to the next change.

```yaml
demo: true
demo_interval: 20   # seconds between weather changes, 5 to 600
```

The storm comedy of the cyclist takes about 17 seconds; use an interval of 18 seconds or more to see it in full.

All options are also available in the visual editor. Languages: German, English, French and Japanese.

## License

GNU General Public License v3.0 (GPL-3.0), see LICENSE.
