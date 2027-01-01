# Nodes (Agents) — repositories beheren op een andere pc

Met **Nodes** kun je MindGit repositories laten **downloaden (clonen)**, **syncen** en
**aanmaken** op een *andere* machine — bijvoorbeeld je Windows-pc, een laptop of een
server elders. Op die machine draait een klein programma, de **agent**, die via
WebSocket met jouw MindGit-server (de **coordinator**) praat.

> Je hebt hiervoor **niet het hele MindGit-project** nodig. Op de doel-machine
> volstaat de losse `agent`-map (zelfstandig; alle benodigde code zit erin).

---

## Wat heb je nodig

**Op de doel-machine (bijv. je Windows-pc):**

| Onderdeel | Waarom | Hoe controleer je het |
| --- | --- | --- |
| **Node.js 18+** | De agent draait hierop | `node --version` in de command prompt |
| **Git** | De agent voert git-commando's uit | `git --version` |
| **npm** | Installeert de dependencies (`ws`, `commander`, `dotenv`, `pino`, `zod`) | `npm --version` |

Installeer Node.js via <https://nodejs.org> (LTS-versie) en Git via <https://git-scm.com>.
Accepteer de standaardopties; let erop dat beide in je `PATH` staan.

**Verder:**

- Je MindGit-server moet **bereikbaar zijn** vanaf de doel-machine. De agent legt
  *uitgaand* contact naar de server, dus open poort 3000 (of je `PORT`) in de firewall
  en gebruik het juiste adres (bijv. `http://192.168.1.50:3000` of `https://mindgit.jouwdomein.nl`).
- Een **GitHub-account** gekoppeld in MindGit (Instellingen → accounts) voor taken
  waarvoor een token nodig is (clone/sync/push/create).

---

## Stap 1 — Maak een node aan in het dashboard

1. Log in op MindGit.
2. Ga naar **Nodes** in het menu.
3. Klik **Node toevoegen**.
4. Geef een herkenbare naam (bijv. `Mijn Windows PC`) en kies het platform.
5. Klik opnieuw **Node toevoegen**.

Er verschijnt nu een groene banner met de **Node Key** (een lange hex-tekenreeks, 64
tekens). **Kopieer die en bewaar hem goed** — dit is het "wachtwoord" van deze machine.
Je ziet hem maar één keer. (De agent-pc heeft straks de key nodig; de server slaat
alleen een hash op, dus hij kan hem niet meer tonen.)

> Zonder deze key kan de agent geen verbinding maken.

---

## Stap 2 — Haal de agent op de doel-machine

Je hebt alleen de `agent`-map nodig, niet het hele project.

**Optie A — download van je eigen server (aanbevolen)**

Open in je browser:

```
http://JOUW-SERVER:3000/agent/download
```

Dat downloadt `mindgit-agent.tar.gz` (de volledige agent, zonder overbodige
bestanden). Pak het uit op de doel-machine, bijvoorbeeld in:

- Windows: `C:\MindGitAgent`
- Linux/macOS: `~/mindgit-agent`

**Optie B — via het installatiescript (Linux/macOS)**

Op Linux of macOS kun je het ook in één commando doen (het script downloadt de agent
automatisch van je server):

```bash
curl -fsSL http://JOUW-SERVER:3000/agent/scripts/install-linux.sh | bash -s -- \
  --coordinator=https://JOUW-SERVER \
  --node-key=JOUW_NODE_KEY
```

> **Windows:** download het script
> `http://JOUW-SERVER:3000/agent/scripts/install-windows.bat` en voer het uit. Het
> werkt in twee situaties:
> - **Alleen het script** (bijv. gedownload in je Downloads-map): je geeft de
>   server-URL mee en het script downloadt het agent-pakket zelf:
>   `install-windows.bat --coordinator=https://JOUW-SERVER --node-key=JOUW_NODE_KEY`
> - **Vanuit de volledige agent-map** (bijv. uit de GitHub-repo, `agent\scripts\`
>   map): het script kopieert de agent, installeert dependencies en maakt een
>   `.env`-template aan.
>
> Het script vraagt daarna of je een Windows-service (via nssm), een geplande taak
> bij aanmelding of alleen handmatig starten wilt. Optionele opties: `--system`
> (installeren in `Program Files`, vereist Administrator), `--dir=PATH`.

---

## Stap 3 — Maak het `.env`-bestand aan

In de gedownloade map zit **geen** `.env`. Dat is normaal: die maak je zelf aan op de
doel-machine en bevat de verbindingsgegevens. (In de map staat alleen een
`.env.example` als voorbeeld.)

Maak in de agent-map een bestand aan met de naam `.env` (zonder extensie) en vul dit
in:

```
COORDINATOR_URL=https://JOUW-SERVER
NODE_KEY=JOUW_NODE_KEY
```

- `COORDINATOR_URL` — het adres van je MindGit-server zoals de doel-machine die bereikt.
  Gebruik `https://` (de agent maakt daar `wss://` van). Bij een `http://`-URL naar een
  niet-lokale host weigert de agent te starten, omdat node-key en repo-tokens anders
  onversleuteld over het netwerk gaan. Voor een vertrouwd lokaal netwerk kun je
  `ALLOW_INSECURE_WS=true` zetten.
- `NODE_KEY` — de Node Key uit stap 1.

Optioneel kun je de git-timeouts aanpassen (milliseconden):

```
GIT_TIMEOUT=15000
GIT_LONG_TIMEOUT=30000
```

> ⚠️ Dit bestand is **geheim** (bevat je node-key). Deel het niet en laat het niet
> meeleveren in backups. Het staat in `.gitignore`, dus het wordt nooit gecommit.

---

## Stap 4 — Installeer de dependencies

Open een terminal/command prompt **in de agent-map** en draai:

```bash
npm install
```

Dit installeert `ws` (WebSocket-client), de enige benodigde library.

---

## Stap 5 — Start de agent

```bash
node index.js
```

Je zou dit moeten zien:

```
[INFO] Starting agent {"coordinatorUrl":"http://JOUW-SERVER:3000",...}
[INFO] Connecting to coordinator at ws://JOUW-SERVER:3000/agent
[INFO] Connected to coordinator
[INFO] Registered as node {"nodeId":1,"name":"Mijn Windows PC"}
```

**Check in het dashboard:** ga naar **Nodes**. Je node staat nu op 🟢 **Online** en
`Laatst gezien` wordt bijgewerkt. Zie je ⚫ Offline, dan is er een verbindingsprobleem
(zie [Problemen oplossen](#problemen-oplossen)).

Wil je dat de agent automatisch blijft draaien (ook na herstart / uitloggen)?

- **Windows:** draai het installatiescript nogmaals (het staat in
  `C:\MindGitAgent\scripts\install-windows.bat`) en kies optie 1 (service via nssm)
  of 2 (geplande taak bij aanmelding).
- **Linux/macOS:** het installatiescript (Optie B) maakt automatisch een
  systemd-service of launchd-taak aan.

---

## Stap 6 — Wijs repositories toe aan de node

1. Ga naar **Nodes** en open je node (alles staat op één pagina).
2. Onder **Repository toewijzen** kies je een repository.
3. Vul bij **Pad op node** in *waar* de repo op de doel-machine moet komen of staat.
   - Laat je dit leeg, dan wordt het pad van de server zelf gebruikt (handig als je
     dezelfde mappenstructuur hebt).
4. Kies de **Richting**:
   - **Bidirectioneel** — pull én push (beide kanten synchroniseren)
   - **Alleen pull** — de node trekt alleen binnen (maakt nooit commits/pushes)
   - **Alleen push** — de node stuurt alleen lokale wijzigingen weg
5. Zet **Auto-sync** aan als de node automatisch elke 15 seconden moet synchroniseren.
6. Klik **Toewijzen**.

De repo verschijnt in de tabel met status **In wachtrij**.

---

## Stap 7 — Downloaden (clonen), synchroniseren en aanmaken

Per toegewezen repository heb je in de rij twee knoppen:

| Knop | Werking |
| --- | --- |
| **Sync** | Bestaande lokale map bijwerken: fetch → pull → commit → push (respecteert de richting). Fout als de map er nog niet is. |
| **Clone** | Bestaat het pad op de node nog niet? Dan wordt de repo daar **gedownload** (`git clone`) en daarna direct gesynchroniseerd. Bestaat het pad al? Dan werkt het als Sync. |

Je kunt een repo ook op **alle** nodes tegelijk syncen (vanuit de repo-pagina).

**Nieuwe repository aanmaken op de node:**

1. Op de node-pagina staat **Repository aanmaken op deze node**.
2. Vul in:
   - **Naam** — de repositorynaam op GitHub (bijv. `mijn-nieuwe-app`)
   - **Pad op node** — waar de repo lokaal moet komen (bijv. `C:\projecten\mijn-nieuwe-app`)
   - **GitHub account** — met welk account de repo wordt aangemaakt (leeg = standaardaccount)
   - **Omschrijving** en **Privé** (optioneel)
3. Klik **Aanmaken**.

De server maakt de repo op GitHub aan en de agent maakt hem daarna lokaal aan met een
README, een `Initial commit` en een `push -u origin`. De repo verschijnt meteen in je
dashboard en is gekoppeld aan de node.

---

## Problemen oplossen

| Symptoom | Oplossing |
| --- | --- |
| Node blijft ⚫ **Offline** | Check dat de server bereikbaar is vanaf de doel-machine (`curl http://JOUW-SERVER:3000`), dat de `COORDINATOR_URL` klopt en dat de `NODE_KEY` exact dezelfde is als in het dashboard. |
| `Invalid node key` / verbinding geweigerd | De node-key klopt niet. Maak de node opnieuw aan (of controleer spaties) en werk `.env` bij. |
| `Node key required` | `NODE_KEY` ontbreekt of is leeg in het `.env`. |
| `connect ECONNREFUSED` | Serverpoort niet bereikbaar. Open de poort in de firewall van de server. |
| Clone/Sync mislukt met `Fetch failed` of `Authentication failed` | Het GitHub-account van de repo heeft geen geldige token (Instellingen → accounts) of de repo is privé zonder toegang. |
| `Repository already exists at ...` (bij create) | Op dat pad staat al een git-repo; kies een ander pad. |
| Taak blijft **In wachtrij** | De node is niet online (status), of de wachtrijverwerker (elke 5s) heeft de node nog niet gezien. Controleer de serverlog. |

**Logs bekijken:** in de serverlog zie je regels als `[NODE] "Mijn Windows PC" (id 1)
verbonden`. Op de agent zelf zie je het verloop in de terminal waar `node index.js`
draait.

---

## Auto-update van de agent

De agent kan zichzelf bijwerken vanuit een (publieke) GitHub repo. Hij checkt bij
**elke start** en daarna **elk uur** of er een nieuwere versie klaarstaat.

Instellen in het `.env` van de agent:

```
# Publieke GitHub repo met de agent-bestanden
UPDATE_REPO=MindDev058/Mindgit-agent
UPDATE_BRANCH=master
# UPDATE_PATH=agent            # als de bestanden in een submap staan
# UPDATE_INTERVAL=3600000      # check-interval in ms (default 1 uur)
# UPDATE_VERIFY=true           # verifieer sha256 uit update-manifest.json
```

**Hoe het werkt:**
- De agent leest zijn eigen `package.json`-versie en vergelijkt die met
  `package.json` in de repo (`raw.githubusercontent.com`).
- Staat er een **hogere** versie in de repo, dan leest de agent
  `update-manifest.json` (een sha256 per bestand), downloadt elk bestand,
  **verifieert de hash** en schrijft het atomisch weg (met `.bak`-backup en
  rollback bij een fout). Veranderde `package.json` → best-effort `npm install`.
- De agent herstart zichzelf; de service (systemd / nssm / PM2) start hem daarna
  automatisch opnieuw.

> De agent (v2) heeft ook een CLI: `node index.js doctor` controleert Node, Git,
> npm, `.env`, schrijfrechten en de coordinator-bereikbaarheid. `node index.js
> config` toont de gevalideerde configuratie en `node index.js update` forceert
> een update-check.

> ⚠️ **Belangrijk:** zet in de repo alleen vertrouwde code. De agent voert wat er
> in die repo staat direct uit. En vergeet niet het `version`-veld in
> `package.json` **op te hogen** bij elke wijziging — anders ziet de agent geen
> verschil. Draai daarna `npm run manifest` om `update-manifest.json` bij te werken.

> ℹ️ **Eenmalige migratie:** draait er nog de oude agent (v1)? Die kan zichzelf niet
> naar de nieuwe modulaire agent bijwerken. Pak op die machine eenmalig het nieuwe
> pakket uit over de installatiemap (`/agent/download`), draai `npm install --omit=dev`
> en herstart de service. Daarna gaan alle volgende updates automatisch via deze repo.

---

## Veiligheid

- De **node-key** wordt alleen als SHA-256-hash opgeslagen; de server kan hem niet
  terugtonen.
- Agents authenticeren zich bij elke verbinding met hun key (`X-Node-Key`-header).
- GitHub-tokens gaan alleen **per taak** naar de agent (via de beveiligde WebSocket)
  en worden per git-commando als `http.extraHeader` meegegeven — nooit in de remote-URL.
- Het `.env` van de agent bevat je node-key: bewaar het goed.