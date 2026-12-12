/**
 * Aggiornamento dell'app, lato processo main (feature 004). checkForUpdates parte dalla voce di menu, checkForUpdatesAtStartup a ogni avvio: entrambe leggono dal server di casa il latest.json pubblicato da publish.js e lo confrontano con la versione installata. Se c'è una versione più nuova, offerUpdate chiede ad Andrea se installarla e, se conferma, scarica il nuovo pacchetto del codice (resources/app.asar), ne verifica l'impronta SHA-256 e lo passa ad app-update-swap.js, che lo mette al posto di quello in uso ad app chiusa e la riapre. Si aggiorna solo il codice, mai il motore Electron: se la versione nuova richiede un Electron diverso, l'avviso rimanda allo zip completo. Dal menu ogni esito diventa un avviso a schermo; all'avvio l'app parla solo se c'è una versione nuova da proporre. Ogni passo lascia una riga "aggiornamento" nel diario.
 */

const crypto = require('crypto');

const { app, dialog, net } = require('electron');
// original-fs e non fs: il fs di Electron tratta i file .asar come archivi da aprire, non come file da leggere o spostare
const fs = require('original-fs');

const { launchSwapScript, pendingPackagePath } = require('./app-update-swap');
const { logLine } = require('./log-journal');

const RELEASES_URL = 'https://home-server.tail6fec67.ts.net/ota/camera-pip/';
const LATEST_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 180000; // ~14 MB anche su una rete lenta

async function checkForUpdates(window) {
  logLine(
    'aggiornamento',
    `controllo richiesto dal menu, installata ${app.getVersion()}`,
  );
  try {
    if (!app.isPackaged) {
      throw new Error(
        'updates work only in the installed app, not when started from the source folder',
      );
    }
    const latest = await fetchLatest();
    if (!isNewerVersion(latest.version, app.getVersion())) {
      logLine(
        'aggiornamento',
        `già all'ultima versione (${latest.version} sul server)`,
      );
      await dialog.showMessageBox(window, {
        type: 'info',
        message: `Camera PiP is up to date (v${app.getVersion()}).`,
      });
      return;
    }
    await offerUpdate(window, latest);
  } catch (error) {
    await reportUpdateFailure(window, error);
  }
}

// Silenziosa se è già l'ultima o se il server non si raggiunge: il laptop fuori casa non deve ricevere un avviso a ogni avvio. Se Andrea rifiuta, la proposta torna al prossimo avvio.
async function checkForUpdatesAtStartup(window) {
  if (!app.isPackaged) {
    return;
  }
  let latest;
  try {
    latest = await fetchLatest();
  } catch (error) {
    logLine('aggiornamento', `controllo all'avvio saltato: ${error.message}`);
    return;
  }
  if (!isNewerVersion(latest.version, app.getVersion())) {
    return;
  }
  logLine(
    'aggiornamento',
    `all'avvio: sul server c'è la ${latest.version}, installata ${app.getVersion()}`,
  );
  try {
    await offerUpdate(window, latest);
  } catch (error) {
    await reportUpdateFailure(window, error);
  }
}

async function offerUpdate(window, latest) {
  if (latest.electronVersion !== process.versions.electron) {
    await offerFullPackage(window, latest);
    return;
  }
  if (!(await confirmUpdate(window, latest))) {
    logLine(
      'aggiornamento',
      `aggiornamento a ${latest.version} rifiutato da Andrea`,
    );
    return;
  }
  await installUpdate(latest);
}

async function reportUpdateFailure(window, error) {
  logLine('aggiornamento', `fallito: ${error.message}`);
  await dialog.showMessageBox(window, {
    type: 'error',
    message: 'Update failed',
    detail: error.message,
  });
}

async function fetchLatest() {
  let response;
  try {
    response = await net.fetch(`${RELEASES_URL}latest.json`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(LATEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(
      `The update server cannot be reached: the laptop must be on the home network (Tailscale). (${error.message})`,
    );
  }
  if (!response.ok) {
    throw new Error(`The update server answered ${response.status}.`);
  }
  return response.json();
}

function isNewerVersion(candidate, installed) {
  const candidateParts = candidate.split('.').map(Number);
  const installedParts = installed.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (candidateParts[index] !== installedParts[index]) {
      return candidateParts[index] > installedParts[index];
    }
  }
  return false;
}

async function offerFullPackage(window, latest) {
  logLine(
    'aggiornamento',
    `${latest.version} richiede Electron ${latest.electronVersion} (installato ${process.versions.electron}): serve lo zip completo`,
  );
  await dialog.showMessageBox(window, {
    type: 'warning',
    message: `Version ${latest.version} needs a full reinstall.`,
    detail: `It runs on a newer engine, so it cannot be installed from the menu. Download it from:\n${RELEASES_URL}${latest.zipFile}`,
  });
}

async function confirmUpdate(window, latest) {
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: `Version ${latest.version} is available (installed: ${app.getVersion()}).`,
    detail: 'Camera PiP will close and reopen by itself, already updated.',
    buttons: ['Update now', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
  });
  return response === 0;
}

async function installUpdate(latest) {
  logLine('aggiornamento', `scarico ${latest.asarFile}`);
  const response = await net.fetch(`${RELEASES_URL}${latest.asarFile}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Download failed: the server answered ${response.status}.`);
  }
  const packageBytes = Buffer.from(await response.arrayBuffer());
  const digest = crypto.createHash('sha256').update(packageBytes).digest('hex');
  if (digest !== latest.sha256) {
    throw new Error(
      'The downloaded update is damaged (checksum mismatch). Nothing was changed.',
    );
  }
  const nextPath = pendingPackagePath();
  await fs.promises.writeFile(nextPath, packageBytes);
  logLine(
    'aggiornamento',
    `pacchetto ${latest.version} verificato, chiudo l'app per lo scambio`,
  );
  launchSwapScript(nextPath);
  app.quit();
}

module.exports = { checkForUpdates, checkForUpdatesAtStartup };
