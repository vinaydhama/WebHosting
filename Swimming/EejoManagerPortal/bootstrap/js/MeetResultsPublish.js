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

async function updateEventResults(eventId, button) {
  if (resultsPublishInProgress) return;
  resultsPublishInProgress = true;
  button.disabled = true;
  const feedback = beginResultsProgress('Checking event results before staging for review…');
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
    if (ids.some(id => !Array.isArray(EventResultsDict[id]) || !EventResultsDict[id].length)) throw new Error('An event has no result rows to stage for review.');
    const eventKeys = ids.map(id => resultsEventKeys[id]);
    if (new Set(eventKeys).size !== eventKeys.length) throw new Error('Event keys are ambiguous.');
    const records = ids.map((id, i) => ({
      key: eventKeys[i], data: {
        Published: false, Status: 'Ready to Publish', UpdatedAt: new Date().toISOString(), EventID: id,
        PrecisionDigits: resultPrecisionDigits, PointsScheme: [...pointsArray],
        Results: JSON.parse(JSON.stringify(EventResultsDict[id]))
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
      return event.EventResults?.Published === true || String(event.eventStatus ?? '').trim().toLowerCase() === 'published';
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
      remote.EventDetails[key].eventStatus = 4;
      remote.EventDetails[key].EventStatus = 'Ready to Publish';
    });
    timer = setTimeout(() => controller.abort(), 30000);
    writing = true;
    updateResultsProgress(feedback, 'Staging event results in Firebase…');
    const put = await fetch(url, { method: 'PUT', signal: controller.signal, headers: { 'Content-Type': 'application/json', 'If-Match': etag }, body: JSON.stringify(remote) });
    if (!put.ok) throw new Error(put.status === 412 ? 'The Firebase meet changed during upload. Reload and recalculate.' : `Firebase rejected the upload (HTTP ${put.status}).`);
    if (resultsCloudKey === meetKey && resultsLoadSequence === sequence) {
      records.forEach(({ key, data }) => {
        resultsCloudBaseline.EventDetails[key].EventResults = data;
        resultsCloudBaseline.EventDetails[key].eventStatus = 4;
        resultsCloudBaseline.EventDetails[key].EventStatus = 'Ready to Publish';
      });
    }
    updateResultsProgress(feedback, 'Cloud results saved. Saving local copy…');
    const local = await mirrorFirebaseUpload(url);
    const message = local.ok ? `Updated ${records.length} event result(s); they are ready for review.` : 'Results are staged in Firebase, but the local copy failed. Check folder access and try again.';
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