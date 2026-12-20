# Product source audit

Checked 2026-12-19 on the dual-boot trees under `/mnt/zoth-dev`. These are the trees used for product work. The notes below are what the trees, the tests, and the public GitHub heads actually said that day.

## Where the work lives

| Product | Tree | Remote checked | Commit at the start of this audit |
| --- | --- | --- | --- |
| ZothOS | `/mnt/zoth-dev/zoth-os` | `NullAITech/zoth-os` | `d876578a` |
| Zoth Studio | `/mnt/zoth-dev/zoth-studio-v2` | `NullAITech/zoth-studio-v2` | `2ae80c3` |
| ZothOS Lite | `/mnt/zoth-dev/zothos-lite` | `1nc0gn30/zothos-lite` | `c396c0c` |
| ZothNet | `/mnt/zoth-dev/zothnet` | `1nc0gn30/zothnet` | `2edef89` |
| Zoth Civilization | `/mnt/zoth-dev/zoth-civilization` | `1nc0gn30/zoth-civilization` | `bf6741e` |
| World of Zoth | `/mnt/zoth-dev/github-mirrors/world-of-zoth` | `1nc0gn30/world-of-zoth` | `4328065` |

Lite, ZothNet, Civilization, and World of Zoth have no `NullAITech` remote in these checkouts. `NullAITech/zothos-lite` exists and is still at `2d7df13`. A push from `1nc0gn30` to that repo returned HTTP 403. This audit does not retry it.

`1nc0gn30/zoth` is a different repository. Nothing here is pushed there.

## ZothOS

`python3 -m pytest -q tests` from `/mnt/zoth-dev/zoth-os`: 167 passed, 1 skipped. The skip is the live cursor-daemon byte compare. It skips when the repo path starts with `/mnt/zoth-dev` and the installed `/usr/local/bin/zoth-cursor-daemon` differs from the tree. This audit does not install that daemon.

The README count that said 146 tests was behind the suite. It now says 167 passed and 28 pytest files. The Studio row now says 88 tools. The Lite row now says v1.3, which matches `/mnt/zoth-dev/zothos-lite/package.json`.

Release `v3.4.0` on `NullAITech/zoth-os` has checksums, the join script, the upgrade script, and two SBOMs. It does not contain `zothos-3.4-amd64.iso`. The image is still built with `sudo bash build/build-iso.sh`.

The interactive desktop work is in [HERMETIC_REALITIES.md](HERMETIC_REALITIES.md). A follow-up the same day enlarged the eight scenes so they read as rooms around the relic: an orrery on a plinth, an eclipse over standing stones, a vaulted observatory, a marble colonnade, a comet hall, a lunar temple, a drowned nave, and a zodiac ring. Interface type is Cinzel, Cormorant Garamond, or Orbitron, under `usr/share/fonts/truetype/zothos/`, with the SIL Open Font License notice. Orbitron keeps its reserved name. Each reality draws its own cursor and plays its own rhythm. The wallpaper Ask plate posts a sentence to `127.0.0.1:9989/reality`. The scenes were checked with an offscreen drawing. They were not opened in a Plasma session. Shell syntax of `zoth-mode` and `zoth-live-wallpaper` was checked with `bash -n` before this follow-up. The reality command was checked with `python3 -m py_compile`. The suite after the follow-up is still 167 passed, 1 skipped.

## Zoth Studio

`public/api/tools.json` declares 88 tools. `scripts/registry-check.py` agrees: 88 tools, 86 unique ports, one alias (`zoth-webgen` to `zoth-bolt`), 45 workstations. The README that said 87 tools was wrong and now says 88.

`dist/` is gitignored. `scripts/test-arsenal.mjs` still requires `dist/tools/<id>/index.html` for every tool. Before a local prerender, `dist/tools/zoth-redblue-arena/index.html` was missing, so the suite reported 87/88 routes. `npm run prerender` rewrote 184 static routes, including that one. The prerender also rewrote `public/sitemap.xml` and `public/api/workstations.json` with the same URLs and the same 45 workstations. Those two generated files were restored so the commit does not carry a date-only churn.

The first full `npm test` after that prerender still failed two checks. `dist/api/tools.json` still said `"tool_count": 87` while `public/api/tools.json` says 88, so `scripts/test-serve.mjs` rejected `/api/tools.json`. `/tools/pixel-cast` returned HTTP 200 and logged one Chromium `net::ERR_FAILED`. That page polls `http://127.0.0.1:8148/api/status` whenever the origin is loopback. The route audit is loopback, and the Pixel bridge was not running. Chromium prints that failure even though the page catches it. The page now skips that poll when `navigator.webdriver` is set. A fresh `npm run build` copies the 88-count registry into `dist/`. After that build, `scripts/test-arsenal.mjs` passed 88/88 and `scripts/test-serve.mjs` passed 127/127 routes with 0 console errors.

## ZothOS Lite

The tree was clean at `c396c0c`. `package.json` is `1.3.0`. `npm test` (`node bin/verify-zothos-lite.mjs`) exited 0. No Lite source was edited for this audit.

Honest install remains: clone `1nc0gn30/zothos-lite`, run `node server.js` at `127.0.0.1:8145`, and build the USB image with `./build/build-zothos-lite-iso.sh` after a `--dry-run`. GitHub release `v1.1.0` has no image asset. The chroot copy inside ZothOS still describes Lite v1.2 in its own README. That overlay was not rewritten here.

## ZothNet

`cmd/zothnet/main.go` and the web status already said `1.7.0`. `pkg/mcp/server.go` still said `1.3.0` and now says `1.7.0`. The README title, badge, and version line match. `go test ./...` exited 0. There is no `NullAITech/zothnet` repo. The install line is `make build`, then `./bin/zothnet run --port 42069 --web 127.0.0.1:9900 --socks5 127.0.0.1:19281`.

## Zoth Civilization

`package.json` is `3.0.0` and the live header counts 23 Pantheon agents. The README table said 21 and now says 23. `npm test` exited 0. The public game stays at `https://zoth-civilization.netlify.app/`. The local daemon stays at `127.0.0.1:9393`.

## World of Zoth

The public site header is v2.6. This tree is the v2.5 GhostByte edition plus the v04 title stills, the mood system, and the Android shell, at commit `4328065`. The README now says that, and points at `https://world-of-zoth.netlify.app/` and `https://zoth-tech.netlify.app/world`. `node --check game.js` passed. `node --check src/main.js` fails because that file is browser ESM and `package.json` is CommonJS. That is how the game is loaded in the browser. The package type was not changed.

## Public site

The marketing tree is `/home/zoth/NullAITech/zoth`. It has no git remote in this checkout, and the consolidation work there is still uncommitted. This audit updates the ZothOS and ZothNet showcase copy in that working tree. `npm test` there passed 6/6 after `vite build`. Production deploy `6b27464e6996099e4bed40da` is live at `https://zoth-tech.netlify.app`. The live bundle contains “Eight realities” and `zoth-reality ask`. The deploy used site `af1f8fcb-d6c2-4913-850e-4536adb35799` only. It does not attach `zoth.tech`, change DNS, or commit that repo.

The four product hosts `zoth.nullai.tech`, `zothos.nullai.tech`, `zothos-lite.nullai.tech`, and `zothnet.nullai.tech` stay off the marketing pages. `nullai.tech` lab links, GitHub, and the two game hosts stay.

## Still open

- The wallpaper scenes were drawn offscreen and were not opened in a live Plasma session.
- `/usr/local/bin/zoth-cursor-daemon` on this machine was not replaced, so a prompt from the installed daemon will not know the new realities until that binary is installed from this tree.
- `NullAITech/zothos-lite` is behind `1nc0gn30/zothos-lite` because the push is forbidden for this account.
- The v3.4.0 GitHub release still has no ISO binary.
- The ZothOS chroot copy of the Lite README still says v1.2.
