(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EejoHeatReportOrder = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function orderedHeats(heats, meet) {
    const list = meet?.EventList;
    const positions = new Map();
    if (list && typeof list === 'object') Object.entries(list).forEach(([key, value], index) => {
      const id = typeof value === 'string' ? value : value && typeof value === 'object'
        ? (value.eventID ?? value.EventID ?? value.ID ?? value.id ?? key)
        : !Array.isArray(list) && !/^\d+$/.test(key) ? key : '';
      const name = String(id ?? '').trim();
      if (name && !positions.has(name)) positions.set(name, index);
    });
    const groups = new Map();
    const records = Object.values(heats || {}).filter(Boolean).map((heat, index) => {
      const id = String(heat.ID ?? '').trim();
      const match = /_(\d+)$/.exec(id);
      const sourceKey = heat.SourceEventKey == null ? '' : String(heat.SourceEventKey);
      const source = meet?.EventDetails?.[sourceKey];
      const eventId = String(source?.eventID ?? source?.EventID ?? (match ? id.slice(0, -match[0].length) : sourceKey || id)).trim();
      const position = positions.get(eventId) ?? positions.get(sourceKey) ?? Infinity;
      const group = sourceKey || eventId;
      if (!groups.has(group)) groups.set(group, groups.size);
      return { heat, index, eventId, sourceKey, position, group:groups.get(group), heatNumber:match ? Number(match[1]) : Infinity };
    });
    records.sort((a, b) => a.position - b.position || a.group - b.group || a.heatNumber - b.heatNumber || a.index - b.index);
    return records;
  }
  return { orderedHeats };
});
