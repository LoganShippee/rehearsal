'use strict';

// The homepage's live demos (index.html). Tabs, menu and local preview are in site.js.
(function () {
  const examples = [
    {
      name: 'Concert Band', tool: 'sight', resource: 'fingering-charts', label: 'Band fingering charts',
      tasks: [
        'Play a concert B♭. Listen across the room and match the sound.',
        'Clap the first four bars. Where do the woodwinds enter?',
        'Start at bar 24. Let the trumpet melody carry over the low brass.',
        'Mark your next breath in the longest phrase.'
      ]
    },
    {
      name: 'Concert Choir', tool: 'piano', resource: 'choir-warmups', label: 'Choir warm-ups',
      tasks: [
        'Hum gently on one note. Open to “ah” without changing the pitch.',
        'Sing the first phrase on solfège. Listen for the return to do.',
        'Start at bar 16. Match the vowel on the long note, then release together.',
        'Circle one word whose final consonant needs a cleaner release.'
      ]
    },
    {
      name: 'String Orchestra', tool: 'score', resource: 'sight-reading-exercises', label: 'Sight-reading exercises',
      tasks: [
        'Start on open D. Use the whole bow for four steady beats.',
        'Count the rests aloud, then play the first line pizzicato.',
        'Start at bar 12. Listen for the melody moving from violins to cellos.',
        'Mark the bow direction at the start of the second phrase.'
      ]
    }
  ];

  function setupSample() {
    const ensembles = document.querySelectorAll('.ensembles button');
    const activities = document.querySelectorAll('.agenda button');
    const printable = document.getElementById('suggested-print');
    let current = examples[0];

    function selectActivity(index) {
      activities.forEach((button, i) => button.setAttribute('aria-pressed', i === index));
      document.querySelector('.prompt h3').textContent = activities[index].firstChild.textContent.trim();
      document.querySelector('.prompt p').textContent = current.tasks[index];
    }

    ensembles.forEach((button, index) => button.addEventListener('click', () => {
      current = examples[index];
      ensembles.forEach(el => el.setAttribute('aria-pressed', el === button));
      document.getElementById('ensemble-name').textContent = current.name;
      selectActivity(0);
      printable.href = current.resource + '.html';
      printable.textContent = current.label;
      document.getElementById('t-' + current.tool).click();
    }));
    activities.forEach((button, i) => button.addEventListener('click', () => selectActivity(i)));
  }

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
    setupSample();
    forwardGameKeys();
  });
})();
