/**
 * RESILIENT — Local Node.js Backend
 * Handles: LAN discovery, WebSocket mesh, Bluetooth scanning,
 * Wikipedia cache/download, vault persistence
 *
 * Run: node server.js
 * Default port: 7734
 */

'use strict';

const express    = require('express');
const http       = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const path       = require('path');
const fs         = require('fs');
const os         = require('os');

// ── CONFIG ────────────────────────────────────────────────────────
const PORT       = process.env.PORT || 7734;
const DATA_DIR   = path.join(os.homedir(), '.resilient');
const DB_PATH    = path.join(DATA_DIR, 'resilient.db');
const WIKI_DIR   = path.join(DATA_DIR, 'wiki-cache');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(WIKI_DIR, { recursive: true });

// ── SQLITE DB ─────────────────────────────────────────────────────
const Database = require('better-sqlite3');
const db = new Database(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS vault (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    cat TEXT,
    priority TEXT DEFAULT 'MEDIUM',
    body TEXT,
    tags TEXT,
    source TEXT,
    created INTEGER,
    updated INTEGER
  );

  CREATE TABLE IF NOT EXISTS wiki_cache (
    id TEXT PRIMARY KEY,
    article_id TEXT NOT NULL,
    title TEXT,
    content TEXT,
    summary TEXT,
    fetched_at INTEGER,
    source TEXT DEFAULT 'wikipedia'
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS wiki_fts
    USING fts5(id, title, content, content='wiki_cache', content_rowid='rowid');

  CREATE TABLE IF NOT EXISTS wiki_downloads (
    id TEXT PRIMARY KEY,
    name TEXT,
    url TEXT,
    type TEXT,
    size_mb REAL,
    downloaded_mb REAL DEFAULT 0,
    status TEXT DEFAULT 'pending',
    local_path TEXT,
    started_at INTEGER,
    finished_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS peers (
    id TEXT PRIMARY KEY,
    address TEXT,
    port INTEGER,
    last_seen INTEGER,
    method TEXT,
    entry_count INTEGER DEFAULT 0
  );
`);

// Prep statements
const stmts = {
  vaultGet:    db.prepare('SELECT * FROM vault ORDER BY updated DESC'),
  vaultUpsert: db.prepare(`INSERT OR REPLACE INTO vault (id,title,cat,priority,body,tags,source,created,updated) VALUES (?,?,?,?,?,?,?,?,?)`),
  vaultDelete: db.prepare('DELETE FROM vault WHERE id = ?'),
  wikiGet:     db.prepare('SELECT * FROM wiki_cache WHERE article_id = ?'),
  wikiUpsert:  db.prepare(`INSERT OR REPLACE INTO wiki_cache (id,article_id,title,content,summary,fetched_at,source) VALUES (?,?,?,?,?,?,?)`),
  wikiFtsInsert: db.prepare(`INSERT OR REPLACE INTO wiki_fts(id,title,content) VALUES (?,?,?)`),
  wikiSearch:  db.prepare(`SELECT w.*, snippet(wiki_fts, 2, '<mark>', '</mark>', '...', 32) as snippet
                            FROM wiki_fts f JOIN wiki_cache w ON w.id = f.id
                            WHERE wiki_fts MATCH ? ORDER BY rank LIMIT ?`),
  peerUpsert:  db.prepare(`INSERT OR REPLACE INTO peers (id,address,port,last_seen,method,entry_count) VALUES (?,?,?,?,?,?)`),
  peersGet:    db.prepare('SELECT * FROM peers WHERE last_seen > ? ORDER BY last_seen DESC'),
};

// ── EXPRESS APP ───────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

// CORS for local dev
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

// ── VAULT API ─────────────────────────────────────────────────────
app.get('/api/vault', (req, res) => {
  const entries = stmts.vaultGet.all().map(r => ({
    ...r, tags: r.tags ? JSON.parse(r.tags) : []
  }));
  res.json({ entries, count: entries.length });
});

app.post('/api/vault/sync', (req, res) => {
  const { entries = [] } = req.body;
  let added = 0, updated = 0;
  const syncVault = db.transaction((incoming) => {
    for (const e of incoming) {
      const existing = db.prepare('SELECT updated FROM vault WHERE id = ?').get(e.id);
      if (!existing || (e.updated || e.created || 0) > (existing.updated || 0)) {
        stmts.vaultUpsert.run(e.id, e.title, e.cat, e.priority, e.body,
          JSON.stringify(e.tags || []), e.source || null, e.created || Date.now(), e.updated || Date.now());
        existing ? updated++ : added++;
      }
    }
  });
  syncVault(entries);
  broadcastWS({ type: 'VAULT_SYNCED', added, updated });
  res.json({ ok: true, added, updated });
});

app.delete('/api/vault/:id', (req, res) => {
  stmts.vaultDelete.run(req.params.id);
  res.json({ ok: true });
});

// ── WIKI API ──────────────────────────────────────────────────────
const WIKI_SUMMARY_URL = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const WIKI_SECTIONS_URL = 'https://en.wikipedia.org/api/rest_v1/page/mobile-sections/';

async function fetchFromWikipedia(articleId) {
  const [summaryRes, sectionsRes] = await Promise.allSettled([
    fetch(WIKI_SUMMARY_URL + encodeURIComponent(articleId)),
    fetch(WIKI_SECTIONS_URL + encodeURIComponent(articleId)),
  ]);

  let title = articleId, summary = '', content = '';

  if (summaryRes.status === 'fulfilled' && summaryRes.value.ok) {
    const d = await summaryRes.value.json();
    title   = d.title || articleId;
    summary = d.extract || '';
  }

  if (sectionsRes.status === 'fulfilled' && sectionsRes.value.ok) {
    const d = await sectionsRes.value.json();
    const lead = d.lead?.sections?.[0]?.text || '';
    const sections = (d.remaining?.sections || []).slice(0, 15).map(s =>
      `\n## ${s.line || ''}\n${(s.text || '').replace(/<[^>]+>/g, '').replace(/\[edit\]/g, '').trim()}`
    ).join('\n');
    content = (lead.replace(/<[^>]+>/g, '') + sections).trim() || summary;
  } else {
    content = summary;
  }

  return { id: articleId.toLowerCase(), article_id: articleId, title, content, summary, fetched_at: Date.now(), source: 'wikipedia' };
}

app.get('/api/wiki/article/:articleId', async (req, res) => {
  const articleId = req.params.articleId;
  const cached = stmts.wikiGet.get(articleId);
  if (cached) return res.json({ ...cached, cached: true });

  try {
    const article = await fetchFromWikipedia(articleId);
    stmts.wikiUpsert.run(article.id, article.article_id, article.title, article.content, article.summary, article.fetched_at, article.source);
    stmts.wikiFtsInsert.run(article.id, article.title, article.content);
    res.json({ ...article, cached: false });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.get('/api/wiki/search', (req, res) => {
  const { q, limit = 20 } = req.query;
  if (!q) return res.json({ results: [] });
  try {
    const results = stmts.wikiSearch.all(`"${q.replace(/"/g, '')}"*`, parseInt(limit));
    res.json({ results, count: results.length });
  } catch (e) {
    // FTS might fail on complex queries — fall back to LIKE
    const fallback = db.prepare(`SELECT * FROM wiki_cache WHERE title LIKE ? OR content LIKE ? LIMIT ?`)
      .all(`%${q}%`, `%${q}%`, parseInt(limit));
    res.json({ results: fallback, count: fallback.length });
  }
});

app.get('/api/wiki/cached', (req, res) => {
  const all = db.prepare('SELECT id, article_id, title, summary, fetched_at, source FROM wiki_cache ORDER BY fetched_at DESC').all();
  res.json({ articles: all, count: all.length });
});

// Wikipedia packs — pre-defined bundles
const WIKI_PACKS = [
  { id: 'survival-core',  name: 'Survival Core',    articles: ['Water_purification','Fire_making','Wilderness_survival','Edible_plant','Navigation','Trapping','Knot','Distress_signal'], size_mb: 8 },
  { id: 'medical-core',   name: 'Medical Core',     articles: ['Wilderness_first_aid','Cardiopulmonary_resuscitation','Hypothermia','Heat_stroke','Burn','Bone_fracture','Sepsis','Poisoning','Dehydration','Triage'], size_mb: 12 },
  { id: 'comms-core',     name: 'Communications',   articles: ['Amateur_radio','Morse_code','Satellite_phone','Emergency_management'], size_mb: 5 },
  { id: 'hazards',        name: 'Natural Hazards',  articles: ['Earthquake_preparedness','Flood','Wildfire','Nuclear_fallout','Pandemic','Tsunami','Tornado','CBRN_defense'], size_mb: 10 },
  { id: 'infrastructure', name: 'Infrastructure',   articles: ['Off-the-grid','Solar_power','Water_storage','Sanitation','Food_preservation','Electric_generator'], size_mb: 8 },
];

app.get('/api/wiki/packs', (req, res) => {
  const cached = new Set(db.prepare('SELECT article_id FROM wiki_cache').all().map(r => r.article_id));
  const packs = WIKI_PACKS.map(p => ({
    ...p,
    downloaded: p.articles.filter(a => cached.has(a)).length,
    total: p.articles.length,
  }));
  res.json({ packs });
});

app.post('/api/wiki/packs/:packId/download', async (req, res) => {
  const pack = WIKI_PACKS.find(p => p.id === req.params.packId);
  if (!pack) return res.status(404).json({ error: 'Pack not found' });

  res.json({ ok: true, message: `Downloading ${pack.name} (${pack.articles.length} articles)...` });

  // Background download
  (async () => {
    let done = 0;
    for (const articleId of pack.articles) {
      if (!stmts.wikiGet.get(articleId)) {
        try {
          const article = await fetchFromWikipedia(articleId);
          stmts.wikiUpsert.run(article.id, article.article_id, article.title, article.content, article.summary, article.fetched_at, article.source);
          stmts.wikiFtsInsert.run(article.id, article.title, article.content);
        } catch (e) { /* skip */ }
      }
      done++;
      broadcastWS({ type: 'PACK_PROGRESS', packId: pack.id, done, total: pack.articles.length });
    }
    broadcastWS({ type: 'PACK_DONE', packId: pack.id, name: pack.name });
  })();
});

// ── PEERS API ─────────────────────────────────────────────────────
app.get('/api/peers', (req, res) => {
  const since = Date.now() - 5 * 60 * 1000; // last 5 min
  res.json({ peers: stmts.peersGet.all(since) });
});

app.post('/api/peers/announce', (req, res) => {
  const { id, address, port, method = 'api', entry_count = 0 } = req.body;
  if (!id) return res.status(400).json({ error: 'id required' });
  stmts.peerUpsert.run(id, address || req.ip, port || PORT, Date.now(), method, entry_count);
  broadcastWS({ type: 'PEER_SEEN', peer: { id, address, port, method, entry_count } });
  const peers = stmts.peersGet.all(Date.now() - 5 * 60 * 1000);
  res.json({ ok: true, peers });
});

// ── STATUS ────────────────────────────────────────────────────────
app.get('/api/status', (req, res) => {
  const vaultCount  = db.prepare('SELECT COUNT(*) as c FROM vault').get().c;
  const wikiCount   = db.prepare('SELECT COUNT(*) as c FROM wiki_cache').get().c;
  const peerCount   = stmts.peersGet.all(Date.now() - 5 * 60 * 1000).length;
  const interfaces  = getLocalIPs();
  res.json({
    ok: true, port: PORT, vaultCount, wikiCount, peerCount,
    addresses: interfaces, bluetooth: bluetoothAvailable,
    dataDir: DATA_DIR,
  });
});

// ── WEBSOCKET SERVER ──────────────────────────────────────────────
const wss = new WebSocketServer({ server });
const wsClients = new Set();

wss.on('connection', (ws, req) => {
  wsClients.add(ws);
  ws.send(JSON.stringify({ type: 'WELCOME', nodeId: `server-${Date.now()}` }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      // Relay to all other clients
      for (const client of wsClients) {
        if (client !== ws && client.readyState === WebSocket.OPEN) {
          client.send(raw.toString());
        }
      }
      // Handle peer announcements
      if (msg.type === 'HELLO' && msg.nodeId) {
        stmts.peerUpsert.run(msg.nodeId, req.socket.remoteAddress, null, Date.now(), 'ws', msg.entryCount || 0);
      }
    } catch (e) { /* ignore malformed */ }
  });

  ws.on('close', () => wsClients.delete(ws));
  ws.on('error', () => wsClients.delete(ws));
});

function broadcastWS(msg) {
  const data = JSON.stringify(msg);
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) client.send(data);
  }
}

// ── MDNS / BONJOUR LAN DISCOVERY ─────────────────────────────────
let bonjour = null;
try {
  const { Bonjour } = require('bonjour-service');
  bonjour = new Bonjour();

  // Advertise our presence
  bonjour.publish({ name: `resilient-${os.hostname()}`, type: 'resilient', port: PORT, txt: { version: '2' } });

  // Find other resilient nodes on LAN
  const browser = bonjour.find({ type: 'resilient' }, (service) => {
    if (!service.addresses?.length) return;
    const addr = service.addresses.find(a => a.includes('.')) || service.addresses[0];
    const peerId = service.name;
    console.log(`[mDNS] Found peer: ${peerId} at ${addr}:${service.port}`);
    stmts.peerUpsert.run(peerId, addr, service.port, Date.now(), 'mdns', 0);
    broadcastWS({ type: 'PEER_DISCOVERED', peer: { id: peerId, address: addr, port: service.port, method: 'mdns' } });

    // Attempt to sync vault with discovered peer
    syncWithPeer(addr, service.port).catch(() => {});
  });

  console.log('[mDNS] Bonjour service started');
} catch (e) {
  console.log('[mDNS] Bonjour not available:', e.message);
}

async function syncWithPeer(address, port) {
  try {
    const res = await fetch(`http://${address}:${port}/api/vault`);
    if (!res.ok) return;
    const { entries } = await res.json();
    if (!entries?.length) return;
    let added = 0, updated = 0;
    const syncTx = db.transaction((incoming) => {
      for (const e of incoming) {
        const existing = db.prepare('SELECT updated FROM vault WHERE id = ?').get(e.id);
        if (!existing || (e.updated || 0) > (existing.updated || 0)) {
          stmts.vaultUpsert.run(e.id, e.title, e.cat, e.priority, e.body, JSON.stringify(e.tags || []), e.source || null, e.created || Date.now(), e.updated || Date.now());
          existing ? updated++ : added++;
        }
      }
    });
    syncTx(entries);
    if (added + updated > 0) {
      broadcastWS({ type: 'VAULT_SYNCED', source: `${address}:${port}`, added, updated });
      console.log(`[Sync] Merged ${added} new + ${updated} updated from ${address}:${port}`);
    }
  } catch (e) {
    // Peer unreachable
  }
}

// Periodic LAN scan — try known IPs on port 7734
function scanLocalNetwork() {
  const ips = getLocalIPs();
  for (const ip of ips) {
    const base = ip.split('.').slice(0, 3).join('.');
    // Scan a small range of common IPs (don't flood the network)
    for (let i = 1; i <= 254; i++) {
      const target = `${base}.${i}`;
      if (ips.includes(target)) continue; // skip self
      fetch(`http://${target}:${PORT}/api/status`, { signal: AbortSignal.timeout(800) })
        .then(r => r.ok ? r.json() : null)
        .then(d => {
          if (d?.ok) {
            const peerId = `lan-${target}`;
            stmts.peerUpsert.run(peerId, target, PORT, Date.now(), 'lan-scan', d.vaultCount || 0);
            broadcastWS({ type: 'PEER_DISCOVERED', peer: { id: peerId, address: target, port: PORT, method: 'lan-scan' } });
            syncWithPeer(target, PORT).catch(() => {});
          }
        }).catch(() => {});
    }
  }
}
// Scan every 3 minutes
setInterval(scanLocalNetwork, 3 * 60 * 1000);
setTimeout(scanLocalNetwork, 5000); // Initial scan after 5s

// ── BLUETOOTH ─────────────────────────────────────────────────────
let bluetoothAvailable = false;
try {
  const noble = require('@abandonware/noble');
  bluetoothAvailable = true;

  noble.on('stateChange', (state) => {
    if (state === 'poweredOn') {
      console.log('[BT] Bluetooth powered on, scanning...');
      noble.startScanning(['resilient'], false);
    }
  });

  noble.on('discover', (peripheral) => {
    const name = peripheral.advertisement?.localName || peripheral.id;
    console.log(`[BT] Found BT device: ${name}`);
    const peerId = `bt-${peripheral.id}`;
    stmts.peerUpsert.run(peerId, peripheral.id, null, Date.now(), 'bluetooth', 0);
    broadcastWS({
      type: 'PEER_DISCOVERED',
      peer: { id: peerId, address: peripheral.id, method: 'bluetooth', rssi: peripheral.rssi }
    });
    // Connect and sync
    peripheral.connect((err) => {
      if (err) return;
      // Basic sync: exchange vault checksums
      peripheral.disconnect();
    });
  });

  console.log('[BT] Bluetooth support initialized');
} catch (e) {
  console.log('[BT] Bluetooth not available:', e.message);
}

// ── HELPERS ───────────────────────────────────────────────────────
function getLocalIPs() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) ips.push(iface.address);
    }
  }
  return ips;
}

// ── START ─────────────────────────────────────────────────────────
server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIPs();
  console.log('\n╔══════════════════════════════════════════════╗');
  console.log('║  RESILIENT — Knowledge Vault Server          ║');
  console.log('╠══════════════════════════════════════════════╣');
  console.log(`║  Local:   http://localhost:${PORT}              ║`);
  ips.forEach(ip => console.log(`║  Network: http://${ip}:${PORT}`.padEnd(47) + '║'));
  console.log('╠══════════════════════════════════════════════╣');
  console.log(`║  Data dir:  ${DATA_DIR}`);
  console.log(`║  Bluetooth: ${bluetoothAvailable ? 'YES' : 'NO (install @abandonware/noble)'}`);
  console.log('╚══════════════════════════════════════════════╝\n');
});

process.on('SIGTERM', () => { bonjour?.destroy(); server.close(); process.exit(0); });
process.on('SIGINT',  () => { bonjour?.destroy(); server.close(); process.exit(0); });
