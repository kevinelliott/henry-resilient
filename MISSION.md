# 🛡️ henry-resilient — Mission Control

**Status:** BUILDING  
**Build Date:** 2026-02-18  
**Type:** Nightly Fast Pass Build  
**Category:** Survivalist / Prepper Offline Data Sync

---

## Concept

An offline-first app for survivalists and preppers to synchronize and preserve critical survival knowledge. Designed to work when normal infrastructure is down — no cloud dependency, data lives locally, sync happens via any available medium.

## Core Features

- **Knowledge Vault** — Pre-loaded survival content across 7 categories
- **Local Storage** — 100% offline after first load (localStorage + IndexedDB)
- **Sync Engine UI** — Multi-medium sync: WiFi LAN, Bluetooth, Radio/LoRa, USB, QR Code
- **Import/Export** — Full JSON bundle for sneakernet (USB drives, SD cards)
- **QR Sync** — Export data packets as QR codes for zero-network transfer
- **Full-text Search** — Fast search across all survival content
- **Priority Tags** — CRITICAL / HIGH / MEDIUM for grid-down triage
- **Offline Indicator** — Prominent network status display

## Sync Architecture

- **Hub Mode** — One device as server, others sync over local WiFi
- **Mesh Mode** — Devices sync peer-to-peer, changes propagate
- **Broadcast Mode** — Radio/LoRa compressed data packets
- **Manual Mode** — Export bundle → transfer media → import

## Design Philosophy

Dark, utilitarian — like a military field terminal.  
Monospace fonts, high contrast. Readable in any lighting.  
Not a lifestyle app. A tool that works when everything else doesn't.

## Deployment

- **Platform:** Vercel
- **URL:** TBD (updating after deploy)
- **File:** `index.html` (single file, zero external dependencies)
