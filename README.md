# Activity Party Framework (Magyar Kiadás • Raspberry Pi 4)

Self-hosted, LAN-first **Hungarian Activity** party-game framework built with **Node.js + TypeScript + Socket.IO + Svelte 5**.

- **TV Display (`/tv`):** Traditional **Activity Professional** red-and-white oval board (SVG, pluggable via `BoardTheme` registry for future Modern Look themes), QR code lobby, live mirrored drawing canvas, countdown timer, and zero-asset Web Audio soundboard.
- **Mobile Controller (`/play`):** Zero-install browser controller via QR code with session persistence (survives phone sleep), live touch drawing pad with enforced digital handicaps, user-judged rounds, and a **Host Drawer** supporting **20-step Undo/Rollback** and **mid-game rule injection**.
- **Extensible Strategy & Plugin Rule Framework:** Swap Scoring Strategies (`Klasszikus 3/4/5`, `Idő-licit`), Board Strategies, Word Providers (`data/packs/*.json` + dynamic `Abszurd Kombó Generátor`), and composable Rule Plugins (`Vakrajz`, `Törlődő tinta`, `Egy vonal`, `5-szó limit`, `3 szobor`, `Büntetőpont`, `Rablás`) at game start, mid-game, or randomized per round / `S` tile.

---

## Quick Start (Local Development)

```bash
npm install
npm run dev
```

- TV Display: `http://localhost:5173/tv`
- Mobile Controller: `http://localhost:5173/play`
- Production build & run on port `8080`:
  ```bash
  npm run build
  npm start
  ```

## Running Tests

```bash
npm test
npm run typecheck
```

---

## Deploying to Raspberry Pi 4 (GitHub Actions + GHCR + Docker Compose)

Push to `main` triggers [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):
1. Runs `npm ci`, `npm test`, and `npm run build`.
2. Cross-builds a single `linux/arm64` Docker image (`ghcr.io/<OWNER>/activity:latest`).
3. Ensures the shared Docker network `proxy` exists, copies `docker-compose.yml` to `~/activity/` on your Pi, then runs `docker compose pull && docker compose up -d`.
4. The Activity container joins `proxy` so the Caddy container in the Spender stack can reach it at `activity:8080`. Add `activity.csirmaz.com` to DNS pointing to your Pi.

Required GitHub repository secrets/variables (same convention as your Pi deploys):
- **Secrets:** `HOST`, `PORT`, `USER`, `SSH_KEY`
- **Variables:** `OWNER`, optional `PUBLIC_URL` (defaults to `https://activity.csirmaz.com`)

The Spender deployment must also connect Caddy to the external Docker network `proxy` and add a Caddy route for `activity.csirmaz.com`.

---

## Extending the Framework

### Adding a New Rule Plugin (Strategy Pattern)
1. Create a new file in `packages/server/src/engine/rules/` implementing `IRulePlugin`.
2. Register it in `STARTER_RULE_PLUGINS` (`packages/server/src/engine/rules/index.ts`).
3. It automatically appears in the Lobby, Mid-Game Host Drawer, Randomizer, TV callouts, and Canvas enforcement.

### Adding a Custom Hungarian Word Pack (No Rebuild Needed!)
Drop any `.json` file matching the schema into `data/packs/` locally or `~/activity/custom-packs/` on your Raspberry Pi and restart the container:

```json
{
  "id": "barati-tarsasag",
  "nameHu": "Belsős Poénok",
  "descriptionHu": "Saját feladványok a csapatnak",
  "entries": [
    {
      "word": "pénteki túlélő üzemmód",
      "difficultyByMode": { "draw": 3, "explain": 4, "mime": 5 },
      "category": "Belsős"
    }
  ]
}
```

Legacy entries with a single `"difficulty": 4` are still supported (and can be combined with `"difficultyByMode"` to override specific modes).

### Adding a Modern TV Board Look
Create a Svelte 5 component implementing `BoardRendererProps` in `packages/client/src/lib/board-themes/` and register it in `BOARD_THEMES` (`registry.ts`) — the Host Drawer's theme switcher picks it up automatically.
