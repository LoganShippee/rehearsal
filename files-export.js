// Settings > Backups > Library files: lists every file in the library and exports one at a time.
// A score that Scan & Fix confirmed is stored as its edited version (scanVerified), so that is the copy listed and exported.
// The Mac app saves through the native saveFile command (a Save dialog); the browser downloads the file.

function filesExportKind(m) {
  if (m.scanVerified) return 'Edited score';
  const mime = m.mime || '';
  if (mime === 'application/pdf') return 'PDF';
  if (/\.(mxl|musicxml|xml)$/i.test(m.name || '')) return 'Score';
  if (mime.startsWith('image/')) return 'Picture';
  if (mime.startsWith('audio/')) return 'Audio';
  if (mime.startsWith('video/')) return 'Video';
  return 'File';
}

function filesExportSize(bytes) {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// Edited scores first, then everything else by name.
function filesExportHTML() {
  const ids = Object.keys(S.files || {}).filter(id => S.files[id]);
  if (!ids.length) return '<div class="small muted">No files in your library yet.</div>';
  ids.sort((a, b) => {
    const A = S.files[a], B = S.files[b];
    if (!!A.scanVerified !== !!B.scanVerified) return A.scanVerified ? -1 : 1;
    return (A.name || '').localeCompare(B.name || '', undefined, { sensitivity: 'base', numeric: true });
  });
  return ids.map(id => {
    const m = S.files[id];
    const meta = [filesExportKind(m), filesExportSize(m.size)].filter(Boolean).join(' · ');
    return `<div class="backup-row"><span>${esc(m.name || 'File')}</span><span class="small muted">${esc(meta)}</span><button type="button" class="btn small" data-files-export="${esc(id)}">Export</button></div>`;
  }).join('');
}

async function exportLibraryFile(id) {
  const m = S.files[id];
  if (!m) return toast('That file is no longer in your library.');
  if (native('saveFile', { id, name: m.name || 'File' })) return;
  try {
    const a = document.createElement('a');
    a.href = await fileBlobURL(id);
    a.download = m.name || 'File';
    a.click();
  } catch { toast('Could not export that file.'); }
}

document.addEventListener('click', e => {
  const btn = e.target.closest?.('[data-files-export]');
  if (!btn) return;
  e.preventDefault();
  exportLibraryFile(btn.dataset.filesExport);
});
