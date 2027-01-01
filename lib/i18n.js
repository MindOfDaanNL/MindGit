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
  nl: require('./i18n/dict-nl'),
  en: require('./i18n/dict-en'),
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
    syncQueued: t('repoView.syncQueued', lang),
    syncTimeout: t('repoView.syncTimeout', lang),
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
    filesConfirmLeave: t('files.confirmLeave', lang),
    filesConfirmDelete: t('files.confirmDelete', lang),
    filesCreatePrompt: t('files.createPrompt', lang),
    filesRenamePrompt: t('files.renamePrompt', lang),
    filesCreated: t('files.created', lang),
    filesRenamed: t('files.renamed', lang),
    filesDeleted: t('files.deleted', lang),
    filesConflict: t('files.conflict', lang),
    filesSaveError: t('files.saveError', lang),
    filesLoadError: t('files.loadError', lang),
    filesUnsaved: t('files.unsaved', lang),
    filesSaved: t('files.saved', lang),
    filesSelect: t('files.select', lang),
    filesLoading: t('files.loading', lang),
    filesEmpty: t('files.empty', lang),
    filesBinary: t('files.binary', lang),
    filesTooLarge: t('files.tooLarge', lang),
    filesSymlink: t('files.symlink', lang),
    filesTruncated: t('files.truncated', lang),
    filesLoadMore: t('files.loadMore', lang),
    filesNodeOffline: t('files.nodeOffline', lang),
    filesAgentUpdate: t('files.agentUpdate', lang),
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
