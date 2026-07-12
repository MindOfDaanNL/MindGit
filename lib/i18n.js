'use strict';

/**
 * MindGit i18n module.
 *
 * Ondersteunt twee talen: 'nl' (default) en 'en'.
 *
 * Gebruik server-side:
 *   const { t, langList, clientStrings } = require('./lib/i18n');
 *   t('nav.dashboard', 'nl');                       // -> "Dashboard"
 *   t('nav.dashboard', 'en');                       // -> "Dashboard"
 *   t('settings.addTitle', 'en');                   // -> "Add account"
 *
 * Gebruik in EJS (na injectie via res.locals):
 *   <%- t('nav.dashboard') %>
 *   <input placeholder="<%= t('placeholder.repoName') %>">
 *
 * Gebruik in client-side JS:
 *   window.I18N.deleteRepoConfirm.replace('{name}', name);
 */

const DEFAULT_LANG = 'nl';
const SUPPORTED_LANGS = ['nl', 'en'];

const DICT = {
  // --- Nederlands -------------------------------------------------------
  nl: {
    // Navigatie
    'nav.main': 'Hoofdmenu',
    'nav.dashboard': 'Dashboard',
    'nav.newRepo': 'Nieuwe Repository',
    'nav.addRepo': 'Repo Toevoegen',
    'nav.actions': 'Acties',
    'nav.syncAll': 'Sync Alle Repos',
    'nav.autoSyncWatch': 'Auto-Sync Watch',
    'nav.settings': 'Instellingen',

    // Gebruikersrol / sidebar footer
    'user.role': 'Administrator',
    'user.logout': 'Uitloggen',

    // Login pagina
    'login.title': 'Login - MindGit',
    'login.subtitle': 'Log in om je repositories te beheren',
    'login.username': 'Gebruikersnaam',
    'login.password': 'Wachtwoord',
    'login.usernamePlaceholder': 'Voer je gebruikersnaam in',
    'login.passwordPlaceholder': 'Voer je wachtwoord in',
    'login.submit': 'Inloggen',

    // Error pagina
    'error.titleSuffix': 'GitHub Manager',
    'error.heading': 'Oeps',
    'error.backToDashboard': 'Terug naar dashboard',

    // Dashboard pagina
    'page.dashboard.title': 'Dashboard',
    'page.dashboard.subtitle': 'Beheer al je Git repositories vanuit een centraal overzicht.',
    'action.newRepo': '+ Nieuwe Repo',
    'action.syncAll': 'Sync Alle Repos',
    'action.watch': 'Auto-Sync Watch',
    'stats.total': 'Totaal Repos',
    'stats.upToDate': 'Up-to-date',
    'stats.actionNeeded': 'Actie Nodig',
    'stats.notLinked': 'Niet gekoppeld',
    'search.placeholder': 'Zoek op naam, groep of status...',
    'empty.title': 'Geen repositories gevonden',
    'empty.desc': 'Voeg je eerste repository toe om te beginnen met synchroniseren.',
    'empty.cta': 'Maak je eerste repo aan',
    'button.sync': 'Sync',
    'button.details': 'Details',
    'button.delete': '\u2715',
    'confirm.deleteRepo': 'Verwijder \'{name}\' uit de lijst?',
    'confirm.syncAll': 'Weet je zeker dat je alle repos wilt synchroniseren?',
    'alert.syncFailed': 'Sync mislukt: ',
    'alert.unknownError': 'onbekende fout',
    'alert.errorPrefix': 'Fout: ',

    // Common buttons / velden
    'button.save': 'Opslaan',
    'button.cancel': 'Annuleren',
    'button.back': 'Terug',
    'button.select': 'Selecteren',
    'button.create': 'Repository Aanmaken',
    'button.add': 'Repository Toevoegen',
    'button.primary': 'Opslaan',
    'field.label': 'Label',
    'field.labelHint': 'Naam om dit account te herkennen.',
    'field.githubUser': 'GitHub gebruikersnaam',
    'field.token': 'Personal Access Token',
    'field.newToken': 'Nieuwe token (optioneel)',
    'field.newTokenHint': 'Alleen invullen bij nieuw token.',
    'field.asDefault': 'Als default account',
    'field.asDefaultInline': 'Als default account instellen',
    'field.account': 'GitHub Account',
    'field.accountHint': 'Deze repo wordt aangemaakt onder dit GitHub account.',
    'field.accountAutoHint': 'Standaard wordt de eigenaar van de remote automatisch gekoppeld aan het juiste account, indien aanwezig.',
    'field.accountAuto': 'Auto-detecteren op basis van remote',
    'field.legacyFallback': 'Legacy fallback',
    'field.repoName': 'Repository naam *',
    'field.name': 'Naam *',
    'field.nameHint': 'Een herkenbare naam voor in het dashboard.',
    'field.description': 'Beschrijving',
    'field.group': 'Groep / tag',
    'field.groupHint': 'Optioneel: categoriseer de repository.',
    'field.private': 'Private repository',
    'field.localPath': 'Lokaal pad *',
    'field.localPathHint': 'Selecteer de bovenliggende map. De repo wordt aangemaakt als submap met de repository naam.',
    'field.fullPathPrefix': 'Volledig pad: ',
    'field.remote': 'GitHub remote',
    'field.remoteHint': 'Optioneel: de GitHub user/repo combinatie voor sync.',
    'field.branch': 'Branch',
    'field.localPathShort': 'Lokaal pad',
    'field.status': 'Status',
    'placeholder.label': 'bv. Persoonlijk, Werk, MindFramework',
    'placeholder.githubUser': 'bv. Daan90 of MindDevelopment',
    'placeholder.token': 'ghp_...',
    'placeholder.repoName': 'bv. mf_server',
    'placeholder.name': 'bv. Discord Bot',
    'placeholder.description': 'Optionele beschrijving voor deze repository',
    'placeholder.group': 'bv. servers, bots, websites',
    'placeholder.localPath': 'Klik op een map of typ een pad...',
    'placeholder.remote': 'bv. MindFramework-project/mf_Discordbot',
    'loader.loading': 'Laden...',
    'loader.error': 'Fout bij laden.',
    'loader.empty': 'Lege map',
    'loader.back': '.. (terug)',

    // Settings
    'page.settings.title': 'Instellingen',
    'page.settings.subtitle': 'Beheer je gekoppelde GitHub accounts. Elke repo valt onder \u00e9\u00e9n account.',
    'settings.accountsTitle': 'GitHub Accounts',
    'settings.accountsDesc': 'Voeg meerdere Personal Access Tokens toe, \u00e9\u00e9n per GitHub account. Bij het aanmaken of toevoegen van een repo kies je onder welk account deze valt.',
    'settings.emptyTitle': 'Geen accounts gekoppeld',
    'settings.emptyDesc': 'Voeg hieronder je eerste GitHub account toe.',
    'settings.defaultBadge': 'DEFAULT',
    'settings.setAsDefault': 'Als default',
    'settings.edit': 'Bewerken',
    'settings.addTitle': 'Account toevoegen',
    'settings.tokenHint': 'Vereist de \'repo\' scope. Wordt versleuteld (AES-256-GCM) opgeslagen.',
    'confirm.deleteAccount': 'Account verwijderen? Repos die hieraan gekoppeld zijn vallen terug op de legacy fallback.',

    // Language sectie
    'language.sectionTitle': 'Taal / Language',
    'language.sectionDesc': 'Kies de weergavetaal van het dashboard. Wordt opgeslagen in je profiel.',
    'language.label': 'Taal',
    'language.saved': 'Taalvoorkeur opgeslagen.',

    // Create repo
    'page.create.title': 'Nieuwe Repository',
    'page.create.subtitle': 'Maak een repository aan op GitHub en koppel een lokale map.',
    'create.detailsTitle': 'Repository details',
    'create.detailsDesc': 'Vul de gegevens in om een nieuwe GitHub repository te maken.',
    'alert.noAccounts': 'Je hebt nog geen GitHub account gekoppeld. Ga naar {link} om er \u00e9\u00e9n toe te voegen.',
    'alert.noAccountsLink': 'Instellingen',

    // Add repo
    'page.add.title': 'Repository Toevoegen',
    'page.add.subtitle': 'Voeg een bestaande lokale Git repository toe aan de manager.',
    'add.existingTitle': 'Bestaande repository',
    'add.existingDesc': 'Koppel een lokale map die al een Git repository is.',

    // Repo view
    'repoView.subtitle': 'Gedetailleerd overzicht en live sync console.',
    'repoView.syncRepo': 'Sync Repo',
    'repoView.syncingRepo': 'Bezig met sync...',
    'repoView.autoSync': 'Auto-Sync',
    'repoView.stopAutoSync': 'Stop Auto-Sync',
    'repoView.commitMessage': 'Commit bericht',
    'repoView.commitMessagePlaceholder': 'Leeg laten voor automatische timestamp',
    'repoView.commitMessageShort': 'Commit message (optioneel)',
    'repoView.changes': 'wijzigingen',
    'repoView.behind': 'achter',
    'repoView.ahead': 'voor',
    'repoView.upToDate': 'Up-to-date',
    'repoView.noAccount': 'Geen (legacy fallback)',
    'repoView.editAccountTitle': 'Account & groep wijzigen',
    'repoView.branchesTitle': 'Branches',
    'repoView.switchBranch': 'Wissel naar geselecteerde branch',
    'repoView.conflictTitle': 'Merge Conflict Gedetecteerd',
    'repoView.conflictDesc': 'Automatische sync kon de wijzigingen van de remote niet samenvoegen. Kies een strategie om door te gaan.',
    'repoView.ours': 'Gebruik mijn versie (ours)',
    'repoView.theirs': 'Gebruik remote versie (theirs)',
    'repoView.abort': 'Afbreken',
    'repoView.syncConsole': 'Sync Console',
    'repoView.syncOutput': 'sync-output',
    'repoView.syncPlaceholder': 'Klik op \'Sync Repo\' of \'Auto-Sync\' om te starten...',
    'repoView.gitStatus': 'Git Status',
    'repoView.gitStatusCmd': 'git status --porcelain',
    'repoView.noChanges': 'Geen wijzigingen.',
    'repoView.recentFiles': 'Recent Gewijzigde Bestanden',
    'repoView.recentFilesCmd': 'git diff --name-status',
    'repoView.noRecentChanges': 'Geen recente wijzigingen.',
    'repoView.commitHistory': 'Commit Geschiedenis',
    'repoView.commitHistoryCmd': 'git log --oneline -20',
    'repoView.noCommits': 'Geen commits beschikbaar.',
    'repoView.syncLogs': 'Sync Logs',
    'repoView.noSyncLogs': 'Geen sync logs beschikbaar.',
    'repoView.syncStarting': 'Start synchronisatie...',
    'repoView.syncComplete': 'Sync voltooid. Status wordt bijgewerkt.',
    'repoView.syncFailed': 'Sync mislukt: ',
    'repoView.unknownReason': 'onbekend',
    'repoView.conflictResolved': 'Conflict opgelost. Sync opnieuw om de status te verversen.',
    'repoView.resolveFailed': 'Oplossen mislukt.',
    'repoView.errorPrefix': 'Fout: ',
    'repoView.resolving': 'Bezig met oplossen...',
    'repoView.currentBranch': 'Huidige branch: ',
    'repoView.branchesFailed': 'Kan branches niet laden.',
    'repoView.switching': 'Bezig met wisselen...',
    'repoView.switchFailed': 'Wisselen mislukt.',

    // Diff viewer & commit detail
    'diff.title': 'Diff Viewer',
    'diff.close': 'Sluiten',
    'diff.noDiff': 'Geen diff beschikbaar voor dit bestand.',
    'diff.loading': 'Diff laden...',
    'commit.title': 'Commit Details',
    'commit.author': 'Auteur',
    'commit.email': 'E-mail',
    'commit.date': 'Datum',
    'commit.hash': 'Hash',
    'commit.subject': 'Onderwerp',
    'commit.body': 'Beschrijving',
    'commit.files': 'Bestanden',
    'commit.stats': 'Statistieken',
    'commit.close': 'Sluiten',
    'commit.loading': 'Commit details laden...',

    // Notificaties
    'notif.sectionTitle': 'Notificaties (Slack / Discord)',
    'notif.sectionDesc': 'Configureer webhook URLs om notificaties te ontvangen bij sync events.',
    'notif.slackUrl': 'Slack Webhook URL',
    'notif.slackPlaceholder': 'https://hooks.slack.com/services/...',
    'notif.discordUrl': 'Discord Webhook URL',
    'notif.discordPlaceholder': 'https://discord.com/api/webhooks/...',
    'notif.saved': 'Notificatie-instellingen opgeslagen.',
    'nav.notifications': 'Notificaties',

    // Watch
    'watch.title': 'Auto-Sync Watch',
    'watch.subtitle': 'Continue monitoring van alle repositories. Wijzigingen worden automatisch gesynct.',
    'watch.start': 'Start Auto-Sync',
    'watch.stop': 'Stop Auto-Sync',
    'watch.placeholder': 'Druk op \'Start Auto-Sync\' om alle repos te monitoren...',
    'watch.started': 'Auto-sync gestart. Scan elke 15 seconden...',
    'watch.stopped': 'Auto-sync gestopt.',
    'watch.emptyTitle': 'Geen repositories',
    'watch.emptyDesc': 'Voeg eerst repositories toe via het dashboard.',
    'watch.loading': 'Wachtend op auto-sync start...',
    'watch.noChanges': 'Geen wijzigingen',
  },

  // --- English ---------------------------------------------------------
  en: {
    // Navigation
    'nav.main': 'Main menu',
    'nav.dashboard': 'Dashboard',
    'nav.newRepo': 'New Repository',
    'nav.addRepo': 'Add Repository',
    'nav.actions': 'Actions',
    'nav.syncAll': 'Sync All Repos',
    'nav.autoSyncWatch': 'Auto-Sync Watch',
    'nav.settings': 'Settings',

    // User role / sidebar footer
    'user.role': 'Administrator',
    'user.logout': 'Logout',

    // Login page
    'login.title': 'Login - MindGit',
    'login.subtitle': 'Log in to manage your repositories',
    'login.username': 'Username',
    'login.password': 'Password',
    'login.usernamePlaceholder': 'Enter your username',
    'login.passwordPlaceholder': 'Enter your password',
    'login.submit': 'Log in',

    // Error page
    'error.titleSuffix': 'GitHub Manager',
    'error.heading': 'Oops',
    'error.backToDashboard': 'Back to dashboard',

    // Dashboard page
    'page.dashboard.title': 'Dashboard',
    'page.dashboard.subtitle': 'Manage all your Git repositories from a single overview.',
    'action.newRepo': '+ New Repo',
    'action.syncAll': 'Sync All Repos',
    'action.watch': 'Auto-Sync Watch',
    'stats.total': 'Total Repos',
    'stats.upToDate': 'Up-to-date',
    'stats.actionNeeded': 'Action Needed',
    'stats.notLinked': 'Not linked',
    'search.placeholder': 'Search by name, group or status...',
    'empty.title': 'No repositories found',
    'empty.desc': 'Add your first repository to start syncing.',
    'empty.cta': 'Create your first repo',
    'button.sync': 'Sync',
    'button.details': 'Details',
    'button.delete': '\u2715',
    'confirm.deleteRepo': 'Remove \'{name}\' from the list?',
    'confirm.syncAll': 'Are you sure you want to sync all repos?',
    'alert.syncFailed': 'Sync failed: ',
    'alert.unknownError': 'unknown error',
    'alert.errorPrefix': 'Error: ',

    // Common buttons / fields
    'button.save': 'Save',
    'button.cancel': 'Cancel',
    'button.back': 'Back',
    'button.select': 'Select',
    'button.create': 'Create Repository',
    'button.add': 'Add Repository',
    'button.primary': 'Save',
    'field.label': 'Label',
    'field.labelHint': 'Friendly name to recognise this account.',
    'field.githubUser': 'GitHub username',
    'field.token': 'Personal Access Token',
    'field.newToken': 'New token (optional)',
    'field.newTokenHint': 'Only fill in when setting a new token.',
    'field.asDefault': 'Set as default account',
    'field.asDefaultInline': 'Set as default account',
    'field.account': 'GitHub Account',
    'field.accountHint': 'This repo will be created under this GitHub account.',
    'field.accountAutoHint': 'By default the remote owner is automatically bound to the matching account, if one exists.',
    'field.accountAuto': 'Auto-detect from remote',
    'field.legacyFallback': 'Legacy fallback',
    'field.repoName': 'Repository name *',
    'field.name': 'Name *',
    'field.nameHint': 'A friendly name shown on the dashboard.',
    'field.description': 'Description',
    'field.group': 'Group / tag',
    'field.groupHint': 'Optional: categorise the repository.',
    'field.private': 'Private repository',
    'field.localPath': 'Local path *',
    'field.localPathHint': 'Select the PARENT folder. The repo is created as a subfolder with the repository name.',
    'field.fullPathPrefix': 'Full path: ',
    'field.remote': 'GitHub remote',
    'field.remoteHint': 'Optional: the GitHub user/repo identifier for sync.',
    'field.branch': 'Branch',
    'field.localPathShort': 'Local path',
    'field.status': 'Status',
    'placeholder.label': 'e.g. Personal, Work, MindFramework',
    'placeholder.githubUser': 'e.g. Daan90 or MindDevelopment',
    'placeholder.token': 'ghp_...',
    'placeholder.repoName': 'e.g. mf_server',
    'placeholder.name': 'e.g. Discord Bot',
    'placeholder.description': 'Optional description for this repository',
    'placeholder.group': 'e.g. servers, bots, websites',
    'placeholder.localPath': 'Click a folder or type a path...',
    'placeholder.remote': 'e.g. MindFramework-project/mf_Discordbot',
    'loader.loading': 'Loading...',
    'loader.error': 'Error loading.',
    'loader.empty': 'Empty folder',
    'loader.back': '.. (back)',

    // Settings
    'page.settings.title': 'Settings',
    'page.settings.subtitle': 'Manage your linked GitHub accounts. Each repo is bound to one account.',
    'settings.accountsTitle': 'GitHub Accounts',
    'settings.accountsDesc': 'Add multiple Personal Access Tokens, one per GitHub account. When creating or adding a repo, choose which account it belongs to.',
    'settings.emptyTitle': 'No accounts linked',
    'settings.emptyDesc': 'Add your first GitHub account below.',
    'settings.defaultBadge': 'DEFAULT',
    'settings.setAsDefault': 'Set as default',
    'settings.edit': 'Edit',
    'settings.addTitle': 'Add account',
    'settings.tokenHint': 'Requires the \'repo\' scope. Stored encrypted (AES-256-GCM).',
    'confirm.deleteAccount': 'Delete this account? Repos bound to it will fall back to the legacy token.',

    // Language section
    'language.sectionTitle': 'Language / Taal',
    'language.sectionDesc': 'Choose the dashboard language. Saved to your profile.',
    'language.label': 'Language',
    'language.saved': 'Language preference saved.',

    // Create repo
    'page.create.title': 'New Repository',
    'page.create.subtitle': 'Create a repository on GitHub and link a local folder.',
    'create.detailsTitle': 'Repository details',
    'create.detailsDesc': 'Fill in the details to create a new GitHub repository.',
    'alert.noAccounts': 'You don\'t have any GitHub account linked yet. Go to {link} to add one.',
    'alert.noAccountsLink': 'Settings',

    // Add repo
    'page.add.title': 'Add Repository',
    'page.add.subtitle': 'Add an existing local Git repository to the manager.',
    'add.existingTitle': 'Existing repository',
    'add.existingDesc': 'Link a local folder that is already a Git repository.',

    // Repo view
    'repoView.subtitle': 'Detailed overview and live sync console.',
    'repoView.syncRepo': 'Sync Repo',
    'repoView.syncingRepo': 'Syncing...',
    'repoView.autoSync': 'Auto-Sync',
    'repoView.stopAutoSync': 'Stop Auto-Sync',
    'repoView.commitMessage': 'Commit message',
    'repoView.commitMessagePlaceholder': 'Leave empty for auto-generated timestamp',
    'repoView.commitMessageShort': 'Commit message (optional)',
    'repoView.changes': 'changes',
    'repoView.behind': 'behind',
    'repoView.ahead': 'ahead',
    'repoView.upToDate': 'Up-to-date',
    'repoView.noAccount': 'None (legacy fallback)',
    'repoView.editAccountTitle': 'Edit account & group',
    'repoView.branchesTitle': 'Branches',
    'repoView.switchBranch': 'Switch to selected branch',
    'repoView.conflictTitle': 'Merge Conflict Detected',
    'repoView.conflictDesc': 'Automatic sync couldn\'t merge the remote changes. Choose a strategy to continue.',
    'repoView.ours': 'Use my version (ours)',
    'repoView.theirs': 'Use remote version (theirs)',
    'repoView.abort': 'Abort',
    'repoView.syncConsole': 'Sync Console',
    'repoView.syncOutput': 'sync-output',
    'repoView.syncPlaceholder': 'Click "Sync Repo" or "Auto-Sync" to start...',
    'repoView.gitStatus': 'Git Status',
    'repoView.gitStatusCmd': 'git status --porcelain',
    'repoView.noChanges': 'No changes.',
    'repoView.recentFiles': 'Recently Changed Files',
    'repoView.recentFilesCmd': 'git diff --name-status',
    'repoView.noRecentChanges': 'No recent changes.',
    'repoView.commitHistory': 'Commit History',
    'repoView.commitHistoryCmd': 'git log --oneline -20',
    'repoView.noCommits': 'No commits available.',
    'repoView.syncLogs': 'Sync Logs',
    'repoView.noSyncLogs': 'No sync logs available.',
    'repoView.syncStarting': 'Starting sync...',
    'repoView.syncComplete': 'Sync complete. Status is being updated.',
    'repoView.syncFailed': 'Sync failed: ',
    'repoView.unknownReason': 'unknown',
    'repoView.conflictResolved': 'Conflict resolved. Sync again to refresh the status.',
    'repoView.resolveFailed': 'Resolution failed.',
    'repoView.errorPrefix': 'Error: ',
    'repoView.resolving': 'Resolving...',
    'repoView.currentBranch': 'Current branch: ',
    'repoView.branchesFailed': 'Cannot load branches.',
    'repoView.switching': 'Switching...',
    'repoView.switchFailed': 'Switch failed.',

    // Diff viewer & commit detail
    'diff.title': 'Diff Viewer',
    'diff.close': 'Close',
    'diff.noDiff': 'No diff available for this file.',
    'diff.loading': 'Loading diff...',
    'commit.title': 'Commit Details',
    'commit.author': 'Author',
    'commit.email': 'Email',
    'commit.date': 'Date',
    'commit.hash': 'Hash',
    'commit.subject': 'Subject',
    'commit.body': 'Description',
    'commit.files': 'Files',
    'commit.stats': 'Stats',
    'commit.close': 'Close',
    'commit.loading': 'Loading commit details...',

    // Notifications
    'notif.sectionTitle': 'Notifications (Slack / Discord)',
    'notif.sectionDesc': 'Configure webhook URLs to receive notifications for sync events.',
    'notif.slackUrl': 'Slack Webhook URL',
    'notif.slackPlaceholder': 'https://hooks.slack.com/services/...',
    'notif.discordUrl': 'Discord Webhook URL',
    'notif.discordPlaceholder': 'https://discord.com/api/webhooks/...',
    'notif.saved': 'Notification settings saved.',
    'nav.notifications': 'Notifications',

    // Watch
    'watch.title': 'Auto-Sync Watch',
    'watch.subtitle': 'Continuous monitoring of all repositories. Changes are synced automatically.',
    'watch.start': 'Start Auto-Sync',
    'watch.stop': 'Stop Auto-Sync',
    'watch.placeholder': 'Click "Start Auto-Sync" to monitor all repos...',
    'watch.started': 'Auto-sync started. Scanning every 15 seconds...',
    'watch.stopped': 'Auto-sync stopped.',
    'watch.emptyTitle': 'No repositories',
    'watch.emptyDesc': 'Add repositories via the dashboard first.',
    'watch.loading': 'Waiting for auto-sync to start...',
    'watch.noChanges': 'No changes',
  },
};

/**
 * Vertaal een key naar de gevraagde taal. Fallbacks: key → nl → '?key?'.
 */
function t(key, lang) {
  lang = SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_LANG;
  const table = DICT[lang] || DICT[DEFAULT_LANG];
  if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
  // Fallback naar default language
  if (lang !== DEFAULT_LANG && Object.prototype.hasOwnProperty.call(DICT[DEFAULT_LANG], key)) {
    return DICT[DEFAULT_LANG][key];
  }
  return '? ' + key + ' ?';
}

/**
 * Client-side strings: subset die JS nodig heeft (alerts/confirms).
 * Ge\u00ebxposeerd via window.I18N in de header partial.
 */
function clientStrings(lang) {
  return {
    deleteRepoConfirm: t('confirm.deleteRepo', lang),
    syncAllConfirm: t('confirm.syncAll', lang),
    syncFailed: t('alert.syncFailed', lang),
    unknownError: t('alert.unknownError', lang),
    errorPrefix: t('alert.errorPrefix', lang),
    syncStarting: t('repoView.syncStarting', lang),
    syncComplete: t('repoView.syncComplete', lang),
    syncFailedRepo: t('repoView.syncFailed', lang),
    unknownReason: t('repoView.unknownReason', lang),
    conflictResolved: t('repoView.conflictResolved', lang),
    resolveFailed: t('repoView.resolveFailed', lang),
    errorPrefixRepo: t('repoView.errorPrefix', lang),
    resolving: t('repoView.resolving', lang),
    currentBranch: t('repoView.currentBranch', lang),
    branchesFailed: t('repoView.branchesFailed', lang),
    switching: t('repoView.switching', lang),
    switchFailed: t('repoView.switchFailed', lang),
    loaderLoading: t('loader.loading', lang),
    loaderError: t('loader.error', lang),
    loaderEmpty: t('loader.empty', lang),
    loaderBack: t('loader.back', lang),
    diffTitle: t('diff.title', lang),
    diffClose: t('diff.close', lang),
    diffNoDiff: t('diff.noDiff', lang),
    diffLoading: t('diff.loading', lang),
    commitTitle: t('commit.title', lang),
    commitClose: t('commit.close', lang),
    commitLoading: t('commit.loading', lang),
  };
}

/**
 * Bound versie van t() voor gebruik als EJS helper (res.locals.t).
 * const tt = makeT('nl'); tt('nav.dashboard');
 */
function makeT(lang) {
  return function (key) {
    return t(key, lang);
  };
}

/**
 * Lijst met beschikbare talen voor de settings dropdown.
 */
const langList = SUPPORTED_LANGS.map((code) => ({
  code,
  label: code === 'nl' ? 'Nederlands' : 'English',
}));

function isSupportedLang(code) {
  return SUPPORTED_LANGS.includes(code);
}

module.exports = {
  DEFAULT_LANG,
  SUPPORTED_LANGS,
  langList,
  t,
  makeT,
  clientStrings,
  isSupportedLang,
};