# Frontend asset register

Audited on 24 December 2026. The production server exposes only the Vite build under apps/web/dist. All illustrations, fonts and icons load locally. The source for applicable license texts is the installed packages at the versions in [package-lock.json](package-lock.json). The build ships [THIRD-PARTY-NOTICES.txt](apps/web/public/THIRD-PARTY-NOTICES.txt) at `/THIRD-PARTY-NOTICES.txt`.

| Asset | Source and use | License or disposition |
|---|---|---|
| [feast.svg](apps/web/public/feast.svg) | Original SVG drawn for this project, using paths, shapes, gradients and a repeating rice pattern. Hero on the landing page. | Project artwork, no external image dependencies. No separate third-party license. |
| [food.svg](apps/web/public/food.svg) | Original nine-tile SVG for dish illustrations. The tile selected from the name is decorative. | Project artwork. The artwork supplies no catalogue, ingredient or safety information. |
| [Mark and Brand](apps/web/src/ui.tsx) | In-repository inline geometric serving dish, sparkle and text. | Project component, no external logo file. Project branding is used for the challenge. |
| DM Sans Variable | [Fontsource DM Sans 5.3.1](https://www.npmjs.com/package/@fontsource-variable/dm-sans/v/5.3.1), normal weight-axis Latin and Latin Extended WOFF2 files. | SIL Open Font License 1.1, DM Sans Project Authors. Unmodified fonts. |
| Fraunces Variable | [Fontsource Fraunces 5.3.2](https://www.npmjs.com/package/@fontsource-variable/fraunces/v/5.3.2), italic weight-axis Latin, Latin Extended and Vietnamese WOFF2 files. | SIL Open Font License 1.1, Fraunces Project Authors. Unmodified fonts. |
| Interface icons | [Lucide React 1.95.0](https://www.npmjs.com/package/lucide-react/v/1.95.0) rendered inline. | ISC with MIT terms for Feather-derived icons. Both notices are included. |
| System fonts, Devanagari fallback and browser voices | Selected by browser or OS. | No OS files or recordings are bundled. |
| feast.jpg, food.jpg and previous screenshots | Earlier documentation described generated photos. No verifiable provenance was supplied. | Both JPEGs removed from the public directory and preserved privately in ignored .local-assets. Historical screenshots under docs/screenshots are also ignored. Do not use them for publication. |

No standalone copyright license for project-authored code or art has been assigned on the owner's behalf. Source files for the two new illustrations contain no embedded raster data or external references.

## Release checks

1. Run `npm ci --include=dev`, `npm run build` and `npm run scan:secrets`. Inspect apps/web/dist for both SVGs, the notices and five WOFF2 files. Confirm no old JPEG or dataset is served.
2. Compare the notice text to the LICENSE files installed for each font, Lucide, React, React DOM, Scheduler, Tailwind CSS and Zod. Refresh the notices and this inventory when package versions change. Preserve all attribution text.
3. Run `npm run test:browser` and inspect the landing page and menu cards. Browser screenshots are local test evidence. For a future demo, capture fresh synthetic examples and inspect them for sensitive details before sharing.
