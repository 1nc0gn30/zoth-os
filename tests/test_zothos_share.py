"""Unit tests for public/zothos_share.js (?desk= deep-link helpers).

The module is pure (no DOM), so it loads under plain node:cjs require.
"""
import subprocess
import json
import os
import pytest

SHARE_JS = os.path.join(os.path.dirname(__file__), "..", "public", "zothos_share.js")

HARNESS = """
const S = require(%s);
const cases = [
  ['?desk=1', {desk:1}], ['?desk=4', {desk:4}], ['?desk=8', {desk:8}],
  ['?desk=0', null], ['?desk=9', null], ['?desk=abc', null],
  ['?desk=', null], ['', null], ['?foo=1', null],
  ['?desk=3&other=x', {desk:3}], ['?desk=2.5', null], ['?desk=-1', null]
];
const parse = cases.map(([q, want]) => ({q, got: S.parseDeskView(q), want}));
const build = [1,5,8].map(d => ({d, q: S.buildDeskQuery(d)}));
const buildInvalid = [0,9,99,-1].map(d => ({d, q: S.buildDeskQuery(d)}));
console.log(JSON.stringify({parse, build, buildInvalid, desks: S.DESKS}));
""" % json.dumps(SHARE_JS)


def run_harness():
    r = subprocess.run(["node", "-e", HARNESS], capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def test_parse_valid_desks():
    out = run_harness()
    for row in out["parse"]:
        assert row["got"] == row["want"], row


def test_build_query_roundtrip():
    out = run_harness()
    for row in out["build"]:
        assert row["q"] == "?desk=%d" % row["d"], row
        assert S_parse(row["q"]) == {"desk": row["d"]}


def test_build_rejects_out_of_range():
    out = run_harness()
    for row in out["buildInvalid"]:
        assert row["q"] == "", row


def test_desk_allowlist_is_1_through_8():
    out = run_harness()
    assert out["desks"] == [1, 2, 3, 4, 5, 6, 7, 8]


def S_parse(q):
    r = subprocess.run(
        ["node", "-e", "const S=require(%s);console.log(JSON.stringify(S.parseDeskView(%s)))" % (json.dumps(SHARE_JS), json.dumps(q))],
        capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)
