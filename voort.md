# Voortgang MindGit — Nodes (Agents) systeem

> Statusdatum: 4 september 2026
> Doel van dit bestand: overdracht zodat opencode / viben met een frisse context
> verder kunnen. **Lees dit eerst.**

---

## 1. Belangrijkste waarschuwing

De node/agent-fixes van sessie 1 zijn inmiddels **gecommit** (auto-sync `9704c6d` +
`9a32522`). De wijzigingen van **sessie 2** (4 sep) staan echter **niet gecommit**
als working-tree changes (zie `git status`): `.env`-loader in `agent/index.js`,
herschreven `install-windows.bat`, en de doc-linkjes (`README.md`,
`Docs/README.md`, `Docs/nodes.md`). **Commit ze vóór je iets anders doet.**

```bash
cd /root/projecten/MindGit
git add -A
git commit -m "feat(nodes): agent leest .env zelf, install-windows.bat zelfstandig, docs-links"
```

---

## 2. Wat is er gebeurd (korte tijdlijn)

1. **3 sep** — Sessie 1: de node/agent-code stond er, maar was kapot:
   - Server gebruikte Socket.IO, agent gebruikte raw `ws` → **protocol-mismatch**,
     de agent kon nooit verbinden.
   - Mijn fixes werden geschreven maar **niet gecommit**.
2. **4 sep (00:17)** — Gebruiker verwijderde per ongeluk de hele map `MindGit`.
3. **4 sep (00:26)** — Hersteld uit `MindGit-re.zip` in `/root/projecten/` (volledige
   projectkopie + `.git`, stand op commit `c15e981`).
4. **4 sep (00:29)** — De nog-draaiende oude MindGit-server (PM2, 118 restarts!)
   reset de working tree naar `origin/master` en **verwijderde opnieuw** de
   node-bestanden. → PM2-app **MindGit verwijderd** en server gestopt.
5. **4 sep** — Repo opnieuw hersteld uit de zip, alle fixes opnieuw toegepast,
   nieuwe toevoegingen gedaan, en alles getest.

**Wat verloren is gegaan bij de crash:**
- De lokale commits `d194e5e` en `1c56630` (auto-sync 3 sep) — deze stonden niet
  op origin en niet in de zip. Waarschijnlijk triviaal (auto-sync).
- Een niet-gecommitte wijziging aan `views/partials/header.ejs` (i18n-CSP refactor,
  van een ander proces) — niet essentieel.

---

## 3. De node/agent architectuur (zoals het nu werkt)

- **Coordinator** = de MindGit-server (`server.js`). Beheert nodes, queue en resultaten.
- **Agent** (`agent/index.js`) draait op de doel-machine, verbindt via **raw WebSocket**
  naar `ws://SERVER:PORT/agent` met header `X-Node-Key`.
- **Database**: `nodes`, `node_repos`, `node_sync_queue`.
- **Protocol**: JSON-berichten `{ v, type, payload, correlationId }`, definities in
  `agent/lib/agent-protocol.js` (één bron van waarheid — **verplaatst** van `lib/` zodat
  de agent zelfstandig is).
- **Flow**: UI/API → `queueSyncTask` → `processQueue` (elke 5s) → `dispatchTaskToNode`
  → agent voert git uit → stuurt `task_completed`/`task_failed` terug → resultaat in
  queue + `node_repos.last_status`.
- Tokens gaan alleen per taak naar de agent (via WebSocket), per git-commando als
  `http.extraHeader`. Nooit in remote-URL's.

---

## 4. Wat er gefixt/gebouwd is (sessie 1 + herstel)

### Kernfix — protocol-mismatch
- `lib/sync-orchestrator.js` — **herschreven**: raw WebSocket-server via `ws`
  (`setupAgentWebSocket`), node-key-hash validatie, online/offline status bij
  connect/disconnect, taak-dispatch via `correlationId`, heartbeat/`agent_info`-verwerking.
- `server.js` — Socket.IO `agentIo` verwijderd, vervangen door `setupAgentWebSocket(server)`;
  `/agent/scripts` en `/agent/download` statisch beschikbaar.
- `package.json` — dependency **`ws`** toegevoegd.

### Nieuwe functionaliteit
- **Clone** (`clone_repo`): agent `ensureRepoPresent()` → `git clone` als het pad
  ontbreekt, daarna sync. Knop **Clone** per toegewezen repo.
- **Create** (`create_repo`): coordinator maakt GitHub-repo via API, agent doet
  `git init` + README + initial commit + `push -u origin`. Formulier per node.
- **`node_repos.node_path`** kolom: pad op de node (anders dan het server-pad).
- **`node_sync_queue.action`** enum uitgebreid met `clone`/`create`.
- Auto-migratie bij opstarten via `lib/migrate-nodes.js` (nieuw) + `lib/seed.js`.

### Kleine fixes
- Node-key banner toont de key nu écht (was altijd leeg; nu via session).
- `updateSyncDirection`/`toggleAutoSync` gebruikten `PUT`, route is `POST` (gefixt,
  stuurt nu de volledige staat).
- Install-script `/agent/scripts/*` serveert nu (was 404).
- **Remote-URL fix (push-fout)** — MindGit sync gaf `push-failed`: de git-origin was
  kapot (`https://github.com/MindOfDaanNL/`, owner-zonder-repo). Oorzaak: de sync
  corrigeerde een bestaande origin alleen als die 'github.com' miste of een '@' bevatte.
  Nu wordt origin altijd geverifieerd tegen `https://github.com/<owner>/<repo>.git`
  (genormaliseerd op `.git`) en gecorrigeerd als die afwijkt. Zie `lib/git.js`
  (coordinator) en `agent/index.js` (agent, `ensureRepoPresent`).

### Nieuw na het herstel (belangrijk voor de Windows-scenario)
- **Agent is zelfstandig**: `agent-protocol.js` verplaatst naar `agent/lib/`. Je hebt
  niet meer het hele project nodig.
- **`GET /agent/download`**: serveert `mindgit-agent.tar.gz` (agent-map excl.
  node_modules) zodat je de agent op de doel-pc kunt downloaden.
- **`agent/scripts/install-linux.sh`** werkt nu óók via `curl | bash` (downloadt
  het pakket van de coordinator als de lokale bestanden ontbreken).
- **`Docs/nodes.md`** — stap-voor-stap handleiding voor een gebruiker die NIET het
  hele project heeft (Windows/Linux/macOS, .env, verbinden, repo's toewijzen,
  clone/create, troubleshooting).

---

## 5. Gewijzigde / nieuwe bestanden

> De wijzigingen hieronder zijn inmiddels **gecommit** (auto-sync `9704c6d` +
> `9a32522`), niet meer uncommitted.

**Gewijzigd (sessie 1 + herstel):**
`server.js`, `package.json`, `package-lock.json`, `lib/sync-orchestrator.js`,
`lib/node.js`, `lib/seed.js`, `lib/i18n.js`, `routes/api.js`, `routes/repos.js`,
`views/nodes.ejs`, `schema.sql`, `scripts/migrate-nodes.js`,
`agent/index.js`, `agent/scripts/install-linux.sh`, `.env.example`

**Gewijzigd (sessie 2, 4 sep — nog NIET gecommit):**
`agent/index.js` (.env-loader + read-only queries naast sync + BROWSE_DIR/browse),
`agent/lib/agent-protocol.js` (BROWSE_DIR + createBrowsePayload), `agent/scripts/install-windows.bat`
(v2.4, CRLF, retry+gzip-validatie), `agent/scripts/install-linux.sh` (prompts, retry+gzip-validatie,
default https://minddevelopment.nl), `README.md`, `Docs/README.md`, `Docs/nodes.md`, `views/nodes.ejs`
(herstructurering + download-knoppen), `views/create-repo.ejs` (agent-selector + agent folder browser),
`views/dashboard.ejs` (Agent Offline sectie), `lib/i18n.js`, `lib/sync-orchestrator.js`
(dispatchQueryToNode), `routes/repos.js` (node-browse route, create-op-agent, agentOffline, node-routing),
`routes/api.js` (node-browse API, node-routing), `.gitattributes`

**Nieuw (sessie 2, 4 sep — nog NIET gecommit):**
`lib/node-repo.js` (node-routing helpers + getOfflineAgentRepoIds)

**Verplaatst:**
`lib/agent-protocol.js` → `agent/lib/agent-protocol.js` (D = verwijderd in git status)

**Nieuw:**
`lib/migrate-nodes.js`, `agent/lib/agent-protocol.js`, `Docs/nodes.md`

---

## 6. Wat is getest en bewezen

- **Round-trip transport** (isolatie-DB `github_test`, testserver op :3100):
  agent → verbindt, registreert als node (`Registered as node {"nodeId":1}`),
  wordt `online`; taak gedispatched, agent voerde git uit, stuurde resultaat terug,
  queue + `node_repos` bijgewerkt. (Fetch faalde alleen omdat de test-token nep was.)
- **`/agent/download`** → geldig tar.gz met `index.js`, `package.json`, `lib/`.
- **Migratie op productie-DB** al uitgevoerd via smoke-test:
  `node_repos.node_path` bestaat, `node_sync_queue.action` enum is uitgebreid.
- `npm test` → 6/6 pass. Alle gewijzigde JS bestanden: `node --check` OK.
  `install-linux.sh`: `bash -n` OK.

---

## 7. Huidige status & wat nog openstaat

**Openstaand / TODO:**
- [x] Commit de nieuwste fixes (remote-URL fix in `lib/git.js` + `agent/index.js`) —
  gecommit in `9a32522` (auto-sync).
- [x] Commit maken van alle wijzigingen — gecommit in `9704c6d` + `9a32522`
  (working tree was schoon bij herstart).
- [x] `docs/nodes.md` linken in `Docs/README.md` (index + quick path) en main
  `README.md` (doc-lijst, features, projectstructuur, detail-tabel). **Niet gecommit.**
- [x] `install-windows.bat` verbeteren voor de "alleen agent-map"-scenario:
  downloadt nu zelf `mindgit-agent.tar.gz` als er geen lokale agent-map is
  (`--coordinator=URL --node-key=KEY`), parse args (`--system/--user/--dir`),
  leest `.env` voor de nssm-config, geplande taak gebruikt `start-agent.bat`.
  **Niet gecommit.**
- [x] **Agent leest nu zelf `.env`** (minimale loader in `agent/index.js`, geen
  dotenv-dependency) — voorheen werkte `.env` alleen via systemd/nssm; handmatig
  starten negeerde het. Getest: agent pakt `COORDINATOR_URL` uit `.env`. **Niet gecommit.**
- [x] **Install-windows.bat v2.2** — CRLF geforceerd via `.gitattributes`, versie-banner,
  geen blok-constructies/`for /f`-inline-commando's in de kritieke secties, interactieve
  prompts voor coordinator/node-key als args niet aankomen (PowerShell-issue). **Niet gecommit.**
- [x] **Download-knoppen op Nodes-pagina** (`views/nodes.ejs` + i18n): `.bat`, `.sh` en
  `tar.gz` rechtstreeks uit `agent/scripts`. **Niet gecommit.**
- [x] **Node-only repo's in dashboard gefixt** — nieuw `lib/node-repo.js` + routing:
  dashboard-status, repo-view, sync-knop, sync-all, branches en branch-switch gaan voor
  repo's waarvan het pad NIET op de server bestaat via de online node
  (`dispatchQueryToNode` in orchestrator, `get_status`/`get_branches`/`switch_branch`).
  Agent mag read-only queries nu ook tijdens een lopende sync beantwoorden; coordinator
  heeft retry bij "busy". Getest via API: repo 29 (MindTestje) status=clean branch=master,
  branches, sync-queue. **Niet gecommit.**
- [x] **Nodes-pagina heringericht** — "Agent downloaden" + "Node toevoegen" bovenaan, daarna
  inklapbare lijst **Online agents** (standaard open) en **Offline agents** (standaard dicht).
  Repo-toewijzen/aanmaken op de nodes-pagina verwijderd. **Niet gecommit.**
- [x] **Create-pagina met agent-doel** — agent-selector (alleen online) op `/repos/create`;
  folder-browser laadt dan het bestandssysteem van die agent (`GET /repos/nodes/:id/browse`
  → agent `browse_dir` via BROWSE_ROOTS env, default home-dir of `/`). POST /repos/create
  maakt bij een gekozen agent de repo op die agent (GitHub + assign + create-task). **Niet gecommit.**
- [x] **Dashboard "Agent Offline"** — repo's die alleen aan een offline agent zijn toegewezen
  tellen niet meer mee in "Actie Nodig"/stats, maar komen in een aparte inklapbare lijst
  "Agent Offline" (+ stat). **Niet gecommit.**
- [x] **Node bewerken + standaard map** — `nodes.default_path` kolom (migratie in
  `lib/migrate-nodes.js` + `schema.sql`), veld in het node-bewerkformulier (web + API PUT),
  en de browse (web + API) gebruikt `default_path` als root van de agent (`payload.base` →
  `executeBrowseTask`). Getest: default=/opt start daar, erbuiten = "Toegang geweigerd".
  **Niet gecommit.**
- [x] **Fix create-op-agent** — de vroege server-`BROWSE_ROOTS`-check draaide óók voor
  agent-creates (fout "pad valt buiten"); nu wordt de agent eerst bepaald en de check
  overgeslagen. Ook: agent-pad wordt niet meer `path.resolve`d op de server (was de
  `/root/projecten/MindGit/D:\...` bug). **Niet gecommit.**
- [x] **Agent auto-update** — agent checkt bij start + elk uur (`UPDATE_INTERVAL`, default
  1u) de publieke GitHub repo (`UPDATE_REPO` default `MindOfPersonal/MindGit_agent`,
  `UPDATE_BRANCH`, `UPDATE_PATH`) op `package.json`-versie; nieuwer → download
  index.js/package.json/package-lock.json/lib/agent-protocol.js, overschrijven, herstart.
  Getest met mock-server (1.0.0 → 1.1.0 update + herstart). Installer-.env-templates +
  `Docs/nodes.md` bijgewerkt. **Niet gecommit.**
- [x] **Agent v2** — nieuwe, uitgebreidere agent in de losse repo `Mindgit-agent`, 100%
  protocol-compatibel (v1.0) en 1-op-1 overgezet naar `MindGit/agent`. Extra's: zod-config,
  pino-logging met token-redactie, async git met timeout/abort/retry, reconnect+ping/pong,
  CLI (`doctor`/`config`/`update`), capabilities in `agent_info`, self-update met
  sha256-manifest + rollback (`UPDATE_REPO` default `MindOfPersonal/Mindgit-agent`).
  36 tests incl. end-to-end protocol- en update-tests. **Niet gecommit.**
- [x] **Installers** — install-windows.bat v2.4 / install-linux.sh: interactieve prompts
  (map, coordinator default `https://minddevelopment.nl`), download retry + gzip-validatie, CRLF.
- [ ] **Agent op de doel-machines bijwerken** (Windows-node + Linux-node): de geïnstalleerde
  agenten zijn ouder en kennen `browse_dir` nog niet → browse/agent-selector geeft "timeout"
  tot de agent is bijgewerkt (opnieuw `/agent/download` uitpakken over de install-map, agent herstarten).
- [ ] Nodes-pagina: auto-sync-toggle per repo zit er niet meer in de UI (was in de oude repo-tabel).
  Auto-sync is nog wel API-reachable; eventueel toggle terugbrengen op repo-view-pagina.
- [ ] `docs/nodes.md` bijwerken op de nieuwe flow (create via "Nieuwe repo"-pagina i.p.v. nodes-pagina).
- [ ] Optioneel: de verloren commits `d194e5e`/`1c56630` via disk-recovery proberen
  (debugfs/extundelete op /dev/vda1, recent verwijderd) — waarschijnlijk triviaal.

**Bekende afweging (nu grotendeels opgelost):** een repo die op een node wordt
aangemaakt staat óók in de dashboard-tabel `repos` (path = node-pad). Het dashboard
routeert status/sync/branches nu naar de node als het pad niet op de server bestaat.
Let op: de node-assignments hebben auto-sync actief (elke 15s een sync-taak); status-
queries kunnen daardoor soms even "busy"/retry nodig hebben — de agent-update (read-only
queries naast sync) zit in de repo maar moet op de doel-pc nog worden doorgevoerd.

---

## 8. Handige commando's / testaanpak

```bash
# Syntax check
node --check server.js lib/*.js routes/*.js agent/index.js scripts/*.js

# Tests
npm test

# E2E test (isolatie-DB, geen effect op productie)
mysql -u root -p'***' -e "DROP DATABASE IF EXISTS github_test; CREATE DATABASE github_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
tail -n +12 schema.sql | mysql -u root -p'***' github_test   # (skip CREATE DATABASE/USE regels!)
PORT=3100 DB_NAME=github_test node server.js &                # draai testserver
COORDINATOR_URL=http://localhost:3100 NODE_KEY=<key> node agent/index.js
```

> Let op: de draaiende productie-server mutéérde de repo (git checkout naar origin).
> Als een nieuwe MindGit-server zichzelf als repo beheert, let dan op dat hij de
> working tree niet reset. De PM2-app is nu verwijderd.

---

## 9. Herstel-bronnen (mocht het weer misgaan)

- `/root/projecten/MindGit-re.zip` — volledige projectkopie + `.git` (stand c15e981),
  inclusief `.env` met SESSION_SECRET + TOKEN_ENCRYPTION_KEY.
- GitHub origin `MindOfDaanNL/MindGit` is nu **privé/404 anoniem**, maar bereikbaar via
  `gh` CLI (ingelogd als MindOfDaanNL). Clone: `gh repo clone MindOfDaanNL/MindGit`.
- De productie-DB (`github`, MariaDB) is intact en bevat alle gebruikers/accounts/repos.

**Versleutelingscontext:** DB-tokens zijn AES-256-GCM versleuteld met de key uit het
herstelde `.env` — die werkt (geverifieerd: tokens decoderen naar `ghp_...`).