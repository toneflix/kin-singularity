# Art

The pictures in `client/public/art` are rendered for this game in Blender, in the "Animated film" style.

- `faces/ada.webp`: the icon in the browser tab.
- `looks/`: the parts everyone is made of, one folder for each kind of face. `client/src/Portrait.tsx` stacks them:
  - `base-<skin>`: the head and neck with round eyes, a small nose and no hair. 320 by 320.
  - `eyes-`, `nose-` and `iris-`: only what changes from the base.
  - `hair-`, `hathair-` and `beard`: plain grey, so the page can colour them in. `hathair-` is what still shows under a hat.
  - `top-`, `jacket-`, `scarf`, `cap` and the rest: clothes, also plain grey, with gaps where skin is in front.
  - `jacket-raincoat` has its hood down. Umbrellas are drawn by `client/src/Umbrella.tsx`, and gloves only show from head to toe.
  - `<build>-…`: the same for a grown-up from head to toe, 285 by 460. `<build>-skin-` and `<build>-arms-` are what the clothes go over. `bodyhair-`, `bodyhathair-`, `bodycap` and `bodyglasses` fit every build.
- `home/`: empty rooms and furniture, seen from above at an angle, 150 pixels to a metre. `client/src/Inside.tsx` puts them together:
  - `room-<kind>`: an empty room with its door, window and kitchen units.
  - `<thing>-<turn>`: a piece of furniture from each side. 0 has its back to the back wall, and each turn after that is a quarter turn.
  - `…-tint`: the parts that take a colour, in plain grey.
  - `client/src/sprites.ts` says how big each picture is and where it touches the floor. Rendering makes it, so don't edit it by hand.
- `vehicles/<model>-<colour>.webp`: every bicycle, car and boat, 240 by 208. Models and colours are listed in `shared/src/vehicles.ts`.
- `street/`: what moves across the map. `client/src/city/` puts it together:
  - `<body>/<sheet>-<part>.webp`: a person from eight sides, one side in each column and one moment in each row, 60 pixels to a metre. The first column faces the sea and the third faces east. Each part is trimmed to fit, and hair and clothes are plain grey with gaps where something is in front.
  - The sheets are `walk` (standing once, walking 12 times, running 8 times), `ride` (cycling 6 times, a scooter, a seat), `carry` (walking with a baby, 6 times), `on` (getting on a bike, then into a car or boat, 5 times each, and played backwards to get off) and `crawl` (8 times). `bundle` is a wrapped baby.
  - `<model>-<colour>.webp`: a vehicle from 32 sides, starting from the east and turning towards the hills.
  - `tram.webp`: the tram every four metres along its track.
  - `client/src/city/sizes.json` says where each part goes, and `outlines.json` has the edges of everything people can pass behind. Rendering makes both, so don't edit them by hand.
- `saltmere-day.webp` and `saltmere-night.webp`: the city, 1800 by 1125, with empty streets. `…-large.webp` is the same at twice the size, for a closer look. Places on it are listed in `shared/src/places.ts`, and doors, pavements and roads in `shared/src/streets.ts`, so if the picture changes, those positions need to change too. The beach is between the last two piers.

What people can own and the size of each room are listed in `shared/src/belongings.ts`. What people can wear is listed in `shared/src/clothes.ts`. A new garment needs a picture for every face, every build and every body on the street, and a test checks they're all there.
