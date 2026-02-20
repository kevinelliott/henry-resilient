export default function handler(req, res) {
  const host = req.headers.host || 'henry-resilient.vercel.app';
  res.setHeader('Content-Type', 'text/plain');
  res.send(`#!/bin/bash
# RESILIENT — One-line node installer
# Usage: curl https://${host}/api/install | bash
set -e
echo "🛡️  Installing RESILIENT node..."
INSTALL_DIR="$HOME/resilient"
mkdir -p "$INSTALL_DIR" && cd "$INSTALL_DIR"
curl -sL "https://${host}/api/download/node" -o resilient-node.zip
unzip -o resilient-node.zip
chmod +x start.sh
echo "✅ Installed to $INSTALL_DIR"
echo ""
echo "To start your node:"
echo "  cd ~/resilient && ./start.sh"
echo ""
read -p "Start now? [Y/n] " yn
case \$yn in [Nn]*) exit;; *) ./start.sh;; esac`);
}
