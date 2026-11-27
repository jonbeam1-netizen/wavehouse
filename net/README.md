# net

Online play (stage 9). The host holds the true order; only small edits travel, never sound.

| File | Job |
|---|---|
| `protocol.js` | Every message with its fields, the checker, makers, PROTOCOL, the join code alphabet, the peer id prefix `wavehouse-` |
| `transport.js` | The door over PeerJS (`lib/peerjs.min.js`, loaded on first use): host, join, send, broadcast, close, status. Hello and version check, room full, keepalive, reconnect, long messages in pieces, traffic counts |
| `loopback.js` | A stand-in for PeerJS inside one page (delay, jitter, cut and restore) for `tools/net-check.html` |
| `room.js` | The room on top of a transport and the two stores: welcome, ordered stream, refused edits, players and colours, presence, note flashes, hash check, knob thinning |

Numbers live in `data/net.json`. Checks: `tools/net-check.html?mute=1` (loopback, 4 players). Real test over the internet: `tools/net-live.html?mute=1&host=1` in one tab, `?mute=1&join=CODE` in another.
