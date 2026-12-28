# Dev Squad portfolio readiness

This is the approved toolchain and asset gate for the first portfolio build, not the finished portfolio.

## Commands

```powershell
npm ci
npm run build
npm run check
npm run preview -- --port 5179
```

## Verified toolchain

- React 19.1.1 / React DOM 19.1.1
- TypeScript 5.9.2
- Vite 7.1.3 with `@vitejs/plugin-react` 5.0.1
- Locked dependency graph in `package-lock.json`
- Local-only Vite host `127.0.0.1`

## Approved asset

`public/bedroom-reference.png` is the approved 1672×941 bedroom artwork from project `05c0dc7d-984b-4ba0-99f4-9e090f99f912`. Its SHA-256 is asserted by `scripts/check-readiness.mjs`.

## Deliberate limit

The page is a readiness shell: artwork, responsive layout, focus state and design-reference acknowledgement. The full portfolio experience, room hotspots and provider-driven build remain unbuilt until owner approval.
