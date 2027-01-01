# Art

The pictures in `client/public/art` are rendered for this game in Blender, in the "Animated film" style.

- `faces/`: portraits, 240 by 240.
- `looks/`: parts for characters people create, one folder for each kind of face. `client/src/Portrait.tsx` stacks them:
  - `base-<skin>`: the whole head with round eyes, a small nose and no hair. 320 by 320.
  - `eyes-`, `nose-` and `iris-`: only what changes from the base.
  - `hair-` and `beard`: plain grey, so the page can colour them in.
  - `body-<build>-<outfit>-<skin>` and `bodyhair-`: adults from head to toe, 285 by 460.
- `saltmere-day.webp` and `saltmere-night.webp`: the city, 1800 by 1125. Places on it are listed in `shared/src/places.ts`, so if the picture changes, those positions need to change too.

NPCs who arrive later have no portrait, so they get their initial. To add one, put `name.webp` in `faces/` and add the name to `DRAWN` in `client/src/bits.tsx`.
