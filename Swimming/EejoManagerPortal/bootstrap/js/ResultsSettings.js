(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EejoResultsSettings = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const defaults = () => ({ PointsScheme:[7, 5, 3, 0, 0, 0, 0, 0, 0, 0], PrecisionDigits:4 });
  function normalize(value) {
    if (!value || !Array.isArray(value.PointsScheme) || value.PointsScheme.length !== 10 ||
        value.PointsScheme.some(point => typeof point !== 'number' || !Number.isFinite(point) || point < 0) ||
        !Number.isInteger(value.PrecisionDigits) || value.PrecisionDigits < 0 || value.PrecisionDigits > 6) return null;
    return { PointsScheme:[...value.PointsScheme], PrecisionDigits:value.PrecisionDigits };
  }
  function same(a, b) { return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b)); }
  function resolve(meet) {
    const global = normalize(meet?.ResultsSettings);
    if (global) return { settings:global, needsReview:false, source:'meet' };
    if (meet?.ResultsSettings != null) return { settings:defaults(), needsReview:true, source:'invalid' };
    const legacy = Object.values(meet?.EventDetails || {}).map(event => event?.EventResults)
      .filter(result => result && (Object.prototype.hasOwnProperty.call(result, 'PointsScheme') || Object.prototype.hasOwnProperty.call(result, 'PrecisionDigits')));
    if (!legacy.length) return { settings:defaults(), needsReview:false, source:'default' };
    const first = normalize(legacy[0]);
    if (!first || legacy.some(item => !normalize(item) || !same(item, first))) return { settings:defaults(), needsReview:true, source:'mixed' };
    return { settings:first, needsReview:false, source:'legacy' };
  }
  function updateMeet(meet, settings, encode) {
    const current = normalize(settings);
    if (!current) throw new Error('Invalid result settings. Use ten non-negative points and precision from 0 to 6.');
    const existing = meet.ResultsSettings && typeof meet.ResultsSettings === 'object' ? meet.ResultsSettings : {};
    const versions = existing.Versions && typeof existing.Versions === 'object' && !Array.isArray(existing.Versions) ? { ...existing.Versions } : {};
    const store = value => {
      const valid = normalize(value);
      if (!valid) return '';
      const key = 's_' + encode(JSON.stringify(valid));
      if (Object.prototype.hasOwnProperty.call(versions, key) && !same(versions[key], valid)) throw new Error('Result settings history has an invalid version.');
      versions[key] = valid;
      return key;
    };
    // Preserve the settings referenced by already-staged results when changing the meet default.
    const previousKey = store(existing);
    for (const event of Object.values(meet.EventDetails || {})) {
      const result = event?.EventResults;
      if (!result || typeof result !== 'object') continue;
      const hasLegacy = Object.prototype.hasOwnProperty.call(result, 'PointsScheme') || Object.prototype.hasOwnProperty.call(result, 'PrecisionDigits');
      if (result.SettingsKey) {
        const referenced = versions[result.SettingsKey];
        if (hasLegacy && normalize(result) && normalize(referenced) && same(result, referenced)) {
          delete result.PointsScheme; delete result.PrecisionDigits;
        }
        continue;
      }
      const key = hasLegacy ? store(result) : previousKey;
      if (key) {
        result.SettingsKey = key;
        if (hasLegacy) { delete result.PointsScheme; delete result.PrecisionDigits; }
      }
    }
    const currentKey = store(current);
    meet.ResultsSettings = { ...existing, ...current, CurrentKey:currentKey, Versions:versions };
    return currentKey;
  }
  return { defaults, normalize, same, resolve, updateMeet };
});