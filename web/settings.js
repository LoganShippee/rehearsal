// Settings screen: consolidated single-page layout with a compact status strip and 4 combined cards.
// editor.js's settingsTab() builds each card; this file combines related settings into scannable groups.
// Every existing data-bind / data-action / mount id (#hw-settings-card, #hws-card, #upd-card, #backup-list) is preserved.
window.SETTINGS_UI = (() => {
  const escSafe = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  function rhythmLabel() {
    const cur = (typeof S !== 'undefined' && S.settings?.rhythmSystem) || 'numbers';
    const list = typeof RHYTHM_SYSTEMS !== 'undefined' ? RHYTHM_SYSTEMS : [['numbers', 'Numbers (1 e & a)']];
    const hit = list.find(([v]) => v === cur);
    return hit ? hit[1] : cur;
  }
  function syncStatus() {
    const st = window.HWSYNC?.state;
    if (st === 'ready') return { text: 'Backed up', cls: 'ok' };
    if (st === 'off') return { text: 'Off', cls: 'muted' };
    return { text: 'Not signed in', cls: 'muted' };
  }
  function statusStrip() {
    const sim = (typeof S !== 'undefined' && S.settings?.sim) || {};
    const ver = (typeof WEB_VERSION !== 'undefined' && WEB_VERSION) || (typeof UPD !== 'undefined' && UPD.current) || '—';
    const sync = syncStatus();
    return `<div class="setup-status-strip">
      <div class="setup-stat"><span class="setup-stat-k">Rhythm counts</span><b>${escSafe(rhythmLabel())}</b></div>
      <div class="setup-stat"><span class="setup-stat-k">Cloud sync</span><b class="setup-stat-${sync.cls}">${escSafe(sync.text)}</b></div>
      <div class="setup-stat"><span class="setup-stat-k">Test mode</span><b class="${sim.on ? 'setup-stat-warn' : 'setup-stat-muted'}">${sim.on ? 'On (' + escSafe(sim.time || '') + ')' : 'Off'}</b></div>
      <div class="setup-stat"><span class="setup-stat-k">Version</span><b>${escSafe(ver)}</b></div>
    </div>`;
  }
  function embed(html) {
    return html ? `<div class="setup-set-embed">${html}</div>` : '';
  }
  function section(html) {
    return html ? `<div class="setup-set-sec">${embed(html)}</div>` : '';
  }
  function tidyBookmarks(html) {
    if (!html || (typeof IS_NATIVE !== 'undefined' && IS_NATIVE)) return html;
    // Web mode: replace native-only Drive/Chrome hint with accurate browser copy
    return html.replace(
      /Sign in to Google once in any web window \(or the Drive window\) and every window stays signed in\./,
      'Add quick links you open often during class.'
    );
  }

  function render(c) {
    const native = typeof IS_NATIVE !== 'undefined' && IS_NATIVE;
    const classroomCard = `<div class="card setup-set-card">
      <div class="setup-set-title"><h2>Classroom, Display &amp; Notation</h2><span class="small muted">Present screen messages, clock, rhythm counts &amp; grading</span></div>
      ${section(c.present)}
      <div class="setup-set-sec">
        <div class="setup-set-sub">
          <h3>Notation &amp; Rhythm counts</h3>
          ${c.rhythm}
        </div>
      </div>
      ${section(c.grading)}
    </div>`;

    const soundCard = `<div class="card setup-set-card">
      <div class="setup-set-title"><h2>Sound &amp; Playhead Sync</h2><span class="small muted">Audio levels and visual playhead timing for this device</span></div>
      ${section(c.sound)}
    </div>`;

    const cloudBlock = native ? c.cloud : (c.webCloud || '');
    const accountCard = `<div class="card setup-set-card">
      <div class="setup-set-title"><h2>Account, Cloud Sync &amp; Backups</h2><span class="small muted">Online Homework account, cloud backup &amp; export files</span></div>
      ${section(c.homework)}
      ${cloudBlock ? `<div class="setup-set-sec">${native ? embed(cloudBlock) : cloudBlock}</div>` : ''}
      ${section(c.backups)}
      ${section(c.backup)}
      ${c.danger ? `<div class="setup-set-sec">${c.danger}</div>` : ''}
    </div>`;

    const miscCard = `<div class="card setup-set-card">
      <div class="setup-set-title"><h2>Bookmarks, Test Mode &amp; Updates</h2><span class="small muted">Quick links, schedule testing &amp; app version</span></div>
      ${section(tidyBookmarks(c.bookmarks))}
      ${native ? section(c.drive) : ''}
      ${section(c.test)}
      ${section(c.updates)}
      ${section(c.coffee)}
    </div>`;

    return `<div class="setup-settings">${statusStrip()}${classroomCard}${soundCard}${accountCard}${miscCard}</div>`;
  }
  return { render };
})();
