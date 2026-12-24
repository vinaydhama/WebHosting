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
  return canonicalResultsSource({ EventDetails: events, EventList: meet?.EventList, SwimmerDetails: meet?.SwimmerDetails, ResultsSettings:meet?.ResultsSettings });
}

function resultStatusSnapshot(event) {
  return JSON.stringify(canonicalResultsSource({ eventStatus:event?.eventStatus, EventStatus:event?.EventStatus, ResultStatus:event?.ResultStatus, EventResults:event?.EventResults }));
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

function confirmResultsPublish(message, title = 'Confirm results upload') {
  const dialog = document.getElementById('resultsPublishDialog');
  const form = document.getElementById('resultsPublishForm');
  const cancel = document.getElementById('resultsPublishCancel');
  document.getElementById('resultsPublishTitle').textContent = title;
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
    if (!meetKey || !baseline) {
      if (eventId === null) EventResultsDict = {};
      else delete EventResultsDict[eventId];
      if (typeof getEl === 'function' && getEl('ReportTitle')?.innerText === ReporTitles[6]) {
        initResultSheet('tblEventResults'); UpdateReportTitle(6); plotEventTblNew();
      }
      finishResultsProgress(feedback, eventId === null ? 'Cleared all calculated results locally. Load the meet from Cloud to clear stored results.' : 'Cleared this calculated result locally. Load the meet from Cloud to clear stored results.', 'info');
      return;
    }
    const calculationVersion = resultsCalculationVersion;
    if (!meetKey || !baseline) throw new Error('Load this meet from Firebase before uploading results.');
    if (resultsCalculationInProgress) throw new Error('Wait for results calculation to finish before uploading.');
    const calculationSettings = EejoResultsSettings.normalize({ PointsScheme:pointsArray, PrecisionDigits:resultPrecisionDigits });
    if (!calculationSettings) throw new Error('Select a valid points scheme and precision before uploading.');
    if (resultsSettingsNeedsReview) throw new Error('Review and confirm the meet result settings before submitting.');
    if (!resultsCalculatedSettings || !EejoResultsSettings.same(resultsCalculatedSettings, calculationSettings)) throw new Error('Recalculate results with the current settings before submitting.');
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
        StagedAt: new Date().toISOString(), EventID: id,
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
    for (const { key } of records) {
      if (resultStatusSnapshot(remote.EventDetails[key]) !== resultStatusSnapshot(baseline.EventDetails?.[key])) throw new Error(`Results or status for ${key} changed since loading. Reload before submitting.`);
    }
    for (const { key } of records) {
      const heats = Object.values(remote.EventDetails[key]?.HeatList || {});
      if (heats.some(heat => Object.values(heat?.BoardList || {}).some(board => EejoRelayHeatTools.isDummyRelayBoard(board)))) {
        throw new Error('This event contains dummy relay teams. Replace or remove all placeholders before publishing.');
      }
    }
    const alreadyPublished = records.filter(({ key }) => {
      const event = remote.EventDetails[key];
      return EejoEventPublicationStatus.isPublished(event);
    });
    clearTimeout(timer); timer = null;
    if (alreadyPublished.length) {
      const text = `${alreadyPublished.length} of ${records.length} selected event(s) are already published. Uploading will replace their existing published results. Continue?`;
      pauseResultsProgress(feedback);
      if (!await confirmResultsPublish(text)) { finishResultsProgress(feedback, 'Results upload cancelled.', 'info'); return; }
    }
    if (resultsCloudKey !== meetKey || resultsLoadSequence !== sequence || resultsCalculationVersion !== calculationVersion || resultsCalculationInProgress || !EejoResultsSettings.same(calculationSettings, { PointsScheme:pointsArray, PrecisionDigits:resultPrecisionDigits }) || !button.isConnected) throw new Error('The selected meet or results changed. Recalculate before uploading.');
    const settingsKey = EejoResultsSettings.updateMeet(remote, calculationSettings, EejoResultCertificateMetadata.encodeResultKey);
    records.forEach(({ key, data }) => {
      data.SettingsKey = settingsKey;
      remote.EventDetails[key].EventResults = data;
      EejoEventPublicationStatus.setStatus(remote.EventDetails[key], EejoEventPublicationStatus.READY);
      delete remote.EventDetails[key].EventStatus;
      delete remote.EventDetails[key].ResultStatus;
    });
    const migratedRows = migrateMeetResultKeys(remote);
    timer = setTimeout(() => controller.abort(), 30000);
    writing = true;
    updateResultsProgress(feedback, migratedRows ? `Submitting results to cloud and updating ${migratedRows} old certificate key(s)…` : 'Submitting event results to cloud…');
    const put = await fetch(url, { method: 'PUT', signal: controller.signal, headers: { 'Content-Type': 'application/json', 'If-Match': etag }, body: JSON.stringify(remote) });
    if (!put.ok) throw new Error(put.status === 412 ? 'The Firebase meet changed during upload. Reload and recalculate.' : `Firebase rejected the upload (HTTP ${put.status}).`);
    if (resultsCloudKey === meetKey && resultsLoadSequence === sequence) {
      resultsCloudBaseline.ResultsSettings = JSON.parse(JSON.stringify(remote.ResultsSettings));
      if (MeetUpdatedData) MeetUpdatedData.ResultsSettings = JSON.parse(JSON.stringify(remote.ResultsSettings));
      Object.entries(remote.EventDetails || {}).forEach(([key, event]) => {
        if (!resultsCloudBaseline.EventDetails[key]) return;
        if (event.EventResults) resultsCloudBaseline.EventDetails[key].EventResults = JSON.parse(JSON.stringify(event.EventResults));
        if (records.some(record => record.key === key)) {
          resultsCloudBaseline.EventDetails[key].eventStatus = EejoEventPublicationStatus.READY;
          delete resultsCloudBaseline.EventDetails[key].EventStatus;
          delete resultsCloudBaseline.EventDetails[key].ResultStatus;
        }
        if (MeetUpdatedData?.EventDetails?.[key] && records.some(record => record.key === key)) {
          MeetUpdatedData.EventDetails[key].EventResults = JSON.parse(JSON.stringify(event.EventResults));
          MeetUpdatedData.EventDetails[key].eventStatus = EejoEventPublicationStatus.READY;
          delete MeetUpdatedData.EventDetails[key].EventStatus;
          delete MeetUpdatedData.EventDetails[key].ResultStatus;
        }
      });
      console.info('[Eejo Results] Published event results', { meetKey, events: records.map(record => record.key), migratedRows });
      if (getEl('ReportTitle')?.innerText === ReporTitles[6]) {
        initResultSheet('tblEventResults'); UpdateReportTitle(6); plotEventTblNew();
      }
    }
    updateResultsProgress(feedback, 'Cloud results saved. Saving local copy…');
    const local = await mirrorFirebaseUpload(url);
    const migrationMessage = migratedRows ? ` Updated ${migratedRows} old certificate key(s).` : '';
    const message = local.ok ? `Staged ${records.length} event result(s) as Ready To Publish and saved the local copy.${migrationMessage}` : `Results are awaiting approval in Firebase, but the local copy failed. Check folder access and try again.${migrationMessage}`;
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

async function resetEventResults(eventId, button) {
  if (resultsPublishInProgress) return;
  resultsPublishInProgress = true;
  button.disabled = true;
  const feedback = beginResultsProgress('Checking event results before reset…');
  let writing = false;
  let timer;
  const controller = new AbortController();
  try {
    const meetKey = resultsCloudKey;
    const baseline = resultsCloudBaseline;
    const sequence = resultsLoadSequence;
    if (!meetKey || !baseline) {
      if (eventId === null) EventResultsDict = {};
      else delete EventResultsDict[eventId];
      if (typeof getEl === 'function' && getEl('ReportTitle')?.innerText === ReporTitles[6]) {
        initResultSheet('tblEventResults'); UpdateReportTitle(6); plotEventTblNew();
      }
      finishResultsProgress(feedback, eventId === null ? 'Cleared calculated results locally. Load the meet from Cloud to clear stored results.' : 'Cleared this calculated result locally. Load the meet from Cloud to clear stored results.', 'info');
      return;
    }
    const eventKey = eventId === null ? null : resultsEventKeys[eventId];
    if (eventId !== null && (!eventKey || !baseline.EventDetails?.[eventKey])) throw new Error('This event key is missing or ambiguous. Reload the meet.');
    const url = `${MeetDataFirebaseURL}/${encodeURIComponent(meetKey)}.json`;
    timer = setTimeout(() => controller.abort(), 30000);
    updateResultsProgress(feedback, 'Checking the latest Firebase data…');
    const get = await fetch(url, { signal:controller.signal, headers:{ 'X-Firebase-ETag':'true' } });
    if (!get.ok) throw new Error(`Could not check the Firebase meet (HTTP ${get.status}).`);
    const remote = await get.json();
    const etag = get.headers.get('ETag');
    if (!remote || typeof remote !== 'object' || Array.isArray(remote) || !etag) throw new Error('The Firebase meet is missing or cannot be checked.');
    if (JSON.stringify(resultsSourceInputs(remote)) !== JSON.stringify(resultsSourceInputs(baseline))) throw new Error('The Firebase source data changed. Reload the meet before resetting results.');
    const targets = eventId === null
      ? Object.entries(remote.EventDetails || {}).filter(([, event]) => event?.EventResults || Number(event?.eventStatus) === EejoEventPublicationStatus.PUBLISHED).map(([key]) => key)
      : [eventKey];
    if (!targets.length) {
      if (eventId === null) {
        EventResultsDict = {};
        finishResultsProgress(feedback, 'No cloud result records were found. Cleared calculated results from this report.', 'info');
        return;
      }
      throw new Error('This event has no result records to reset.');
    }
    for (const key of targets) {
      if (!remote.EventDetails?.[key]) throw new Error(`Event ${key} is missing from Firebase.`);
      if (resultStatusSnapshot(remote.EventDetails[key]) !== resultStatusSnapshot(baseline.EventDetails[key])) throw new Error(`Results or status for ${key} changed since loading. Reload before resetting.`);
    }
    const publicCount = targets.filter(key => EejoEventPublicationStatus.isPublished(remote.EventDetails[key])).length;
    const scope = eventId === null ? `all ${targets.length} event result record(s)` : `the result record for ${eventId}`;
    const publicWarning = publicCount ? ` This will also unpublish ${publicCount} event(s) currently visible in Public Results.` : '';
    if (!await confirmResultsPublish(`Clear ${scope} from Firebase and return affected event statuses to Ready To Publish? The result records and rows will be removed.${publicWarning} This action cannot be undone from this page.`, eventId === null ? 'Confirm clear all results' : 'Confirm result reset')) {
      finishResultsProgress(feedback, 'Results reset cancelled.', 'info');
      return;
    }
    if (resultsCloudKey !== meetKey || resultsCloudBaseline !== baseline || resultsLoadSequence !== sequence || !button.isConnected) throw new Error('The selected meet changed; reset cancelled.');
    clearTimeout(timer); timer = null;
    targets.forEach(key => {
      delete remote.EventDetails[key].EventResults;
      EejoEventPublicationStatus.setStatus(remote.EventDetails[key], EejoEventPublicationStatus.READY);
      delete remote.EventDetails[key].EventStatus;
      delete remote.EventDetails[key].ResultStatus;
    });
    writing = true;
    const put = await fetch(url, { method:'PUT', signal:controller.signal, headers:{ 'Content-Type':'application/json', 'If-Match':etag }, body:JSON.stringify(remote) });
    if (!put.ok) throw new Error(put.status === 412 ? 'The Firebase meet changed during reset. Reload and retry.' : `Firebase rejected the reset (HTTP ${put.status}).`);
    if (resultsCloudKey === meetKey && resultsCloudBaseline === baseline) {
      targets.forEach(key => {
        delete baseline.EventDetails[key].EventResults;
        baseline.EventDetails[key].eventStatus = EejoEventPublicationStatus.READY;
        delete baseline.EventDetails[key].EventStatus;
        delete baseline.EventDetails[key].ResultStatus;
        if (MeetUpdatedData?.EventDetails?.[key]) {
          delete MeetUpdatedData.EventDetails[key].EventResults;
          MeetUpdatedData.EventDetails[key].eventStatus = EejoEventPublicationStatus.READY;
          delete MeetUpdatedData.EventDetails[key].EventStatus;
          delete MeetUpdatedData.EventDetails[key].ResultStatus;
        }
      });
      console.info('[Eejo Results] Reset event results', { meetKey, events: targets });
      if (eventId === null) EventResultsDict = {};
      else delete EventResultsDict[eventId];
    }
    if (getEl('ReportTitle')?.innerText === ReporTitles[6]) {
      initResultSheet('tblEventResults'); UpdateReportTitle(6); plotEventTblNew();
    }
    updateResultsProgress(feedback, 'Cloud result reset. Saving local copy…');
    const local = await mirrorFirebaseUpload(url);
    const done = eventId === null ? `Cleared ${targets.length} event result record(s).` : 'Event result cleared.';
    finishResultsProgress(feedback, local.ok ? `${done} A new publish will be marked Ready To Publish.` : `${done} Cloud saved, but local copy failed: ${local.error}`, local.ok ? 'success' : 'error');
  } catch (error) {
    const message = writing && (error.name === 'AbortError' || error instanceof TypeError) ? 'Reset outcome is unknown. Reload Firebase before retrying.' : error.message;
    finishResultsProgress(feedback, message || 'Could not reset event results.', 'error');
  } finally {
    if (timer) clearTimeout(timer);
    resultsPublishInProgress = false;
    button.disabled = false;
  }
}