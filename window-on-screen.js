/**
 * Dice se la finestra PiP è davvero sullo schermo (esiste, è visibile e non è ridotta a icona) e lo fa sapere alla pagina. Serve perché con backgroundThrottling spento (main.js) Chromium dichiara la pagina sempre visibile: document.hidden resta falso e visibilitychange non scatta nemmeno a finestra ridotta a icona, e chi se ne fidava continuava a lavorare per una finestra che nessuno vede (la sentinella dell'immagine ferma chiedeva una scossa al secondo, il face tracking cercava volti a piena cadenza). isWindowOnScreen è l'unica definizione di "sullo schermo" lato main, usata anche da window-repaint.js per decidere se una scossa ha senso; forwardWindowVisibility manda il valore alla pagina (canale window-visibility-changed, letto da page-visibility.js) a ogni cambio e a ogni caricamento.
 */

function isWindowOnScreen(window) {
  return (
    Boolean(window) &&
    !window.isDestroyed() &&
    window.isVisible() &&
    !window.isMinimized()
  );
}

function forwardWindowVisibility(window) {
  const send = () => {
    if (window.isDestroyed()) {
      return;
    }
    window.webContents.send(
      'window-visibility-changed',
      isWindowOnScreen(window),
    );
  };
  ['show', 'hide', 'minimize', 'restore'].forEach((eventName) =>
    window.on(eventName, send),
  );
  window.webContents.on('did-finish-load', send);
}

module.exports = { isWindowOnScreen, forwardWindowVisibility };
