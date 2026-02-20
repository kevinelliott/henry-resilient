# RESILIENT — Offline Knowledge Vault

Offline-first survival knowledge vault with mesh networking, Wikipedia integration, and multi-transport peer sync.

## Quick Start (Web Only)
Visit https://henry-resilient.vercel.app — works standalone with BroadcastChannel sync.

## Full Local Backend (Recommended)

Unlocks: LAN auto-discovery, Bluetooth, Wikipedia pack downloads, full-text search, persistent vault.

```bash
# Install
npm install

# Run
node server.js

# Open
open http://localhost:7734
```

The backend will:
- Advertise itself on your LAN via mDNS (Bonjour) — other resilient nodes auto-discover
- Scan your local network for other resilient instances every 3 minutes
- Auto-sync vaults with discovered peers
- Cache Wikipedia articles locally in SQLite with full-text search
- Enable Bluetooth scanning if `@abandonware/noble` is installed

## Bluetooth Support (Optional)

```bash
# Linux
sudo apt-get install libbluetooth-dev
npm install @abandonware/noble

# macOS
npm install @abandonware/noble
# (may need: sudo npm install --unsafe-perm @abandonware/noble)
```

## Wikipedia Packs

In the WIKI tab, when connected to local backend:
- **Survival Core** — water, fire, shelter, navigation, foraging
- **Medical Core** — first aid, CPR, trauma, hypothermia, burns
- **Communications** — ham radio, morse code, emergency management
- **Natural Hazards** — earthquake, flood, wildfire, nuclear, pandemic
- **Infrastructure** — off-grid power, solar, water storage, food preservation

Each pack downloads Wikipedia summaries and stores them in SQLite for offline full-text search.

## Data Storage

All data stored in `~/.resilient/`:
- `resilient.db` — SQLite database (vault + wiki cache)
- `wiki-cache/` — downloaded article files

## Sync Methods (all automatic)

| Method | Range | Requires |
|--------|-------|---------|
| BroadcastChannel | Same browser/device | Nothing |
| WebSocket (backend) | Same network | `node server.js` |
| mDNS/Bonjour | LAN | `node server.js` |
| LAN Scan | LAN | `node server.js` |
| Bluetooth | ~10m | `@abandonware/noble` |
