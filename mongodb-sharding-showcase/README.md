# MongoDB Sharding Showcase

Ein interaktives Showcase-Projekt für Sharding-Konzepte mit zwei MongoDB-Shards **ohne Replica Sets**.

> Hinweis: Das ist eine didaktische Simulation von Chunk-Splits/Rebalancing. Es wird kein produktionsreifes MongoDB-Sharding-Cluster mit Config-Server und `mongos` aufgebaut.

## Was die Demo zeigt

- Zwei MongoDB-Instanzen als Shard A und Shard B
- Dokumente mit `shardKey` werden anhand eines `splitPoint` auf die Shards verteilt
- Der `splitPoint` ändert sich periodisch
- Dokumente, die nicht mehr im Zielbereich liegen, werden migriert (A→B / B→A)
- Eine Webseite zeigt in Echtzeit:
  - Dokumentanzahl pro Shard
  - Aktuellen Split-Point
  - Insert- und Rebalance-Events

## Start

```bash
docker compose up --build
```

Danach ist die Webseite verfügbar unter:

- http://localhost:8080

## Services

- `shard-a`: MongoDB für Bereich `< splitPoint`
- `shard-b`: MongoDB für Bereich `>= splitPoint`
- `showcase`: Node.js-App + Web UI + Rebalance-Logik

## Konfiguration (docker-compose)

Wichtige Umgebungsvariablen:

- `INSERT_INTERVAL_MS` (Default: `1500`)
- `REBALANCE_INTERVAL_MS` (Default: `12000`)
- `INITIAL_SPLIT_POINT` (Default: `500`)
- `MAX_SHARD_KEY` (Default: `1000`)
