# Art

The pictures in `client/public/art` are rendered for this game in Blender, in the "Animated film" style.

- `faces/`: portraits, 240 by 240.
- `saltmere-day.webp` and `saltmere-night.webp`: the city, 1800 by 1125. Places on it are listed in `shared/src/places.ts`, so if the picture changes, those positions need to change too.

Someone without a portrait gets their initial. To add one, put `name.webp` in `faces/` and add the name to `DRAWN` in `client/src/bits.tsx`.
