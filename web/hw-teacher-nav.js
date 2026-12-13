/* Teacher homework: the six main tabs, the two "view" switches inside them, and the class-settings checklist.
   Kept out of hw-teacher.js so that file stops growing. Pure string builders; hw-teacher.js owns state and clicks. */
(function () {
  'use strict';

  // Each tab, in order. "views" are pages that live inside a tab: All classes sits with Assignments, Leaderboard with Activity.
  const TABS = [
    { id: 'gradebook', label: 'Gradebook', views: ['gradebook'] },
    { id: 'assignments', label: 'Assignments', views: ['assignments', 'allclasses'] },
    { id: 'worksheets', label: 'Worksheets', views: ['worksheets'] },
    { id: 'students', label: 'Students', views: ['students'] },
    { id: 'activity', label: 'Activity', views: ['activity', 'board'] },
    { id: 'setup', label: 'Class settings', views: ['setup'] },
  ];

  const VIEWS = {
    assignments: [['assignments', 'Assignment list'], ['allclasses', 'All classes']],
    activity: [['activity', 'Practice activity'], ['board', 'Leaderboard']],
  };

  const tabOf = sub => (TABS.find(t => t.views.includes(sub)) || {}).id || '';

  function tabsHTML(subTab) {
    const on = tabOf(subTab);
    return `<nav class="hwt-subtabs" aria-label="Homework sections">${TABS.map(t =>
      `<button type="button" class="hwt-subtab ${on === t.id ? 'on' : ''}" ${on === t.id ? 'aria-current="page"' : ''} data-hwt="subtab" data-subtab="${t.land || t.id}">${t.label}</button>`
    ).join('')}</nav>`;
  }

  // Two-way switch under the tab strip for tabs that hold two pages. Empty for the others.
  function viewSwitchHTML(subTab) {
    const set = VIEWS[tabOf(subTab)];
    if (!set) return '';
    return `<div class="hwt-views" role="group">${set.map(([id, label]) =>
      `<button type="button" class="hwt-view ${subTab === id ? 'on' : ''}" aria-pressed="${subTab === id}" data-hwt="subtab" data-subtab="${id}">${label}</button>`
    ).join('')}</div>`;
  }

  // "Ready for students?" steps for the top of the Class settings page. Each step says what is done and what to do next.
  function checklistHTML({ escHtml, studentCount, joinCode }) {
    const rows = [
      { done: studentCount > 0, title: 'Add your students', note: studentCount > 0 ? `${studentCount} on the roster` : 'Paste a list or add them one at a time', act: `<button type="button" class="btn small" data-hwt="start-add-students">${studentCount > 0 ? 'Open roster' : 'Add students'}</button>` },
      { tip: true, done: false, title: 'Share the Class Code', note: `Students type <code>${escHtml(joinCode)}</code> on the homework page`, act: '<button type="button" class="btn small primary" data-hwt="start-see-code">Go to the code</button>' },
    ];
    return `<div class="hwt-ready"><h3>Ready for students?</h3>${rows.map(r => `
      <div class="hwt-ready-row ${r.done ? 'done' : ''}${r.tip ? ' tip' : ''}">
        <span class="hwt-ready-dot" aria-hidden="true"></span>
        <div class="grow"><div class="hwt-ready-title">${r.title}${r.done ? ' <span class="hwt-pill ok">Done</span>' : ''}</div><div class="small muted">${r.note}</div></div>
        ${r.act}
      </div>`).join('')}</div>`;
  }

  window.HWT_NAV = { tabsHTML, viewSwitchHTML, checklistHTML, tabOf };
})();
