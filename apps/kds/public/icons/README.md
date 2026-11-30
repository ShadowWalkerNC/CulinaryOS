# PWA Icons (Concept 1 Version B)

Masters live in `public/brand/concept-1/` (`c1-b-app.svg`, `c1-b-maskable.svg`).
PNGs render offline with headless Edge at 512x512, then PIL LANCZOS downscales
to 192 and 180. Re-run both screenshots plus the downscale step together so the
set never drifts from the masters.

Required files in this folder:
- pwa-192x192.png (192x192, purpose any)
- pwa-512x512.png (512x512, purpose any)
- maskable-512x512.png (512x512, purpose maskable, artwork inside the 80% safe zone)

Plus `../apple-touch-icon.png` (180x180) at the public root.
