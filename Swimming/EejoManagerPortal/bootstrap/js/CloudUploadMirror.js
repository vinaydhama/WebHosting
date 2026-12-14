/* Mirror the complete Firebase meet after a successful scoped or full upload. */
let cloudMirrorQueue = Promise.resolve();
let cloudMirrorDirectory = null;
let cloudMirrorSelection = null;
let cloudMirrorDirectoryVersion = 0;
let cloudMirrorChannel = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    cloudMirrorChannel = new BroadcastChannel('EejoPortalLocalMirror');
    cloudMirrorChannel.onmessage = event => {
      if (event.data === 'directory-changed') { cloudMirrorDirectoryVersion++; cloudMirrorDirectory = null; }
    };
  }
} catch (error) { console.warn('Local folder tab sync unavailable:', error); }

function cloudMirrorDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('EejoPortalLocalMirror', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('settings');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function cloudMirrorStoredDirectory() {
  if (cloudMirrorDirectory) return cloudMirrorDirectory;
  const version = cloudMirrorDirectoryVersion;
  try {
    const db = await cloudMirrorDatabase();
    try {
      const directory = await new Promise((resolve, reject) => {
        const request = db.transaction('settings').objectStore('settings').get('directory');
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
      if (version === cloudMirrorDirectoryVersion) cloudMirrorDirectory = directory;
    } finally { db.close(); }
  } catch (error) { console.warn('Could not restore local mirror folder:', error); }
  return cloudMirrorDirectory;
}

function chooseCloudMirrorDirectory() {
  if (cloudMirrorSelection) return cloudMirrorSelection;
  const selection = cloudMirrorChooseDirectory();
  cloudMirrorSelection = selection;
  selection.finally(() => { if (cloudMirrorSelection === selection) cloudMirrorSelection = null; });
  return selection;
}

async function cloudMirrorChooseDirectory() {
  if (typeof window.showDirectoryPicker !== 'function') {
    showToast('Folder access requires Microsoft Edge or Chrome on localhost or HTTPS.', { type: 'error', persistent: true });
    return false;
  }
  try {
    // Must run directly from the user's click; the browser supplies the permission prompt.
    const directory = await window.showDirectoryPicker({ mode: 'readwrite', id: 'eejo-heat-mirror' });
    if (await directory.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Write permission was not granted.');
    cloudMirrorDirectoryVersion++;
    cloudMirrorDirectory = directory;
    let remembered = false;
    try {
      const db = await cloudMirrorDatabase();
      try {
        await new Promise((resolve, reject) => {
          const transaction = db.transaction('settings', 'readwrite');
          transaction.objectStore('settings').put(directory, 'directory');
          transaction.oncomplete = resolve;
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        });
      } finally { db.close(); }
      remembered = true;
    } catch (error) { console.warn('Folder permission could not be remembered:', error); }
    cloudMirrorDirectoryVersion++;
    cloudMirrorDirectory = directory;
    if (remembered) {
      try { cloudMirrorChannel?.postMessage('directory-changed'); } catch (error) { console.warn('Could not notify other tabs:', error); }
    }
    showToast(remembered
      ? `Local folder selected: ${directory.name}. Cloud uploads on this browser and site will save full meet copies there.`
      : `Local folder selected: ${directory.name}, but it could not be remembered. It is available only in this tab until it is closed or reloaded.`,
      { type: remembered ? 'success' : 'error', persistent: !remembered, duration: 8000 });
    return true;
  } catch (error) {
    if (error?.name !== 'AbortError') showToast('Could not select local folder: ' + error.message, { type: 'error', persistent: true });
    return false;
  }
}

function validCloudMirrorFilename(key) {
  return !!key && key !== '.' && key !== '..' && !/[<>:"/\\|?*\x00-\x1f\x7f]/.test(key) &&
    !/[ .]$/.test(key) && !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(key) && (key + '.json').length <= 255;
}

function mirrorFirebaseUpload(writeUrl) {
  const task = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const base = new URL(FirebaseURLToWrite);
      const write = new URL(writeUrl);
      if (base.origin !== write.origin || !write.pathname.startsWith(base.pathname) || !base.pathname.endsWith('/')) {
        throw new Error('Cannot determine the Firebase meet for this upload.');
      }
      const firstPart = write.pathname.slice(base.pathname.length).split('/')[0];
      const encodedKey = firstPart.endsWith('.json') ? firstPart.slice(0, -5) : firstPart;
      if (!encodedKey || !write.pathname.endsWith('.json')) throw new Error('Cannot determine the Firebase meet for this upload.');
      const key = decodeURIComponent(encodedKey);
      const meetUrl = base.origin + base.pathname + encodedKey + '.json';
      const cloudResponse = await fetch(meetUrl, { signal: controller.signal, cache: 'no-store' });
      if (!cloudResponse.ok) throw new Error(`Could not read the cloud meet (HTTP ${cloudResponse.status}).`);
      const body = await cloudResponse.text();
      const meet = JSON.parse(body);
      if (!meet || typeof meet !== 'object' || Array.isArray(meet)) throw new Error('The cloud meet is missing or invalid.');
      if (!validCloudMirrorFilename(key)) throw new Error('Firebase key cannot be used safely as a Windows filename.');
      if (cloudMirrorSelection) await cloudMirrorSelection;
      const directory = await cloudMirrorStoredDirectory();
      if (directory) {
        if (await directory.queryPermission({ mode: 'readwrite' }) !== 'granted') {
          throw new Error('Folder permission expired. Select the local Heat folder again before the next upload.');
        }
        const filename = key + '.json';
        for await (const [name] of directory.entries()) {
          if (name.toLocaleLowerCase() === filename.toLocaleLowerCase() && name !== filename) throw new Error('A differently cased Firebase key already uses this filename.');
        }
        const file = await directory.getFileHandle(filename, { create: true });
        const writable = await file.createWritable();
        try { await writable.write(body); await writable.close(); }
        catch (error) { try { await writable.abort(); } catch (_) {} throw error; }
        return { ok: true, message: `Saved complete cloud meet to ${directory.name}/${filename}.` };
      }
      if (!/^https?:$/.test(window.location.protocol)) throw new Error('Choose the local Heat folder before uploading.');
      const response = await fetch('/_mirror_cloud_upload', {
        method: 'POST', credentials: 'same-origin', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Eejo-Firebase-Key': encodeURIComponent(key) }, body
      });
      if (response.status === 401 || response.status === 403) throw new Error(`The Eejo server denied the local save (HTTP ${response.status}). Sign in, or choose a local Heat folder in this tab.`);
      if (response.status === 404 || response.status === 405) throw new Error('This web host cannot save local files. Choose the local Heat folder in this tab. Folder selections are specific to the browser and site address.');
      let result;
      try { result = await response.json(); }
      catch (_) { throw new Error(`The web host returned an unexpected local-save response (HTTP ${response.status}). Choose the local Heat folder in this tab.`); }
      if (!response.ok || !result.ok) throw new Error(result.message || `HTTP ${response.status}`);
      return { ok: true, message: result.message };
    } catch (error) {
      return { ok: false, error: error?.name === 'AbortError' ? 'Local save timed out.' : (error?.message || 'Local save failed.') };
    } finally {
      clearTimeout(timeout);
    }
  };
  const result = cloudMirrorQueue.then(task, task);
  cloudMirrorQueue = result.then(() => undefined, () => undefined);
  return result;
}