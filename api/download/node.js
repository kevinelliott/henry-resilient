import archiver from 'archiver';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '../..');

export default function handler(req, res) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="resilient-node.zip"');

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.pipe(res);

  // Include only the essential files — no node_modules
  const indexPath = path.join(ROOT, 'index.html');
  const serverPath = path.join(ROOT, 'server.js');
  const pkgPath = path.join(ROOT, 'package.json');

  if (fs.existsSync(indexPath)) archive.file(indexPath, { name: 'index.html' });
  if (fs.existsSync(serverPath)) archive.file(serverPath, { name: 'server.js' });
  if (fs.existsSync(pkgPath)) archive.file(pkgPath, { name: 'package.json' });

  // Add a start script
  archive.append(`#!/bin/bash
set -e
echo "🛡️  RESILIENT — Starting your node..."
if ! command -v node &> /dev/null; then
  echo "❌ Node.js not found. Install from https://nodejs.org"
  exit 1
fi
npm install --production 2>&1 | tail -3
echo "✅ Dependencies installed"
echo "🌐 Opening http://localhost:7734"
node server.js &
sleep 2
if command -v open &> /dev/null; then open http://localhost:7734
elif command -v xdg-open &> /dev/null; then xdg-open http://localhost:7734
fi
wait`, { name: 'start.sh' });

  archive.append(`@echo off
echo Starting RESILIENT node...
call npm install --production
start http://localhost:7734
node server.js`, { name: 'start.bat' });

  archive.append(`# RESILIENT — Your Personal Node

## Quick Start

### Mac / Linux
\`\`\`bash
chmod +x start.sh && ./start.sh
\`\`\`

### Windows
\`\`\`
start.bat
\`\`\`

### Manual
\`\`\`bash
npm install
node server.js
\`\`\`

Then open: http://localhost:7734

Your node will automatically discover and sync with nearby peers.
Seeds content from the resilient network on first run.

Powered by: BroadcastChannel · Trystero/BitTorrent · WebRTC · mDNS · Bluetooth
`, { name: 'README.md' });

  archive.finalize();
}
