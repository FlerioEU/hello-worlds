const countAEl = document.getElementById('countA');
const countBEl = document.getElementById('countB');
const splitPointEl = document.getElementById('splitPoint');
const eventsEl = document.getElementById('events');

function prependEvent(event, text, cssClass = '') {
  const li = document.createElement('li');
  li.className = cssClass;
  li.textContent = `[${new Date(event.at).toLocaleTimeString()}] ${text}`;
  eventsEl.prepend(li);

  while (eventsEl.children.length > 30) {
    eventsEl.removeChild(eventsEl.lastChild);
  }
}

function onEvent(event) {
  const { type, payload } = event;

  if (type === 'stats') {
    countAEl.textContent = payload.countA;
    countBEl.textContent = payload.countB;
    splitPointEl.textContent = payload.splitPoint;
    return;
  }

  if (type === 'insert') {
    prependEvent(event, `Insert: shardKey=${payload.shardKey} -> Shard ${payload.targetShard}`);
    return;
  }

  if (type === 'rebalance') {
    prependEvent(
      event,
      `Rebalance: split ${payload.oldSplit} → ${payload.newSplit}, moved A→B=${payload.movedAToB}, B→A=${payload.movedBToA}`,
      'rebalance',
    );
    return;
  }

  if (type === 'error') {
    prependEvent(event, `Error (${payload.step}): ${payload.message}`, 'error');
  }
}

const source = new EventSource('/events');
source.onmessage = (message) => {
  const event = JSON.parse(message.data);
  onEvent(event);
};

source.onerror = () => {
  prependEvent({ at: new Date().toISOString() }, 'SSE connection issue', 'error');
};
