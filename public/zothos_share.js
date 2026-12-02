/**
 * ZothOS shareable desktop links (pure, no DOM).
 *
 * Encodes the KWin desktop selection into a shareable query string
 * (?desk=1..8) and parses it back with a strict allowlist. Prefill only —
 * pure client-side view state, never touches daemons.
 *
 * UMD: works as window.ZothOSShare in the browser and as a CommonJS module
 * under node for unit tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ZothOSShare = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DESKS = [1, 2, 3, 4, 5, 6, 7, 8];

  function parseDeskView(search) {
    var p;
    try {
      p = new URLSearchParams(search || '');
    } catch (e) {
      return null;
    }
    if (!p.has('desk')) return null;
    var raw = p.get('desk');
    if (!/^[1-9]\d*$/.test(raw)) return null;
    var d = parseInt(raw, 10);
    return DESKS.indexOf(d) >= 0 ? { desk: d } : null;
  }

  function buildDeskQuery(desk) {
    if (DESKS.indexOf(desk) < 0) return '';
    return '?desk=' + desk;
  }

  return {
    DESKS: DESKS,
    parseDeskView: parseDeskView,
    buildDeskQuery: buildDeskQuery
  };
}));
