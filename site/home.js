'use strict';

// The homepage's live demos (index.html). Tabs, menu and local preview are in site.js.
(function () {
  // Space and Up play Rhythm Rush even before the visitor clicks inside it, but only while the game is on
  // screen: otherwise Space has to keep scrolling the page.
  function forwardGameKeys() {
    const panel = document.getElementById('panel-rush');
    const game = panel && panel.querySelector('iframe');
    if (!game) return;
    const send = (action, e) => {
      if (e.code !== 'Space' && e.code !== 'ArrowUp') return;
      // The Games tab itself is fine: it still has focus right after choosing it.
      if (e.target.id !== 't-rush' && e.target.closest && e.target.closest('input, textarea, select, button, a')) return;
      const box = game.getBoundingClientRect(), middle = box.top + box.height / 2;
      if (!box.height || middle < 0 || middle > innerHeight) return;
      e.preventDefault();
      if (action === 'down' && e.repeat) return;
      game.contentWindow.postMessage({ type: 'rd-key', action }, '*');
    };
    addEventListener('keydown', e => send('down', e), true);
    addEventListener('keyup', e => send('up', e), true);
  }

  document.addEventListener('DOMContentLoaded', () => {
    forwardGameKeys();
  });
})();
