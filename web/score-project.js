'use strict';

// A portable project contains normalized MusicXML and the original PCM WAVs, including alternate takes.
async function spProjectData(ctl) {
  const { fileId, name, verse } = ctl.st;
  const prefix = fileId + ':';
  const xml = await spGetXml({ ...ctl.st }, () => {});
  const records = new Map();
  await Promise.allSettled([...SP_VOCAL_WRITES].filter(([key]) => key.startsWith(prefix)).map(([, write]) => write));
  const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
  const db = await spVocalIdbOpen();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('vocals', 'readonly');
    const cursor = tx.objectStore('vocals').openCursor(range);
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      records.set(entry.key, entry.value);
      entry.continue();
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  for (const [key, group] of SP_VOCAL_MEM) {
    if (key.startsWith(prefix) && (group.unsaved || group.saving)) records.set(key, spStoredTakes(group));
  }
  const tracks = [];
  for (const [key, value] of records) {
    const takes = [];
    for (const { wavBuf, fileId: oldFile, key: oldKey, ...metadata } of value.takes || [value]) {
      const bytes = new Uint8Array(wavBuf);
      const chunks = [];
      for (let i = 0; i < bytes.length; i += 24576) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
      takes.push({ ...metadata, wav: chunks.join('') });
    }
    if (takes.length) tracks.push({ part: key.slice(prefix.length), takes });
  }
  return { format: 'Rehearsal score project', version: 1, name, xml, verse, tracks };
}

async function spSaveProject(ctl) {
  try {
    const project = await spProjectData(ctl);
    const name = (project.name || 'Score').replace(/\.[^.]+$/, '').replace(/[\\/:]/g, '-') + '.rehearsal.json';
    const text = JSON.stringify(project);
    if (typeof native === 'function' && native('saveText', { name, text })) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch { toast('Could not export the entire project. Keep this score open and try again.', 6000); }
}

function spReadProject(project) {
  if (project?.format !== 'Rehearsal score project' || project.version !== 1 ||
      typeof project.xml !== 'string' || !Array.isArray(project.tracks)) throw new Error('Invalid project');
  const sc = spParse(project.xml);
  if (!sc.measures.length || !sc.lines.length) throw new Error('Empty score');
  const tracks = new Map();
  for (const { part, takes } of project.tracks) {
    if (typeof part !== 'string' || !/^\d+(?::(?:all|\d+):[\d.]+)?$/.test(part) ||
        tracks.has(part) || !Array.isArray(takes) || !takes.length) throw new Error('Invalid part');
    const lineIdx = Number(part.split(':')[0]);
    if (!sc.lines[lineIdx]) throw new Error('Unknown part');
    tracks.set(part, takes.map(t => {
      const wavBuf = Uint8Array.from(atob(t.wav), char => char.charCodeAt(0)).buffer;
      const data = new DataView(wavBuf);
      const sampleRate = data.getUint32(24, true);
      if (wavBuf.byteLength < 46 || data.getUint32(0) !== 0x52494646 || data.getUint32(8) !== 0x57415645 ||
          data.getUint16(20, true) !== 1 || data.getUint16(22, true) !== 1 || data.getUint16(34, true) !== 16 ||
          data.getUint32(40, true) !== wavBuf.byteLength - 44 || sampleRate < 8000 || sampleRate > 192000 ||
          ![t.startBeat, t.endBeat, t.recordedBpm, t.createdAt].every(Number.isFinite) ||
          t.startBeat < 0 || t.endBeat <= t.startBeat || t.recordedBpm <= 0 ||
          !Number.isInteger(t.startMeasure) || !Number.isInteger(t.endMeasure) ||
          t.startMeasure < 0 || t.endMeasure < t.startMeasure || t.endMeasure >= sc.measures.length) throw new Error('Invalid recording');
      return { lineIdx, wavBuf, sampleRate, durationSec: (wavBuf.byteLength - 44) / (2 * sampleRate),
        startBeat: t.startBeat, endBeat: t.endBeat, startMeasure: t.startMeasure, endMeasure: t.endMeasure,
        recordedBpm: t.recordedBpm, recordedTempoPct: Number(t.recordedTempoPct) || undefined,
        createdAt: t.createdAt, hadMetro: !!t.hadMetro, loopWasOn: !!t.loopWasOn };
    }));
  }
  return tracks;
}

async function spRestoreProject(project) {
  const tracks = spReadProject(project);
  const base = String(project.name || 'Score').replace(/\.[^.]+$/, '').replace(/[\\/:]/g, '-');
  const file = new File([project.xml], base + ' (restored).musicxml', { type: 'application/xml' });
  const id = uid();
  if (tracks.size) {
    await spVocalIdbDo('readwrite', store => {
      for (const [part, takes] of tracks) store.add({ takes }, id + ':' + part);
    });
  }
  try { await storeFile(file, id, { requirePersistent: true }); }
  catch (error) {
    if (S.files[id]) await deleteFile(id);
    if (tracks.size) await spVocalIdbDo('readwrite', store => {
      for (const part of tracks.keys()) store.delete(id + ':' + part);
    });
    throw error;
  }
  const verse = project.verse === 'all' ? 'all' : Number(project.verse) || undefined;
  (S.scoreSettings ||= {})[id] = { fileId: id, name: file.name, verse };
  save();
  return id;
}

async function spOpenProject(ctl) {
  const [file] = await pickFile('.json');
  if (!file) return;
  try {
    const id = await spRestoreProject(JSON.parse(await file.text()));
    ctl.switchTo(id);
    toast('Opened a new copy of the project.');
  } catch { toast('Could not restore this project. Check the backup file and available space.', 6000); }
}
