/**
 * Scambio del pacchetto del codice dopo un aggiornamento, lato processo main (feature 004). app-updater.js deposita il pacchetto verificato in pendingPackagePath (resources/app.asar.next) e chiama launchSwapScript, che affida a uno script PowerShell staccato il compito di aspettare la chiusura dell'app, mettere il pacchetto nuovo al posto di app.asar e riaprirla. reportFailedSwap, chiamata all'avvio, si accorge se lo scambio della volta prima non è riuscito (il .next è ancora lì), lo annota nel diario e lo dice a schermo.
 */

const { spawn } = require('child_process');
const os = require('os');
const path = require('path');

const { app, dialog } = require('electron');
// original-fs e non fs: il fs di Electron tratta i file .asar come archivi da aprire, non come file da leggere o spostare
const fs = require('original-fs');

const { logLine } = require('./log-journal');

function pendingPackagePath() {
  return path.join(process.resourcesPath, 'app.asar.next');
}

// Lo scambio non si può fare da qui: su Windows il pacchetto in uso resta bloccato finché il processo vive. Lo script riprova lo spostamento per qualche secondo (Windows può tardare a rilasciare il file anche dopo l'uscita) e riapre comunque l'app: se lo scambio è fallito, all'avvio reportFailedSwap trova il .next ancora lì e lo dice.
function launchSwapScript(nextPath) {
  const quote = (text) => `'${text.replace(/'/g, "''")}'`;
  const script = [
    '$deadline = (Get-Date).AddSeconds(30)',
    `while ((Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $deadline)) { Start-Sleep -Milliseconds 200 }`,
    'for ($attempt = 0; $attempt -lt 20; $attempt++) {',
    `  try { Move-Item -LiteralPath ${quote(nextPath)} -Destination ${quote(path.join(process.resourcesPath, 'app.asar'))} -Force -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 500 }`,
    '}',
    `Start-Process -FilePath ${quote(process.execPath)}`,
  ].join('\r\n');
  const scriptPath = path.join(os.tmpdir(), 'camera-pip-update.ps1');
  fs.writeFileSync(scriptPath, script);
  // Lo script parte attraverso `cmd /c start` e non con uno spawn diretto: lanciato direttamente da Electron, PowerShell viene chiuso insieme all'app e lo scambio non avviene mai (riprodotto sul PC fisso il 2026-10-21, ed è il guasto visto sul laptop con la 1.16.0). Passando da start il processo nasce staccato e sopravvive all'uscita.
  spawn(
    'cmd.exe',
    [
      '/c',
      'start',
      '""',
      '/b',
      'powershell.exe',
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      scriptPath,
    ],
    { detached: true, stdio: 'ignore', windowsHide: true },
  ).unref();
}

function reportFailedSwap() {
  const nextPath = pendingPackagePath();
  if (!app.isPackaged || !fs.existsSync(nextPath)) {
    return;
  }
  logLine(
    'anomalia',
    `aggiornamento non installato: il pacchetto nuovo è rimasto in ${nextPath}, gira ancora la ${app.getVersion()}`,
  );
  fs.rmSync(nextPath, { force: true });
  dialog.showMessageBox({
    type: 'warning',
    message: 'The last update could not be installed.',
    detail: `Camera PiP is still on version ${app.getVersion()}. Try "Check for Updates" again.`,
  });
}

module.exports = { launchSwapScript, pendingPackagePath, reportFailedSwap };
