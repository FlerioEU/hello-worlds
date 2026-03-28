const express = require('express');
const path = require('path');
const { MongoClient } = require('mongodb');

const PORT = Number(process.env.PORT || 8080);
const SHARD_A_URI = process.env.MONGO_SHARD_A_URI || 'mongodb://localhost:27017';
const SHARD_B_URI = process.env.MONGO_SHARD_B_URI || 'mongodb://localhost:27018';
const DB_NAME = process.env.DB_NAME || 'showcase';
const COLLECTION_NAME = process.env.COLLECTION_NAME || 'docs';
const INSERT_INTERVAL_MS = Number(process.env.INSERT_INTERVAL_MS || 1500);
const REBALANCE_INTERVAL_MS = Number(process.env.REBALANCE_INTERVAL_MS || 12000);
const MAX_SHARD_KEY = Number(process.env.MAX_SHARD_KEY || 1000);

let splitPoint = Number(process.env.INITIAL_SPLIT_POINT || 500);

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const clients = [];
const events = [];

function pushEvent(type, payload) {
  const event = {
    id: Date.now() + Math.random(),
    at: new Date().toISOString(),
    type,
    payload,
  };

  events.unshift(event);
  if (events.length > 80) {
    events.pop();
  }

  const serialized = `data: ${JSON.stringify(event)}\n\n`;
  clients.forEach((res) => res.write(serialized));
}

app.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  events
    .slice()
    .reverse()
    .forEach((event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });

  clients.push(res);
  req.on('close', () => {
    const idx = clients.indexOf(res);
    if (idx >= 0) {
      clients.splice(idx, 1);
    }
  });
});

let shardAClient;
let shardBClient;
let collA;
let collB;

function pickShard(shardKey) {
  return shardKey < splitPoint ? 'A' : 'B';
}

function randomShardKey() {
  return Math.floor(Math.random() * MAX_SHARD_KEY);
}

async function getCounts() {
  const [countA, countB] = await Promise.all([
    collA.countDocuments({}),
    collB.countDocuments({}),
  ]);

  return {
    countA,
    countB,
    total: countA + countB,
    splitPoint,
  };
}

async function emitStats(source) {
  const stats = await getCounts();
  pushEvent('stats', { source, ...stats });
}

async function insertRandomDoc() {
  const shardKey = randomShardKey();
  const targetShard = pickShard(shardKey);

  const doc = {
    createdAt: new Date(),
    shardKey,
    targetShard,
    text: `doc-${Date.now()}`,
  };

  const coll = targetShard === 'A' ? collA : collB;
  const result = await coll.insertOne(doc);

  pushEvent('insert', {
    _id: result.insertedId,
    shardKey,
    targetShard,
  });

  await emitStats('insert');
}

async function rebalance() {
  const oldSplit = splitPoint;
  splitPoint = randomShardKey();

  const docsToB = await collA.find({ shardKey: { $gte: splitPoint } }).toArray();
  const docsToA = await collB.find({ shardKey: { $lt: splitPoint } }).toArray();

  let movedAToB = 0;
  let movedBToA = 0;

  if (docsToB.length > 0) {
    const ids = docsToB.map((d) => d._id);
    const migrated = docsToB.map((d) => ({ ...d, targetShard: 'B', movedAt: new Date() }));
    await collB.insertMany(migrated);
    await collA.deleteMany({ _id: { $in: ids } });
    movedAToB = docsToB.length;
  }

  if (docsToA.length > 0) {
    const ids = docsToA.map((d) => d._id);
    const migrated = docsToA.map((d) => ({ ...d, targetShard: 'A', movedAt: new Date() }));
    await collA.insertMany(migrated);
    await collB.deleteMany({ _id: { $in: ids } });
    movedBToA = docsToA.length;
  }

  pushEvent('rebalance', {
    oldSplit,
    newSplit: splitPoint,
    movedAToB,
    movedBToA,
  });

  await emitStats('rebalance');
}

async function waitForMongo(uri, tries = 25, delayMs = 1500) {
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      const client = new MongoClient(uri);
      await client.connect();
      await client.db(DB_NAME).command({ ping: 1 });
      return client;
    } catch (error) {
      if (attempt === tries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw new Error(`Unable to connect to ${uri}`);
}

async function bootstrap() {
  shardAClient = await waitForMongo(SHARD_A_URI);
  shardBClient = await waitForMongo(SHARD_B_URI);

  collA = shardAClient.db(DB_NAME).collection(COLLECTION_NAME);
  collB = shardBClient.db(DB_NAME).collection(COLLECTION_NAME);

  await Promise.all([
    collA.createIndex({ shardKey: 1 }),
    collB.createIndex({ shardKey: 1 }),
  ]);

  setInterval(() => {
    insertRandomDoc().catch((err) => {
      pushEvent('error', { step: 'insert', message: err.message });
    });
  }, INSERT_INTERVAL_MS);

  setInterval(() => {
    rebalance().catch((err) => {
      pushEvent('error', { step: 'rebalance', message: err.message });
    });
  }, REBALANCE_INTERVAL_MS);

  await emitStats('startup');

  app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`showcase listening on :${PORT}`);
  });
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('bootstrap failed', err);
  process.exit(1);
});

process.on('SIGINT', async () => {
  await Promise.allSettled([
    shardAClient?.close(),
    shardBClient?.close(),
  ]);
  process.exit(0);
});
