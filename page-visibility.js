/**
 * Lato pagina della visibilità della finestra: isPageOnScreen() dice se la finestra si vede davvero, onPageShown(callback) avvisa quando torna sullo schermo. Al posto di document.hidden e di visibilitychange, che con backgroundThrottling spento restano fermi su "visibile" anche a finestra ridotta a icona: il valore vero lo manda il main (window-on-screen.js) sul canale window-visibility-changed. Finché il primo messaggio non arriva la finestra si considera visibile, come all'avvio. Chi deve smettere di lavorare quando la finestra non si vede (sentinella dell'immagine ferma, face tracking, battito del diario, flip automatico) passa da qui.
 */

let isWindowShown = true;
const pageShownCallbacks = [];

window.electronAPI.receive('window-visibility-changed', (isShown) => {
  const wasShown = isWindowShown;
  isWindowShown = isShown;
  if (isShown && !wasShown) {
    pageShownCallbacks.forEach((callback) => callback());
  }
});

function isPageOnScreen() {
  return isWindowShown;
}

function onPageShown(callback) {
  pageShownCallbacks.push(callback);
}
