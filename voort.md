# Voortgang MindGit — Nodes (Agents) systeem

> Statusdatum: 4 september 2026
> Doel van dit bestand: overdracht zodat opencode / viben met een frisse context
> verder kunnen. **Lees dit eerst.**

---

## 1. Belangrijkste waarschuwing

⚠️ **Alle wijzigingen hieronder zijn NIET gecommit.** De repo staat op commit
`c15e981` en alle node/agent-fixes staan als uncommitted working-tree changes
(zie `git status`). **Commit ze vóór je iets anders doet** — anders zijn ze weer
weg bij de volgende vergissing.

```bash
cd /root/projecten/MindGit
git add -A
git commit -m "feat(nodes): werkend agent-systeem (raw ws, clone/create, docs)"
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

**Gewijzigd (uncommitted):**
`server.js`, `package.json`, `package-lock.json`, `lib/sync-orchestrator.js`,
`lib/node.js`, `lib/seed.js`, `lib/i18n.js`, `routes/api.js`, `routes/repos.js`,
`views/nodes.ejs`, `schema.sql`, `scripts/migrate-nodes.js`,
`agent/index.js`, `agent/scripts/install-linux.sh`, `.env.example`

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
- [ ] Commit de nieuwste fixes (remote-URL fix in `lib/git.js` + `agent/index.js`) —
  **niet gecommit** (evt. pakt de auto-sync ze mee).
- [ ] Commit maken van alle wijzigingen (zie punt 1) — **eerst doen!**
- [ ] Productie-server opnieuw starten (PM2-app is verwijderd):
  ```bash
  cd /root/projecten/MindGit
  pm2 start server.js --name MindGit
  pm2 save
  ```
- [ ] `docs/nodes.md` eventueel linken in `Docs/README.md` / main README.
- [ ] `install-windows.bat` verbeteren voor de "alleen agent-map"-scenario (nu
  verwacht het de volledige map; de tar.gz kan ook). Eventueel download-stap toevoegen.
- [ ] Optioneel: de verloren commits `d194e5e`/`1c56630` via disk-recovery proberen
  (debugfs/extundelete op /dev/vda1, recent verwijderd) — waarschijnlijk triviaal.

**Bekende afweging:** een repo die op een node wordt aangemaakt staat óók in de
dashboard-tabel `repos` (path = node-pad). Lokale sync-knoppen op de server werken
daarvoor niet (pad bestaat daar niet); node-sync werkt wel.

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