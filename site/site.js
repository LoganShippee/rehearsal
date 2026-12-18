'use strict';

(function () {
  const GITHUB_BASE = 'https://github.com/LoganShippee/rehearsal/releases/latest/download';

  const isLocalHost = (
    location.protocol === 'file:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1'
  );

  function downloadUrl(file) {
    return isLocalHost ? `${GITHUB_BASE}/${file}` : `/dl/${file}`;
  }

  function applyDownloadUrls() {
    document.querySelectorAll('[data-dl-file]').forEach(el => {
      const f = el.getAttribute('data-dl-file');
      if (f) el.setAttribute('href', downloadUrl(f));
    });
  }

  function setupMobileNav() {
    const btn = document.getElementById('menu-toggle');
    const nav = document.getElementById('site-nav');
    if (!btn || !nav) return;

    function close() {
      nav.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }

    btn.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.querySelectorAll('a').forEach(a => a.addEventListener('click', close));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && nav.classList.contains('open')) {
        close();
        btn.focus();
      }
    });
    document.addEventListener('click', e => {
      if (nav.classList.contains('open') && !nav.contains(e.target) && !btn.contains(e.target)) {
        close();
      }
    });
  }

  function setupSegmentedTabs() {
    document.querySelectorAll('[data-tab-group]').forEach(group => {
      const tabs = Array.from(group.querySelectorAll('[role="tab"]'));
      if (!tabs.length) return;
      const scope = group.closest('section') || document;

      function activate(tab, moveFocus) {
        const targetId = tab.getAttribute('aria-controls');
        tabs.forEach(t => {
          const active = t === tab;
          t.setAttribute('aria-selected', active ? 'true' : 'false');
          t.tabIndex = active ? 0 : -1;
          const panelId = t.getAttribute('aria-controls');
          const panel = panelId ? scope.querySelector('#' + CSS.escape(panelId)) : null;
          if (panel) {
            panel.hidden = !active;
            if (active) {
              const iframe = panel.querySelector('iframe[data-src]');
              if (iframe && !iframe.getAttribute('src')) {
                const localWeb = iframe.getAttribute('data-local-web');
                const src = (isLocalHost && localWeb)
                  ? 'http://127.0.0.1:8767/' + localWeb.replace(/^\/+/, '')
                  : iframe.getAttribute('data-src');
                if (src) iframe.setAttribute('src', src);
              }
            }
          }
        });
        const captionEl = scope.querySelector('[data-tab-caption]');
        const cap = tab.getAttribute('data-caption');
        if (captionEl && cap) captionEl.textContent = cap;
        if (moveFocus) tab.focus();
      }

      tabs.forEach((tab, idx) => {
        tab.addEventListener('click', () => activate(tab, false));
        tab.addEventListener('keydown', e => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            activate(tabs[(idx + 1) % tabs.length], true);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            activate(tabs[(idx - 1 + tabs.length) % tabs.length], true);
          }
        });
      });
    });
  }

  function setupInquiryForm() {
    const form = document.getElementById('inquiry-form');
    if (!form) return;
    const status = document.getElementById('inquiry-status');
    const submitBtn = document.getElementById('inquiry-submit');

    function setStatus(ok, msg) {
      if (!status) return;
      status.className = `form-status ${ok ? 'ok' : 'err'}`;
      status.textContent = msg;
    }

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(form);
      const payload = {
        kind: String(fd.get('kind') || 'po'),
        name: String(fd.get('name') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        school: String(fd.get('school') || '').trim(),
        role: String(fd.get('role') || '').trim(),
        platform: String(fd.get('platform') || '').trim(),
        message: String(fd.get('message') || '').trim(),
        website: String(fd.get('website') || '').trim(),
      };
      if (!payload.name || !payload.email) {
        setStatus(false, 'Please enter your name and school email address.');
        return;
      }

      if (isLocalHost) {
        const subject = encodeURIComponent(`[Rehearsal ${payload.kind.toUpperCase()}] ${payload.school || payload.name}`);
        const body = encodeURIComponent(
          `Name: ${payload.name}\nEmail: ${payload.email}\nSchool/District: ${payload.school}\nEnsembles/Role: ${payload.role}\nPlatform: ${payload.platform}\n\nNotes:\n${payload.message}`
        );
        setStatus(true, 'Local preview: opening your email client to send to privacy@rehearsalmusic.com.');
        window.location.href = `mailto:privacy@rehearsalmusic.com?subject=${subject}&body=${body}`;
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      setStatus(true, 'Sending your request…');
      try {
        const res = await fetch('/api/inquiry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          form.reset();
          setStatus(true, 'Request sent! Expect a reply from rehearsalmusic.com within 1 school day.');
        } else {
          setStatus(false, data.error || 'Could not send right now. Please email privacy@rehearsalmusic.com directly.');
        }
      } catch {
        setStatus(false, 'Network error sending request. Please email privacy@rehearsalmusic.com directly.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function setupLightbox() {
    const imgs = document.querySelectorAll('img[data-zoom]');
    if (!imgs.length) return;

    const grid = document.querySelector('img.pdf-thumb[data-zoom]')?.closest('.pdf-grid');
    if (grid) {
      const hint = document.createElement('p');
      hint.className = 'pdf-meta';
      hint.textContent = 'Select a page image to enlarge it before downloading.';
      grid.before(hint);
    }

    const backdrop = document.createElement('div');
    backdrop.className = 'lightbox-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Enlarged screenshot');
    backdrop.innerHTML =
      '<div class="lightbox-dialog">' +
        '<div class="lightbox-head">' +
          '<span class="lightbox-caption"></span>' +
          '<button type="button" class="lightbox-close" aria-label="Close enlarged image">Close</button>' +
        '</div>' +
        '<img class="lightbox-img" alt="">' +
      '</div>';
    document.body.appendChild(backdrop);

    const modalImg = backdrop.querySelector('.lightbox-img');
    const modalCap = backdrop.querySelector('.lightbox-caption');
    const closeBtn = backdrop.querySelector('.lightbox-close');
    let lastFocus = null;

    function open(img) {
      lastFocus = document.activeElement;
      modalImg.src = img.currentSrc || img.src;
      modalImg.alt = img.alt || '';
      modalCap.textContent = img.getAttribute('data-zoom-caption') || img.alt || '';
      backdrop.hidden = false;
      closeBtn.focus();
    }

    function close() {
      if (backdrop.hidden) return;
      backdrop.hidden = true;
      modalImg.removeAttribute('src');
      if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    imgs.forEach(img => {
      img.setAttribute('tabindex', '0');
      img.setAttribute('role', 'button');
      img.setAttribute('title', 'Click to enlarge');
      img.addEventListener('click', () => open(img));
      img.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open(img);
        }
      });
    });

    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', e => {
      if (e.target === backdrop) close();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !backdrop.hidden) close();
    });
  }

  function applyLocalEmbeds() {
    if (!isLocalHost) return;
    document.querySelectorAll('iframe[data-local-web]').forEach(f => {
      const p = f.getAttribute('data-local-web');
      if (p && f.getAttribute('src')) {
        f.setAttribute('src', 'http://127.0.0.1:8767/' + p.replace(/^\/+/, ''));
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupMobileNav();
    setupSegmentedTabs();
    applyDownloadUrls();
    applyLocalEmbeds();
    setupInquiryForm();
    setupLightbox();
  });
})();
