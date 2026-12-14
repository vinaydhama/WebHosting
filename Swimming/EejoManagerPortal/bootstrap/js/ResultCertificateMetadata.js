(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EejoResultCertificateMetadata = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function text(value) { return value == null ? '' : String(value).trim(); }
  function keyPart(value) {
    return text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  function encodeResultKey(value) {
    const bytes = new TextEncoder().encode(text(value));
    let binary = '';
    bytes.forEach(byte => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function decodeResultKey(value) {
    const encoded = text(value);
    if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error('Invalid encoded result key.');
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (encodeResultKey(decoded) !== encoded) throw new Error('Non-canonical encoded result key.');
    return decoded;
  }
  function findSwimmer(meet, name) {
    const roster = meet?.SwimmerDetails || {};
    const target = text(name).toLocaleLowerCase();
    const exact = roster[name];
    if (exact) return exact;
    const found = Object.entries(roster).find(([key, swimmer]) =>
      text(key).toLocaleLowerCase() === target || text(swimmer?.Name).toLocaleLowerCase() === target);
    return found?.[1] || {};
  }
  function findGroup(meet, groupId) {
    const groups = meet?.GroupDetails || {};
    if (Array.isArray(groups)) return groups.find(group =>
      text(group?.GroupName || group?.GroupID || group?.Name).toLocaleLowerCase() === text(groupId).toLocaleLowerCase()) || {};
    const direct = groups[groupId];
    if (direct) return direct;
    return Object.entries(groups).find(([key, group]) =>
      text(key).toLocaleLowerCase() === text(groupId).toLocaleLowerCase() ||
      text(group?.GroupName || group?.GroupID || group?.Name).toLocaleLowerCase() === text(groupId).toLocaleLowerCase())?.[1] || {};
  }
  function groupYear(group) {
    const explicit = group?.Year ?? group?.GroupYear ?? group?.YearName;
    if (explicit != null && text(explicit)) return text(explicit);
    const from = text(group?.FromDate).match(/\b(\d{4})\b/)?.[1];
    const to = text(group?.ToDate).match(/\b(\d{4})\b/)?.[1];
    if (from && to) return from === to ? from : `${from}-${to}`;
    return from || to || '';
  }
  function certificateTemplatePath(meet, event, group) {
    const value = event?.CertificateTemplatePath ?? event?.certificateTemplatePath ?? event?.CertificateTemplate ?? event?.certificateTemplate ?? event?.Certificate?.TemplatePath ?? event?.Certificate?.Template ??
      group?.CertificateTemplatePath ?? group?.certificateTemplatePath ?? group?.CertificateTemplate ?? group?.certificateTemplate ?? group?.Certificate?.TemplatePath ?? group?.Certificate?.Template ??
      meet?.CertificateTemplatePath ?? meet?.certificateTemplatePath ?? meet?.CertificateTemplate ?? meet?.certificateTemplate ?? meet?.Certificate?.TemplatePath ?? meet?.Certificate?.Template;
    return typeof value === 'string' ? value.trim() : '';
  }

  function buildResultCertificateMetadata({ meet = {}, event = {}, result = {}, eventName = '', eventGender = '', rank = result.Rank } = {}) {
    const swimmerName = text(result.SwimmerName ?? result.SwName ?? result.Name);
    const swimmer = findSwimmer(meet, swimmerName);
    const groupId = text(swimmer.Group ?? result.Group);
    const group = findGroup(meet, groupId);
    const year = groupYear(group) || groupId;
    const gender = text(swimmer.Gender ?? result.Gender ?? eventGender);
    const fullEventName = text(eventName);
    const timing = text(result.SwimTimings ?? result.Timing);
    const numericRank = Number(rank);
    const podiumRank = !result.SwimStatus && Number.isInteger(numericRank) && numericRank >= 1 && numericRank <= 3 ? numericRank : null;
    const templatePath = certificateTemplatePath(meet, event, group);
    const components = [swimmerName, year, gender, fullEventName];
    if (podiumRank !== null) components.push(`Rank-${podiumRank}`);
    components.push(timing, templatePath || 'Template-Not-Set');

    return {
      GroupYear: year,
      Gender: gender,
      FullEventName: fullEventName,
      CertificateRank: podiumRank,
      CertificateTemplatePath: templatePath,
      ResultKey: components.map(keyPart).filter(Boolean).join('_') || 'Result'
    };
  }

  return { buildResultCertificateMetadata, certificateTemplatePath, decodeResultKey, encodeResultKey, groupYear, keyPart };
});
