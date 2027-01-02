# Projecten CLI-integratie

MindGit kan een repositorymap registreren in Projecten CLI op de machine waar die map staat. De integratie staat standaard uit en verwerkt geen bestaande repositories achteraf in bulk.

## Voorwaarden

- Installeer Projecten CLI met ondersteuning voor `projecten register` op iedere machine waar registratie gewenst is. Projecten CLI vereist Node.js 20+.
- De uitvoerende MindGit-server of agent moet als de ingestelde systeemgebruiker draaien. De integratie wisselt niet zelf van gebruiker en gebruikt geen `sudo`.
- De gebruiker moet de repositorymap en diens Projecten CLI-configuratiemap kunnen bereiken en beschrijven. De normale gebruikersconfiguratie en een expliciet ingestelde `XDG_CONFIG_HOME` worden gebruikt.
- Staat de CLI niet in de service-PATH, configureer dan `PROJECTEN_CLI_PATH` als absoluut pad in de omgeving van de MindGit-server of agent, bijvoorbeeld `/usr/local/bin/projecten`.
- Bij een systemd-service kunnen `ProtectHome`, `ReadWritePaths` en gewone bestandsrechten toegang beperken. Pas deze alleen bewust en met zo weinig mogelijk rechten aan.

## Instellen

Op **Instellingen** kan een beheerder Projecten CLI voor de hoofdserver aanzetten. Daar wordt de projectenlijst van `root` gebruikt; MindGit moet daarvoor als `root` draaien en de juiste configuratie kunnen bereiken.

Bij **Nodes → Bewerken** kan een beheerder de integratie per node onafhankelijk aanzetten en de gewenste systeemgebruiker invullen. De agent moet als precies deze gebruiker draaien. De zelfstandige agent moet de mogelijkheid `projecten_registration` ondersteunen; oudere agents geven anders een fout in de node-status.

###Welke gebruiker invullen? (vooral van toepassing op Windows)

De node-pagina toont onder het veld **Systeemgebruiker** de *gedetecteerde agent-gebruiker* (de agent rapporteert deze bij verbinding, agent 2.1.4+). Klopt de ingestelde naam niet met de gedetecteerde, dan gebruikt die gewoon de gedetecteerde naam — of draai de agent als de ingestelde gebruiker.

Op **Windows** geldt:

- Vind de exacte naam met `whoami` in de terminal waar de agent draait (niet in een verhoogd venster als de agent normaal niet verhoogt draait).
- **Microsoft-accounts** kunnen een e-mailgebaseerde lokale naam geven (bijv. het eerste deel van je e-mailadres). Dat is dan de correcte waarde voor het veld — de Projecten CLI-configuratie hoort bij dat accountsprofiel (`%APPDATA%\projecten\projects.json`).
- Gebruikersnamen op Windows zijn **case-insensitive**: `Daan` en `daan` zijn dezelfde gebruiker; de agent vergelijkt op Windows case-insensitief.
- De Projecten CLI-configuratie staat op Windows in `%APPDATA%\projecten\projects.json` (op Linux in `~/.config/projecten/projects.json`). Draait de agent onder een ander accountsprofiel dan waarmee je normaal de CLI gebruikt, dan worden de projecten in het configuratiebestand van dat andere profiel geschreven — precies zoals je ze in de CLI van dat andere profiel terugziet.

## Werking

Als de schakelaar voor de doelmachine aan staat, wordt na een nieuwe repository, het toevoegen van een bestaande map of een clone naar een extra node de map geregistreerd zodra die beschikbaar is. De repositorynaam wordt de projectnaam, de MindGit-groep de categorie en de beschrijving blijft leeg. Een bestaande registratie met hetzelfde pad wordt behouden; een dubbele naam voor een ander pad geeft een fout.

Op nodes gebeurt registratie als afzonderlijke taak na het succesvol afronden van de eventuele Git-taak. Een registratieprobleem herhaalt geen Git-create of clone. De nodepagina toont de registratiestatus en geeft bij een fout de mogelijkheid om alleen de registratie opnieuw te proberen. Lokale resultaten verschijnen in de repository-synclogs; op de repositorypagina kan de registratie voor de hoofdserver opnieuw worden geprobeerd. Bij uitgeschakelde integratie vindt geen registratie plaats.

Verwijderen uit MindGit verwijdert geen registratie in Projecten CLI en geen projectbestanden. Standaard wordt de configuratie niet automatisch bijgewerkt als je later een repositorynaam of groep wijzigt.

## API

Beheerders kunnen de hoofdserverinstelling lezen en wijzigen via `GET /api/settings/projecten` en `PUT /api/settings/projecten` met `{ "enabled": true }`. `PUT /api/nodes/:id` accepteert ook `projectenEnabled` (boolean) en `projectenUser` (string). De API-antwoorden voor lokaal aanmaken/toevoegen bevatten een apart `projecten`-resultaat.
