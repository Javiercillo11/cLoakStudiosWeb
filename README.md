# Génesis — cLoak Studios

Experiencia 3D en tiempo real guiada por scroll. Plan completo en [`PLAN.md`](PLAN.md);
contrato visual en [`art-direction/`](art-direction/README.md).

## Arrancar
```bash
npm install
npm run dev      # http://localhost:5180
npm run build && npm run budget
npm run assets   # assets-src/*.glb → public/assets (meshopt + KTX2)
```

## Parámetros de URL
| Parámetro | Efecto |
|---|---|
| `#debug` | Tweakpane + stats-gl; teclas `0`–`9`, `-` (10), `=` (11) saltan de plano |
| `?quality=high\|medium\|low` | Fuerza nivel de calidad |
| `?particles=N` | Fuerza número de partículas |
| `?webgl` | Fuerza el fallback WebGL 2 |
| `?static` | Versión estática (igual que `prefers-reduced-motion`) |

## Estructura
- `src/core` — Renderer (WebGPU→WebGL2, AgX), Timeline (progress 0→1), ScrollController (Lenis + límite de velocidad + bucle), Quality (detect-gpu + DPR adaptativo), CameraRig, StudioEnvironment, Loader, Debug.
- `src/scenes` — Void (0–1), Particles (1–5, compute TSL), Monolith (5–9), Fracture (10–11 + logo).
- `src/materials` — un solo material físico TSL parametrizado por presets.
- `src/post` — MRT + bloom selectivo, DOF, aberración cromática, AgX, grano, viñeta.
- `src/audio` — Web Audio ligado al scroll (drones por acto, one-shots reversibles).
