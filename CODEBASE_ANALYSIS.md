# Codebase Analyse Rapport - MindGit

> **Statusupdate 2026-12-11:** dit document begon als analyse van 2026-11-20. De bevindingen
> verderop beschrijven de oorspronkelijke staat en zijn niet allemaal nog actueel. De urgente
> herstelpunten zijn inmiddels aangepakt; zie de onderstaande actuele status.

**Project:** MindGit - Web dashboard voor het beheren van lokale Git repositories en GitHub synchronisatie  
**Versie:** 1.3.4 (hoofdproject), 2.0.9 (agent)  
**Analyse datum:** 2026-11-20  
**Analyse gehouden door:** Kilo AI Codebase Analyzer

---

## Actuele remediation-status (2026-12-11)

| Bevinding uit de oorspronkelijke analyse | Status |
|---|---|
| Ontbrekende `repoWithToken` in GitHub POST-routes | Opgelost; repositoryselectie is op de huidige gebruiker gescopeerd. |
| Kwetsbare dependencies in de hoofdapp | Opgelost; hoofdapp-audit meldt 0 kwetsbaarheden. |
| Agent dependency-audit | Opgelost voor production- en dev-dependencies; agent-audit meldt 0 kwetsbaarheden. Ongebruikte `pkg`-devdependency is verwijderd en Zod is bijgewerkt naar v4. |
| Symlink-/padcontrole en whitelist voor `/` | Aangescherpt; bestaande ancestors en symlinks worden canoniek gecontroleerd en `/` is alleen toegestaan als die expliciet in de roots staat. |
| Nieuwe gebruikers standaard admin | Opgelost; standaard is `user`. De startmigratie wijzigt de kolomdefault en behoudt bestaande admins; als er geen admin bestaat wordt de oudste gebruiker gepromoveerd. |
| Sessiefixatie bij web-/API-login | Opgelost; de sessie-ID wordt na succesvolle login vernieuwd. |
| Fail-open bij ophalen gebruikersrol | Opgelost; de request krijgt HTTP 503 en gaat niet door bij een rolcontrolefout. |
| Agent-updater zonder veilig manifest-/padgedrag | Aangescherpt; bestandspaden blijven binnen de agent-root en ontbrekende/ongeldige manifests blokkeren updates wanneer verificatie aan staat. Agentversie verhoogd naar 2.0.11. Hashes zijn nog niet apart cryptografisch ondertekend. |
| Volledige lint-/CI-dekking | Aangescherpt; ESLint controleert nu first-party code (vendor en backups uitgesloten) en CI voert ook agenttests uit. Er zijn nog 292 waarschuwingen, maar geen lint-errors. |
| Dubbele i18n-keys en parsefout in `lib/repo-helpers.js` | Opgelost. |

### Verificatie na herstel

- Hoofd unit-tests: 24 geslaagd.
- Hoofd integratietests: 5 geslaagd.
- Agenttests: 49 geslaagd.
- Smoke-check: liveness en readiness beide HTTP 200.
- Hoofdapp en agent: `npm audit` meldt 0 kwetsbaarheden.
- JavaScript syntaxcheck: geslaagd.
- Geconfigureerde MariaDB: `users.role` default is gecontroleerd als `user`; bestaande adminaccounts zijn behouden.

### Nog open / lagere prioriteit

- De updater gebruikt SHA-256 uit het remote manifest, maar dat manifest is niet onafhankelijk ondertekend.
- Er blijven 292 lintwaarschuwingen, vooral consolegebruik en ongebruikte variabelen.
- Grote routebestanden en verdere cache-/onderhoudsverbeteringen zijn nog niet opgesplitst/aangepakt.
- Er is geen volledige browseracceptatietest of formele penetratietest uitgevoerd.

---

## Inhoudsopgave

1. [Project Overzicht](#1-project-overzicht)
2. [Architectuur](#2-architectuur)
3. [Codekwaliteit](#3-codekwaliteit---fouten-en-hypothesen)
4. [Sterke en Zwakke Punten](#4-sterke-en-zwakke-punten)
5. [Verbeterpunten en Aanbevelingen](#5-verbeterpunten-en-aanbevelingen)
6. [Positieve Aspecten](#6-positieve-aspecten)
7. [Prioriteiten](#7-prioriteiten)

---

## 1. Project Overzicht

### Projectstructuur

MindGit is een monorepo met twee hoofdonderdelen:

1. **Hoofdproject** (`/`): Express.js web application met EJS templates
2. **Agent project** (`/agent`): Zelfstandig Node.js programma voor distributed git synchronisatie

### Belangrijkste Architectonische Componenten

| Component | Functie | Bestand |
|-----------|---------|---------|
| Web Server | Express.js met Socket.IO | `server.js` |
| Database | MariaDB connector pool | `db.js` |
| Git Operaties | `spawnSync` zonder shell | `lib/git.js` |
| Agent Protocol | WebSocket communicatie | `agent/lib/agent-protocol.js` |
| Session Store | MariaDB-gebaseerd | `lib/sessionStore.js` |
| Crypto | AES-256-GCM encryptie | `lib/crypto.js` |
| Sync Orchestrator | Node WebSocket management | `lib/sync-orchestrator.js` |

---

## 2. Architectuur

### Hoofdarchitectuur (Server)

```
Browser/Client
    ↓ HTTP/WebSocket
Express.js App (server.js)
    ↓
Routes: auth.js, repos.js, github.js, repo-tools.js, backup.js, api.js
    ↓
Service Layer (lib/)
    ↓
MariaDB (db.js)
```

### Agent Architectuur

```
Coordinator (MindGit Server)
    ↕ WebSocket (X-Node-Key auth)
Agent (node index.js)
    ↓
Git CLI (via spawn)
```

### Communicatie Flow

1. **Dashboard → Server**: HTTP requests met CSRF bescherming
2. **Server → Dashboard**: Socket.IO events (`sync-log`, `repo-update`)
3. **Server → Agent**: WebSocket via `X-Node-Key` header
4. **Agent → Server**: Heartbeat, task results, status updates

---

## 3. Codekwaliteit — Fouten en Hypothesen

### 3.1 Kritieke Fouten

#### **FOUT 1: Ontbrekende functie `repoWithToken` in routes/github.js**

**Locatie:** `routes/github.js:92, 108, 119, 130, 195, 214, 275`

**Omschrijving:** Er wordt naar een functie `repoWithToken(req)` verwezen die niet gedefinieerd is. Deze functie wordt gebruikt in POST endpoints voor issues, releases, en actions.

**Code:**
```javascript
// routes/github.js regel 92
const { repo, token } = await repoWithToken(req);  // repoWithToken is niet gedefinieerd!
```

**Impact:** Deze routes (issues, releases, actions) zullen bij verwerking crashen met `ReferenceError: repoWithToken is not defined`.

**Prioriteit:** **Critical**

**Oplossing:** Functie definiëren of importen in routes/github.js:
```javascript
async function repoWithToken(req) {
  const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.repoId, req.session.user.id]);
  const { token } = await getRepoToken(pool, repo);
  return { repo, token };
}
```

---

#### **FOUT 2: Syntaxfout in lib/notify.js - console.info**

**Locatie:** `lib/notify.js:79`

**Omschrijving:** Er wordt `console.info` gebruikt zonder functieconstructieparen, wat een syntaxfout is.

**Code:**
```javascript
console.info `[NOTIFY] Discord webhook configured: ${discordUrl.substring(0, 20)}... for repo: ${repoName}`;
// Moet zijn:
console.info(`[NOTIFY] Discord webhook configured: ${discordUrl.substring(0, 20)}... for repo: ${repoName}`);
```

**Impact:** Deze regel zal bij uitvoering een syntaxfout veroorzaken als een sync mislukt en Discord notificaties zouden worden gestuurd.

**Prioriteit:** **Medium**

---

### 3.2 Mogelijke Problemen

#### **Probleem 1: Token Leakage Via Process List**

**Locatie:** `agent/src/git/runner.js`, `lib/git.js`

**Omschrijving:** GitHub tokens worden via `git -c http.extraHeader="Authorization: Basic <base64>"` doorgegeven. Tijdens uitvoering zijn ze zichtbaar via `ps aux`.

**Code:**
```javascript
// lib/git.js regel 35-37
function git(cmd, cwd, timeout, opts) {
  if (opts.token) {
    args.unshift(...buildAuthArgs(opts.token));
  }
  // Result: git -c http.extraHeader=Authorization: Basic ghph_... -c ...
}
```

**Documentatie opmerking:** SECURITY.md erkent dit onder "What's NOT protected".

**Prioriteit:** **Low** (bekend beperking)

---

#### **Probleem 2: Race Condition bij Session Store Initialisatie**

**Locatie:** `lib/sessionStore.js`

**Omschrijving:** De `_tableReady` promise wordt aangemaakt in constructor maar niet gewartseerd bij elk `get/set/touch/destroy` gestoard. Er bestaan race conditions bij gelijktijdige verbanden.

**Code:**
```javascript
constructor(options = {}) {
  super();
  this.ttl = (options.ttl || 7200) * 1000;
  this._tableReady = this._ensureTable();  // Promise niet gewaartseeld
}
```

**Impact:** Kan leiden tot fouten bij gelijktijdige requests bij serverstart.

**Prioriteit:** **Medium**

---

#### **Probleem 3: Geen Retry-Logic voor Transiente Git Errors**

**Locatie:** `lib/git.js`

**Omschrijving:** De sync functie (`syncRepo`) kan mislukken door tijdelijke netwerkproblemen zonder retry poging.

**Impact:** Eenmalige netwerkfouten veroorzaken syncfouten zonder automatische oplossing.

**Prioriteit:** **Low** (agent heeft retry via `gitMaxRetries`)

---

## 4. Sterke en Zwakke Punten

### Sterke Punten

| Aspect | Beschrijving |
|--------|--------------|
| **Security First Design** | AES-256-GCM encryptie voor tokens, bcrypt voor wachtwoorden, CSRF bescherming |
| **Shell Injection Prevention** | Alle git commands via `spawnSync` zonder shell |
| **Distributed Architecture** | Agent model maakt sync naar andere machines mogelijk |
| **Auto-update Mechanisme** | Agent kan zichzelf bijwerken vanaf een GitHub repo |
| **Comprehensive Testing** | Unit tests voor crypto, paths, git tokenizer |
| **Shared Code Sync** | `npm run sync:shared` zorgt voor byte-identieke kopieën |
| **Internationalization** | Complete NL/EN dictionary in `lib/i18n.js` |
| **Path Traversal Protection** | `BROWSE_ROOTS` whitelist en `isWithinRoots()` checks |

### Zwakke Punten

| Aspect | Beschrijving |
|--------|--------------|
| **Missing Error Handling** | `repoWithToken` ontbreekt in routes/github.js |
| **Syntaxfout** | `console.info` zonder haakjes in lib/notify.js |
| **Session Store Race Conditions** | Promise niet gewartseeld bij gelijktijdige toegang |
| **Token Zichtbaarheid** | Tokens zichtbaar via `ps` tijdens git uitvoering |
| **Geen Input Validatie** | Veel endpoints accepteren input zonder validatie |

---

## 5. Verbeterpunten en Aanbevelingen

### 5.1 Fase 1: Directe Correcties (Critical)

| Item | Actie | Bestand | Estimatie |
|------|-------|---------|-----------|
| `repoWithToken` functie toevoegen | Definieer functie in routes/github.js | `routes/github.js` | 15 min |
| Syntaxfout console.info corrigeren | Haakjes toevoegen | `lib/notify.js:79` | 1 min |

### 5.2 Fase 2: Security Verbeteringen

| Item | Actie | Bestand | Estimatie |
|------|-------|---------|-----------|
| Token verversing implementatie | GitLab Credential Helper of environment variable | `lib/git.js` | 4 uur |
| Session store race condition oplossen | Promise await toevoegen | `lib/sessionStore.js` | 30 min |

### 5.3 Fase 3: Codekwaliteit

| Item | Actie | Bestand | Estimatie |
|------|-------|---------|-----------|
| Input validatie middleware | Zod schema of express-validator | Diverse | 2 uur |
| Error reporting verbeteren | Geldige foutmeldingen met correlation IDs | `server.js` | 1 uur |
| Type JSDoc comments | Voeg type hints toe aan function signatures | Alle lib/*.js | 2-3 uur |

### 5.4 Fase 4: Architectuur Verbeteringen

| Item | Actie | Bestand | Estimatie |
|------|-------|---------|-----------|
| Service layer refactoring | Extrahesie tussen routes en business logic | Nieuw structure | 1-2 dagen |
| Circuit breaker pattern | Voor GitHub API calls | `lib/github-api.js` | 4 uur |
| Background job queue | Met BullMQ of agend | `lib/sync-orchestrator.js` | 4-6 uur |

---

## 6. Positieve Aspecten

### 6.1 Codekwaliteit

1. **Consistent coding style**: De codebase hanteert een heldige codebase met duidelijke structuur.

2. **Goede test coverage**: Er zijn unit tests aanwezig voor kritieke componenten (crypto, paths, git-common).

3. **Documentatie**: Uitgebreide ARCHITECTURE.md, SECURITY.md en andere docs.

4. **Security focus**: Duidelijke aandacht voor security in SECURITY.md.

5. **Clean separation**: Duidelijke scheiding tussen routes, service layer en database.

### 6.2 Architectuur

1. **Modulariteit**: Elk module heeft één verantwoordelijkheid (Single Responsibility Principle).

2. **Distributed design**: Agent model is krachtig voor multi-machine synchronisatie.

3. **Configuration driven**: Veel instellingen via environment variables.

4. **Backward compatibility**: Legacy token ondersteund, migratie scripts beschikbaar.

### 6.3 DevOps

1. **Auto-update**: Agent kan zichzelf bijwerken.

2. **Migration scripts**: `migrate-accounts.js`, `migrate-nodes.js` etc.

3. **Doctor command**: `node index.js doctor` voor diagnose.

---

## 7. Prioriteiten

### Critical (moet direct gerepareerd worden)

| # | Issue | Bestand | Locatie |
|---|-------|---------|---------|
| 1 | `repoWithToken` functie ontbreekt | `routes/github.js` | Meerdere locaties |
| 2 | Syntaxfout `console.info` | `lib/notify.js` | Regel 79 |

### High

| # | Issue | Bestand | Locatie |
|---|-------|---------|---------|
| 3 | Session store race condition | `lib/sessionStore.js` | Constructor |
| 4 | Token leakage via `ps` | `lib/git.js`, `agent/src/git/runner.js` | buildAuthArgs function |

### Medium

| # | Issue | Bestand | Locatie |
|---|-------|---------|---------|
| 5 | Ontbrekende input validatie | Verschillende routes | API endpoints |
| 6 | Geen retry voor transitaire fouten | `lib/git.js` | syncRepo functionaliteit |
| 7 | Inconsistent error handling | Verschillende files | Fout logging |

### Low

| # | Issue | Bestand | Locatie |
|---|-------|---------|---------|
| 8 | Mogelijke SQL injectie (laag risico) | Diverse | Sinds parameterized queries gebruikt |
| 9 | Mogelijke memory leak | `server.js` | autoSyncTimers |
| 10 | Geen rate limiting voor API | `routes/api.js` | Token endpoint |

---

## Samenvattende Conclusie

MindGit is een goed gearchitectueerd project met sterke security focus, maar er zijn twee kritieke bugs die de functionaliteit beïnvloeden:

1. **De functie `repoWithToken` ontbreekt** en veroorzaakt crashes in meerdere routes
2. **Een syntaxfout** in `lib/notify.js` die crashes kan veroorzaken bij Discord notificaties

Na deze correcties is de codebase fundamenteel operationeel. Vervolgsuggesties richten zich op security verbeteringen (token handling) en codekwaliteit.

---

## Test Verplicaties

Om deze codebase te testen:

```bash
cd /opt/mindgit
npm test  # Runt unit tests in test/unit.test.js

# Voor de agent:
cd /opt/mindgit/agent
npm test
node index.js doctor  # Controleert Omgeving
```

---

*Einde rapport*
