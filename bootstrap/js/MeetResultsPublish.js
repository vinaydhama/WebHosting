function canonicalResultsSource(value) {
  if (value == null || typeof value !== 'object') return value ?? null;
  const result = {};
  Object.keys(value).sort().forEach(key => {
    const item = canonicalResultsSource(value[key]);
    if (item !== null) result[key] = item;
  });
  return Object.keys(result).length ? result : null;
}

function resultsSourceInputs(meet) {
  const events = {};
  Object.entries(meet?.EventDetails || {}).forEach(([key, event]) => {
    if (!event || typeof event !== 'object') { events[key] = event; return; }
    const { EventResults, eventStatus, EventStatus, ResultStatus, ...source } = event;
    events[key] = source;
  });
  return canonicalResultsSource({ EventDetails: events, EventList: meet?.EventList, SwimmerDetails: meet?.SwimmerDetails });
}

function resultRowsByKey(rows) {
  const keyed = {};
  rows.forEach((row, index) => {
    const record = JSON.parse(JSON.stringify(row));
    const baseKey = String(record.ResultKey || `Result-${index + 1}`).replace(/[.#$\[\]/]/g, '_');
    let rawKey = baseKey || `Result-${index + 1}`;
    let duplicate = 1;
    let encodedKey = EejoResultCertificateMetadata.encodeResultKey(rawKey);
    while (Object.prototype.hasOwnProperty.call(keyed, encodedKey)) {
      rawKey = `${baseKey}-Row-${++duplicate}`;
      encodedKey = EejoResultCertificateMetadata.encodeResultKey(rawKey);
    }
    record.ResultKey = encodedKey;
    record.ResultKeyEncoding = 'base64url';
    keyed[encodedKey] = record;
  });
  return keyed;
}

function migrateMeetResultKeys(meet) {
  let migratedRows = 0;
  Object.values(meet?.EventDetails || {}).forEach(event => {
    const results = event?.EventResults?.Results;
    if (!results || typeof results !== 'object') return;
    const entries = Array.isArray(results)
      ? results.map((row, index) => [String(index), row])
      : Object.entries(results);
    const keyed = {};
    entries.forEach(([oldChildKey, value], index) => {
      if (!value || typeof value !== 'object') {
        keyed[oldChildKey] = value;
        return;
      }
      const row = JSON.parse(JSON.stringify(value));
      let rawKey = String(row.ResultKey || oldChildKey || `Result-${index + 1}`);
      if (row.ResultKeyEncoding === 'base64url') {
        try { rawKey = EejoResultCertificateMetadata.decodeResultKey(rawKey); }
        catch (_) { rawKey = String(oldChildKey || `Result-${index + 1}`); }
      }
      const baseRawKey = rawKey.replace(/[.#$\[\]/]/g, '_') || `Result-${index + 1}`;
      let uniqueRawKey = baseRawKey;
      let suffix = 1;
      let encodedKey = EejoResultCertificateMetadata.encodeResultKey(uniqueRawKey);
      while (Object.prototype.hasOwnProperty.call(keyed, encodedKey)) {
        uniqueRawKey = `${baseRawKey}-Row-${++suffix}`;
        encodedKey = EejoResultCertificateMetadata.encodeResultKey(uniqueRawKey);
      }
      if (oldChildKey !== encodedKey || row.ResultKey !== encodedKey || row.ResultKeyEncoding !== 'base64url') migratedRows++;
      row.ResultKey = encodedKey;
      row.ResultKeyEncoding = 'base64url';
      keyed[encodedKey] = row;
    });
    event.EventResults.Results = keyed;
  });
  return migratedRows;
}

function confirmResultsPublish(message) {
  const dialog = document.getElementById('resultsPublishDialog');
  const form = document.getElementById('resultsPublishForm');
  const cancel = document.getElementById('resultsPublishCancel');
  document.getElementById('resultsPublishMessage').textContent = message;
  return new Promise(resolve => {
    const finish = value => {
      form.removeEventListener('submit', submit); cancel.removeEventListener('click', dismiss);
      dialog.removeEventListener('cancel', dismiss); dialog.close(); resolve(value);
    };
    const submit = event => { event.preventDefault(); finish(true); };
    const dismiss = event => { event.preventDefault(); finish(false); };
    form.addEventListener('submit', submit); cancel.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', dismiss); dialog.showModal(); cancel.focus();
  });
}

async function publishEventResults(eventId, button) {
  if (resultsPublishInProgress) return;
  resultsPublishInProgress = true;
  button.disabled = true;
  const feedback = beginResultsProgress('Checking event results before publishing…');
  let writing = false;
  let timer;
  const controller = new AbortController();
  try {
    const meetKey = resultsCloudKey;
    const baseline = resultsCloudBaseline;
    const sequence = resultsLoadSequence;
    const calculationVersion = resultsCalculationVersion;
    if (!meetKey || !baseline) throw new Error('Load this meet from Firebase before uploading results.');
    if (resultsCalculationInProgress) throw new Error('Wait for results calculation to finish before uploading.');
    if (!Array.isArray(pointsArray)) throw new Error('Select a valid points scheme and recalculate results.');
    const ids = eventId === null
      ? Object.keys(EventResultsDict).filter(id => Array.isArray(EventResultsDict[id]) && EventResultsDict[id].length > 0)
      : [eventId];
    if (!ids.length || ids.some(id => !Object.prototype.hasOwnProperty.call(EventResultsDict, id) || !resultsEventKeys[id])) {
      throw new Error('Results are missing or event identifiers are ambiguous. Reload and review the meet.');
    }
    if (ids.some(id => !Array.isArray(EventResultsDict[id]) || !EventResultsDict[id].length)) throw new Error('An event has no result rows to publish.');
    const eventKeys = ids.map(id => resultsEventKeys[id]);
    if (new Set(eventKeys).size !== eventKeys.length) throw new Error('Event keys are ambiguous.');
    const records = ids.map((id, i) => ({
      key: eventKeys[i], data: {
        Published: true, Status: 'Published', PublishedAt: new Date().toISOString(), EventID: id,
        PrecisionDigits: resultPrecisionDigits, PointsScheme: [...pointsArray],
        Results: resultRowsByKey(EventResultsDict[id])
      }
    }));
    const url = `${MeetDataFirebaseURL}/${encodeURIComponent(meetKey)}.json`;
    timer = setTimeout(() => controller.abort(), 30000);
    updateResultsProgress(feedback, 'Checking the latest Firebase data…');
    const get = await fetch(url, { signal: controller.signal, headers: { 'X-Firebase-ETag': 'true' } });
    if (!get.ok) throw new Error(`Could not check the Firebase meet (HTTP ${get.status}).`);
    const remote = await get.json();
    const etag = get.headers.get('ETag');
    if (!remote || typeof remote !== 'object' || Array.isArray(remote) || !etag) throw new Error('The Firebase meet is missing or cannot be checked.');
    if (JSON.stringify(resultsSourceInputs(remote)) !== JSON.stringify(resultsSourceInputs(baseline))) throw new Error('The Firebase source data changed. Reload the meet and recalculate before uploading.');
    for (const { key } of records) if (!remote.EventDetails?.[key]) throw new Error('An event is missing from Firebase.');
    const alreadyPublished = records.filter(({ key }) => {
      const event = remote.EventDetails[key];
      return event.EventResults?.Published === true ||
        String(event.EventStatus ?? event.eventStatus ?? '').trim().toLowerCase() === 'published';
    });
    clearTimeout(timer); timer = null;
    if (alreadyPublished.length) {
      const text = `${alreadyPublished.length} of ${records.length} selected event(s) are already published. Uploading will replace their existing published results. Continue?`;
      pauseResultsProgress(feedback);
      if (!await confirmResultsPublish(text)) { finishResultsProgress(feedback, 'Results upload cancelled.', 'info'); return; }
    }
    if (resultsCloudKey !== meetKey || resultsLoadSequence !== sequence || resultsCalculationVersion !== calculationVersion || resultsCalculationInProgress || !button.isConnected) throw new Error('The selected meet or results changed. Recalculate before uploading.');
    records.forEach(({ key, data }) => {
      remote.EventDetails[key].EventResults = data;
      remote.EventDetails[key].EventStatus = 'Published';
    });
    const migratedRows = migrateMeetResultKeys(remote);
    timer = setTimeout(() => controller.abort(), 30000);
    writing = true;
    updateResultsProgress(feedback, migratedRows ? `Publishing results and updating ${migratedRows} old certificate key(s)…` : 'Publishing event results to Firebase…');
    const put = await fetch(url, { method: 'PUT', signal: controller.signal, headers: { 'Content-Type': 'application/json', 'If-Match': etag }, body: JSON.stringify(remote) });
    if (!put.ok) throw new Error(put.status === 412 ? 'The Firebase meet changed during upload. Reload and recalculate.' : `Firebase rejected the upload (HTTP ${put.status}).`);
    if (resultsCloudKey === meetKey && resultsLoadSequence === sequence) {
      Object.entries(remote.EventDetails || {}).forEach(([key, event]) => {
        if (!resultsCloudBaseline.EventDetails[key]) return;
        if (event.EventResults) resultsCloudBaseline.EventDetails[key].EventResults = JSON.parse(JSON.stringify(event.EventResults));
        if (records.some(record => record.key === key)) resultsCloudBaseline.EventDetails[key].EventStatus = 'Published';
      });
    }
    updateResultsProgress(feedback, 'Cloud results saved. Saving local copy…');
    const local = await mirrorFirebaseUpload(url);
    const migrationMessage = migratedRows ? ` Updated ${migratedRows} old certificate key(s).` : '';
    const message = local.ok ? `Published ${records.length} event result(s) and saved the local copy.${migrationMessage}` : `Results are public in Firebase, but the local copy failed. Check folder access and try again.${migrationMessage}`;
    finishResultsProgress(feedback, message, local.ok ? 'success' : 'error');
  } catch (error) {
    const message = writing && (error.name === 'AbortError' || error instanceof TypeError)
      ? 'Upload outcome is unknown. Check Firebase before retrying.' : error.message;
    console.error('Event results upload failed:', error);
    finishResultsProgress(feedback, message || 'Could not upload event results.', 'error');
  } finally {
    if (timer) clearTimeout(timer);
    resultsPublishInProgress = false;
    button.disabled = false;
  }
}