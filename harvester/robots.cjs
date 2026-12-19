// T17 Image Harvester — robots.txt (RFC 9309) parser and matcher.
'use strict';

const AGENT_TOKEN = 't17imageharvester';

function parseRobots(text) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (const raw of String(text || '').split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(), val = line.slice(i + 1).trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [], delay: null }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' || key === 'disallow') { if (key === 'disallow' && !val) continue; cur.rules.push({ allow: key === 'allow', path: val }); }
    else if (key === 'crawl-delay') { const d = parseFloat(val); if (d >= 0) cur.delay = d; }
  }
  return groups;
}

function selectGroup(groups, agent) {
  agent = (agent || AGENT_TOKEN).toLowerCase();
  const own = groups.filter(g => g.agents.some(a => a !== '*' && agent.includes(a)));
  const pick = own.length ? own : groups.filter(g => g.agents.includes('*'));
  return { rules: pick.flatMap(g => g.rules), delay: pick.reduce((d, g) => g.delay != null ? Math.max(d || 0, g.delay) : d, null) };
}

function patternToRegex(p) {
  const anchored = p.endsWith('$');
  const body = (anchored ? p.slice(0, -1) : p).split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + body + (anchored ? '$' : ''));
}

function normPath(s) {
  // compare in percent-encoded form, as RFC 9309 asks
  try { return encodeURI(decodeURI(s)); } catch (e) { return s; }
}

/** Build a matcher: allowed(pathWithQuery) -> boolean; delay seconds or null. */
function compileRobots(text, agent) {
  const g = selectGroup(parseRobots(text), agent);
  const rules = g.rules.map(r => ({ allow: r.allow, len: r.path.length, re: patternToRegex(normPath(r.path)) }));
  return {
    delay: g.delay,
    allowed(path) {
      if (!rules.length) return true;
      const p = normPath(path || '/');
      if (p === '/robots.txt') return true;
      let best = null;
      for (const r of rules) if (r.re.test(p) && (!best || r.len > best.len || (r.len === best.len && r.allow))) best = r;
      return !best || best.allow;
    }
  };
}

const ALLOW_ALL = { delay: null, allowed: () => true };
const DENY_ALL = { delay: null, allowed: () => false, unreachable: true };

module.exports = { parseRobots, compileRobots, ALLOW_ALL, DENY_ALL, AGENT_TOKEN };
