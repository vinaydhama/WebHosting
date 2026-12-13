(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EejoRelayHeatTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function parseEventId(value) {
    const original = String(value ?? '').trim();
    const parts = original.split('_');
    if (parts.length < 4) return { original, distance: parts[0] || '', stroke: parts[1] || '', group: parts[2] || '', gender: parts[3] || '', heat: '' };
    const last = parts[parts.length - 1];
    const hasHeat = /^\d+$/.test(last) && parts.length > 4 && /^(?:B|G|M|F|X)$/i.test(parts[parts.length - 2]);
    const heat = hasHeat ? parts.pop() : '';
    const gender = parts.pop() || '';
    const distance = parts.shift() || '';
    const stroke = parts.shift() || '';
    return { original, distance, stroke, group: parts.join('_'), gender, heat };
  }
  function displayGroup(value) {
    const groups = String(value ?? '').split('_');
    if (groups.length < 2 || !groups.every(group => /^G\d+$/i.test(group))) return String(value ?? '');
    return groups[0].toUpperCase() + groups.slice(1).map(group => String(Number(group.slice(1)))).join('');
  }
  function isDummyRelayBoard(board) {
    return !!board && (board.DummyRelayPlaceholder === true || /^Dummy Relay H\d+ L\d+$/i.test(String(board.SwimerName || board.SwimerID || '').trim()));
  }
  function planRelayHeats(eventIds, existingHeatIds, boardCount, boardStart = 0, reservedHeatKeys = []) {
    if (!Number.isInteger(boardCount) || boardCount < 1 || boardCount > 100) throw new Error('Enter a board count between 1 and 100.');
    if (!Number.isInteger(boardStart) || boardStart < 0 || boardStart > 1000) throw new Error('Enter a valid non-negative starting board number.');
    const existing = new Set(Array.from(existingHeatIds || [], id => String(id)));
    const reserved = new Set(Array.from(reservedHeatKeys || [], id => String(id)));
    const result = [];
    [...new Set(eventIds || [])].forEach(eventId => {
      if (!/relay/i.test(parseEventId(eventId).stroke)) return;
      const matching = [...existing].filter(id => id.startsWith(eventId + '_') && /^\d+$/.test(id.slice(eventId.length + 1)));
      let suffix = matching.reduce((max, id) => Math.max(max, Number(id.slice(eventId.length + 1))), 0);
      for (let count = matching.length; count < 3; count++) {
        let id;
        do { id = `${eventId}_${++suffix}`; } while (existing.has(id) || reserved.has(id));
        existing.add(id);
        result.push({
          eventId, ID: id, HeatStatus: 0, HeatStartTime: '', HeatEndTime: '', HeatNotes: 'Dummy relay heat - replace placeholder teams before use',
          Boardinfo: Array.from({ length: boardCount }, (_, index) => {
            const lane = boardStart + index;
            const name = `Dummy Relay H${suffix} L${lane}`;
            return { BoardID: lane, BoardStatus: 0, SwimStatus: 0, SwimTimings: '00:00.000000', SwimerID: name, SwimerName: name, ClubName: '', DummyRelayPlaceholder: true };
          })
        });
      }
    });
    return result;
  }
  return { parseEventId, displayGroup, isDummyRelayBoard, planRelayHeats };
});
