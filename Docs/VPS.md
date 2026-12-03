# Productie-installatie op deze VPS

- Website: https://git.minddevelopment.nl (Cloudflare DNS A-record naar `207.180.199.204`; SSL/TLS: **Full (strict)**, niet Flexible).
- Broncode: `/opt/mindgit`; `/root/projecten/live/MindGit` is een symlink naar dezelfde map. Bewerkingen via beide paden komen direct op dezelfde code terecht.
- De app draait via PM2 als **root**. Server-repositories staan in `/srv/mindgit/repos`; de whitelist staat in `/opt/mindgit/.env` (`BROWSE_ROOTS`). Root-rechten voor een webapp vergroten de impact van een beveiligingslek. De app is daarom alleen op `127.0.0.1:3050` bereikbaar en nginx verzorgt de publieke HTTPS-toegang.
- Database: MariaDB-database `github`, databasegebruiker `mindgit` met alleen rechten op deze database. Configuratie en encryptiesleutel staan in `/opt/mindgit/.env` (root:root, mode 0600). **Verlies de sleutel niet**: zonder deze sleutel kun je opgeslagen GitHub-tokens niet meer lezen.
- Procesbeheer: **PM2 onder root**. De oude directe `mindgit.service` en de PM2-service van gebruiker `mindgit` staan uitgeschakeld. `pm2-root.service` herstelt de opgeslagen proceslijst na reboot. MindGit is vanuit `/opt/mindgit` gestart met `pm2 start server.js --name MindGit` (geen ecosystem-configuratie). Vanuit een root-shell:
  ```sh
  cd /opt/mindgit
  pm2 list
  pm2 restart MindGit
  pm2 logs MindGit
  pm2 save
  ```
  Code wordt na wijzigingen pas actief na een herstart. Na wijzigingen in de proceslijst ook `pm2 save` uitvoeren. Logs staan onder `/root/.pm2/logs/` en worden via `/etc/logrotate.d/mindgit-pm2` geroteerd.
- Nginx: `/etc/nginx/sites-available/mindgit`; app luistert alleen op `127.0.0.1:3050` en nginx verzorgt TLS en WebSockets (`/socket.io/` en `/agent`). Controle na wijzigingen met `nginx -t && systemctl reload nginx`.
- TLS: Let's Encrypt-certificaat onder `/etc/letsencrypt/live/git.minddevelopment.nl/`; validatie via Cloudflare DNS-01 met `/root/projecten/cloudflare.ini` (certificaat dekt `minddevelopment.nl` en `*.minddevelopment.nl`), automatische vernieuwing met `certbot.timer`, nginx-herstart via `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx`. Handmatig testen: `certbot renew --dry-run --no-random-sleep-on-renew --cert-name git.minddevelopment.nl`.
- Eerste dashboard-login: gebruiker `admin`, initiële wachtwoord in `/root/mindgit-admin-credentials` (alleen voor root leesbaar). Bewaar dit in een wachtwoordmanager en verwijder het bestand na het overnemen. Deze installatie heeft een **nieuwe lege database**; voeg GitHub-accounts, repositories en eventuele externe nodes opnieuw toe via het dashboard. Er zijn geen oude tokens of repo-inhoud gereconstrueerd.
- Webhooks: de serverwaarde `GITHUB_WEBHOOK_SECRET` staat in `/opt/mindgit/.env`. Voor GitHub-webhooks gebruik je `https://git.minddevelopment.nl/api/webhook/github` met exact hetzelfde secret in GitHub. Bij nieuwe repos kun je webhooks instellen via het dashboard.

## Back-ups

`mindgit-backup.timer` maakt dagelijks een **lokale** snapshot onder `/var/backups/mindgit/YYYYMMDD-HHMMSS/` met `database.sql.gz`, `.env` en `source.tar.gz` (zonder `node_modules`). Handmatig: `systemctl start mindgit-backup.service`. Alleen root kan de back-ups lezen. Dit is **geen bescherming tegen verlies van de VPS**. Kopieer versleutelde back-ups geregeld naar een onafhankelijke locatie, inclusief de `.env` met de encryptiesleutel; bewaar die buiten de VPS veilig. Maak vóór upgrades en migraties ook een extra back-up.

Om uit een snapshot te herstellen: stop de app, herstel broncode uit `source.tar.gz`, herstel `.env` met juiste rechten, herstel een lege database `github` uit `database.sql.gz`, voer `npm ci --omit=dev` uit in `/opt/mindgit` (en indien gewenst in `/opt/mindgit/agent`), herstel de systemd- en nginx-configuratie, start de app en controleer login en GitHub-integratie. Overschrijf nooit blind een bestaande database.
