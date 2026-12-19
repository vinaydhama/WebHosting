(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EejoEventPublicationStatus = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // 5 is reserved for the existing Canceled event state; this enum is not HeatStatus.
  const READY = 4, PUBLISHED = 6;
  function isPublished(event) {
    const result = event?.EventResults;
    if (!result || typeof result !== 'object') return false;
    // Explicit legacy flags take precedence, including false in conflicting records.
    if (Object.prototype.hasOwnProperty.call(result, 'Published')) return result.Published === true;
    return event.eventStatus === PUBLISHED || event.eventStatus === String(PUBLISHED);
  }
  function setStatus(event, status) {
    event.eventStatus = status;
    if (event.EventResults && typeof event.EventResults === 'object') delete event.EventResults.Published;
  }
  return { READY, PUBLISHED, isPublished, setStatus };
});