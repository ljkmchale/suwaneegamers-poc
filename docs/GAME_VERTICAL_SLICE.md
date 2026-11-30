# Myrdae: Vertical Slice

A small, finished piece of "the game" built on the walkable Adsuren village. It lives in
the sibling repo `~/Desktop/WorldofMyrdae` (not in this site). The slice proves one loop:
a person gives you an errand, you cross the town, the world complicates it, you resolve
it, and it becomes an entry in your chronicle.

## Running it

```
node scripts/adsuren/dev_server.mjs 3091 <optional-log-file>
```

Then open `http://127.0.0.1:3091/adsuren-walk.html`. For automated tests and screenshots add `?notitle` to skip the title and intro. The server sends `Cache-Control:
no-store` (a stale browser copy of the scripts caused real confusion) and accepts the
page's telemetry at `POST /__diag`. Add `?nodiag` to turn the telemetry off and `?lite`
to turn off ambient occlusion and motes. **F3** shows an fps / held-keys readout.

## What is playable

| Piece | What it is |
|---|---|
| The errand | Peadar (docks) -> Loisa (Falling Fish) -> three Precura at the market -> a fey wisp -> Loisa -> Mollywap (Mage Tower) -> journal with a written chronicle entry |
| Magic | Five cast-time spells with mana, a global cooldown, cast bars that break when you move, projectiles that take time to land. The wisp's slam is an interruptible cast (Counterspell) |
| Hero | Hooded mage with a crystal staff (Blender), third-person camera that stops at walls, wheel zoom, `T` for first person. Legs and upper body animate separately so the hero walks while casting |
| Interface | Unit frames, action bar with cooldown sweeps, cast bar, floating combat text, `!` / `?` quest markers over heads, minimap, XP bar, loot |
| Look | Aerial perspective and valley mist, local-contrast, ambient occlusion, sun shafts, drifting motes, filmic grade with lifted shadows, striped market awnings |
| Sound | Valley theme and 11 effects composed in SoundCraft; synthesised river, wind and birdsong; footsteps that change with the surface (cobble, grass, deck, dirt); music ducks under fights and talk; `N` toggles it |
| Frame | Title screen over a drifting aerial shot, an intro flight down to the hero, first-minute hints, Esc pause and settings (volumes, mouse, FOV, quality, interface size, reduce motion), gamepad |
| Shadows | A real sun shadow map for the hero, drawn onto a clear plane that follows the feet (the town itself is baked) |

Controls: WASD walk, Shift run, drag to look, **E** talk/take, **1-5** spells (**F** spark),
**J** journal, **T** camera, **N** music, **M** map, **Esc** pause. Gamepad: sticks move and look, A talks, X / Y / LB / RB / LT / RT cast, Start pauses.

## Files (WorldofMyrdae)

- `js/adsuren-walk.js`: the engine (baked-light shaders, movement, input, adaptive resolution)
- `js/adsuren-life.js`: townsfolk. `js/adsuren-cine.js`: grading, shafts, camera juice
- `js/adsuren-hero.js`: hero, animation blending, third-person camera
- `js/adsuren-quest.js`: NPCs, dialogue, quest, spells, wisp. `js/adsuren-wow.js`: interface
- `js/adsuren-audio.js`, `js/adsuren-atmos.js` (occlusion, motes, hero shadow), `js/adsuren-ui.js` (title, intro, hints, pause, gamepad), `js/adsuren-diag.js`
- `scripts/adsuren/build_hero.py` (Blender: staff, recoloured outfit, Cast/Release/Hit clips),
  `make_sounds.mjs` (SoundCraft), `pose_lab.py` (render candidate poses), `dev_server.mjs`

## Things learned the hard way

- **This machine is often used over a remote display** (a "Microsoft Remote Display
  Adapter" at 32 Hz). Even an empty page only gets ~32 fps. Frame rate alone is not
  evidence of a slow GPU, so the adaptive scaler only steps down below ~22 fps (median,
  so a one-off stall does not count). Cutting resolution at 32 fps made the town blocky.
- **Remote sessions mangle keyboard events.** A key release can carry no usable key name,
  or be lost. The engine treats an unidentifiable release as "release everything" and
  drops a movement key that has stopped auto-repeating.
- **`camera.getTarget()` is stale while the view is being drawn.** Use `AdsurenWalk.look()`.
  The third-person offset is applied only between Babylon's before/after-camera hooks, and
  the view matrix must be rebuilt (`scene.updateTransformMatrix(true)`) after moving the camera.
- **Never put `;` inside a GLSL `//` comment** in this codebase: Babylon splits lines on it
  and the shader fails to compile.
- A SoundCraft MIDI clip is 960 ticks per quarter note and renders at most about 8 bars.

## Canon boundary

The village, the people, the places and the Precura fruit come from the Adsuren gazetteer
(`content/gazetteer-bodies/adsuren.md`). The errand, the wisp, the Fey Cinder and what the
NPCs say about them are **invented for this slice and are not campaign canon**. The UI says
so. Nothing here goes into the gazetteer, the vault or Myra's knowledge without a DM's
approval (the DMs write the canon; the site only syncs it).

## What still falls short of a AAA release

Townsfolk and wildlife cast no real-time shadows (the town is baked); the hero and townsfolk
are stock CC0 characters with generic faces and no facial animation; there is no voice acting
(the voice stack exists but NPCs are text); animation is Idle / Walk plus three hand-authored
clips, with no run, strafe or jump; one fight and one errand; combat has no enemy variety;
no localisation; no save slots beyond one automatic save.

## Not done

Single-player and single-tab; dialogue is scripted (the full game would use the retrieval
Myra uses, which needs a proxy across origins); three NPCs and one fight; no DM mode, no
roster characters, no sailing; the hero's face is the stock ranger face.
