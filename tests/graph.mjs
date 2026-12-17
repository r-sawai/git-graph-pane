// Run with Node 22.18 or newer: node --test tests/graph.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { layout, graphWidth, rowSvg } from '../hooks/graph.ts'

const commit = (hash, parents, name, kind = 'local') =>
  ({ hash, parents, refs: name ? [{ name, kind }] : [] })

test('a side branch can reach an ancestor before the main and dev tips appear', () => {
  const { rows } = layout([
    commit('f', ['base'], 'feature', 'head'),
    commit('d', ['base'], 'develop'),
    commit('m', ['base'], 'master'),
    commit('base', []),
  ])
  assert.deepEqual(rows.map(r => r.lane), [2, 1, 0, 0])
  assert.deepEqual(rows[3].top.map(e => [e.from, e.to]), [[0, 0], [1, 0], [2, 0]])
})

test('remote main is preferred, tags do not reserve lanes, shared tips use one lane', () => {
  const tip = commit('m', [], 'origin/main', 'remote')
  tip.refs.push({ name: 'dev', kind: 'local' })
  const { rows, width } = layout([commit('a', ['m'], 'master', 'tag'), tip])
  assert.deepEqual(rows.map(r => r.lane), [1, 0])
  assert.equal(width, 2)
})

test('local main wins over a diverged remote and follows the first parent', () => {
  const { rows } = layout([
    commit('r', ['b'], 'origin/main', 'remote'),
    commit('m', ['a', 'd'], 'main'),
    commit('d', ['b'], 'dev'),
    commit('a', ['b']),
    commit('b', []),
  ])
  assert.deepEqual(rows.map(r => r.lane), [2, 0, 1, 0, 0])
  for (let i = 1; i < rows.length; i++) {
    assert.deepEqual(new Set(rows[i - 1].bottom.map(e => e.to)), new Set(rows[i].top.map(e => e.from)))
  }
})

test('no reserved columns when priority branches are missing', () => {
  assert.equal(layout([commit('x', ['y'], 'feature/main'), commit('y', [])]).width, 1)
})

test('spacing changes at the density thresholds and keeps HEAD clear of adjacent lines', () => {
  for (const [lanes, step] of [[6, 14], [7, 10], [12, 10], [13, 8], [20, 8], [21, 6], [41, 6]]) {
    const lane = lanes - 1
    const edge = { from: lane, to: lane, lane }
    const row = { lane, top: [edge], bottom: [edge] }
    const svg = rowSvg(row, lanes, ['#fff'], true)
    const cx = 7 + step * lane
    assert.equal(graphWidth(lanes), cx + 7)
    assert.ok(svg.includes(`cx="${cx}"`))
    assert.ok(svg.includes(`M${cx} 0V13`))
    assert.ok(svg.includes(`M${cx} 13V26`))
    const [, radius, stroke] = svg.match(/<circle .*? r="([\d.]+)".*?stroke-width="([\d.]+)"/)
    assert.ok(Number(radius) + Number(stroke) / 2 + 1 < step)
  }
})

test('dev/* lanes follow trunk branches in name order, including remote and nested names', () => {
  const { rows } = layout([
    commit('f', ['root'], 'feature/search'),
    commit('z', ['root'], 'dev/z', 'head'),
    commit('a', ['root'], 'upstream/dev/a/ui', 'remote'),
    commit('d', ['root'], 'develop'),
    commit('m', ['root'], 'main'),
    commit('root', []),
  ])
  assert.deepEqual(rows.map(r => r.lane), [4, 3, 2, 1, 0, 0])
})

test('local dev/* wins over its remote copy, ignoring tags and similar prefixes', () => {
  const { rows } = layout([
    commit('r', ['root'], 'origin/dev/ui', 'remote'),
    commit('t', ['root'], 'dev/tag', 'tag'),
    commit('x', ['root'], 'devops/ui'),
    commit('y', ['root'], 'feature/dev/ui'),
    commit('d', ['root'], 'dev/ui'),
    commit('root', []),
  ])
  assert.deepEqual(rows.map(r => r.lane), [1, 2, 2, 2, 0, 0])
})

import { shortAge, sinceFetch } from '../hooks/age.ts'

test('ages are short and Japanese, whatever the git locale', () => {
  const min = 60_000, hour = 60 * min, day = 24 * hour
  assert.equal(shortAge(30_000), '今')
  assert.equal(shortAge(5 * min), '5分')
  assert.equal(shortAge(3 * hour), '3時間')
  assert.equal(shortAge(13 * day), '13日')
  assert.equal(shortAge(21 * day), '3週')
  assert.equal(shortAge(90 * day), '3か月')
  assert.equal(shortAge(800 * day), '2年')
  assert.equal(sinceFetch(10_000), 'たった今')
  assert.equal(sinceFetch(3 * min), '3分前')
  assert.equal(sinceFetch(2 * hour), '2時間前')
})
