# CHRONOS — Physics & Sound Observatory

An interactive, zero-dependency physics, artificial life, optics, and generative Web Audio observatory bundled into a single self-contained HTML page.

**Live demo:** https://justsarx.github.io/chronos/

## Modes

- **Gravity (`1`)** — Symplectic Velocity Verlet N-body orbital lab with *Spiral Galaxy*, *Binary Dance*, *Figure-8* three-body choreography, and *Galaxy Merger* presets. Slingshot stars with a live predicted orbital arc, summon a black hole gravity well, or trigger supernova shockwaves.
- **Bioluminescence (`2`)** — Spatial-hash accelerated murmuration & flow-field ecosystem (~1,000 swimmers) with *Abyssal Murmuration*, *Predator & Prey*, *Aurora Whirlpool*, and *Ribbon Gardens* presets. Interactive lure, apex shadow, and nutrient spore blooms.
- **Optics (`3`)** — 2D geometric raytracer with Snell's law refraction, Schlick Fresnel reflections, and 13-band Cauchy chromatic dispersion across *Newton's Cathedral*, *Hall of Mirrors*, *Lens Garden*, and *Dispersion Diamond*. Drag, rotate, or add emitters, prisms, lenses, and mirrors.

## Procedural Audio

100% Web Audio API synthesis (click the canvas once to unlock): stereo hall convolver reverb, ping-pong feedback delay, mode-reactive ambient pad drones, 4 musical scales (*Lydian*, *Pentatonic*, *Dorian*, *Ethereal*), and rate-limited harmonic voices.

## Shortcuts

| Key | Action |
| :--- | :--- |
| `1` / `2` / `3` | Switch mode |
| `Space` | Play / Pause |
| `R` | Reset preset |
| `S` | Save PNG screenshot |
| `M` | Mute / unmute audio |
| `I` | Toggle Inspector drawer |
| `H` / `Esc` | Toggle HUD-free Wallpaper mode |

## Build

```bash
python3 build.py
```

The standalone deployed bundle is checked in as `index.html`.
