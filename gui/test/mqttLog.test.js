import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { describeMqttUrl } from '../server/mqttLog.js';

// The service log is kept by the Supervisor, so a password typed into `mqtt_url` must never reach
// it. Every case below is a URL an operator could actually configure.

describe('describeMqttUrl', () => {
  it('names the protocol and host, and never the userinfo', () => {
    const line = describeMqttUrl('mqtt://alice:secret@broker.example:1883');
    assert.equal(line, 'mqtt://broker.example:1883, a username');
    assert.equal(line.includes('alice'), false);
    assert.equal(line.includes('secret'), false);
  });

  it('says when no username is configured', () => {
    assert.equal(describeMqttUrl('mqtt://broker.example:1883'), 'mqtt://broker.example:1883, no username');
  });

  it('keeps a password containing @ out of the line', () => {
    const line = describeMqttUrl('mqtts://alice:pa@ss@broker.example:8883');
    assert.equal(line, 'mqtts://broker.example:8883, a username');
    assert.equal(line.includes('pa@ss'), false);
    assert.equal(line.includes('pa%40ss'), false);
  });

  it('counts a username with no password as a username', () => {
    assert.equal(describeMqttUrl('mqtt://alice@broker.example'), 'mqtt://broker.example, a username');
  });

  it('does not echo a URL it cannot parse', () => {
    // The raw string may be the very thing carrying the password, so it is not repeated.
    assert.equal(describeMqttUrl('mqtt://alice:secret@'), 'an unparseable broker URL');
  });
});
