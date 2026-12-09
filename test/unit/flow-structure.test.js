'use strict';
/**
 * Structural checks on the GENERATED flow JSON: the "Flow Quality Standards" of Section 7 turned into tests, plus wiring that the
 * other tests rely on (the robot rig wires the same chain as the flow does).
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildFlow } = require('../../src/build-flow');
const { makeConfig } = require('../../src/config');
const { estimateWidth } = require('../../src/lib/flow-builder');
const { FunctionHost, Store } = require('../helpers/fn-runner');

const flavors = ['classic'];
try { require('../../src/ui/dashboard2'); flavors.push('v2'); } catch (e) { /* adapter not present */ }

const CONFIG_TYPES = new Set(['tab', 'group', 'mqtt-broker', 'ui_base', 'ui_tab', 'ui_group', 'ui-base', 'ui-page', 'ui-group', 'ui-theme']);
const DEFAULT_NAME = /^(function|mqtt in|mqtt out|inject|debug|switch|link in|link out|template|change|button|text|gauge|chart|ui[ _-]?\w*|node)\s*\d*$/i;

for (const flavor of flavors) {
  describe(`generated flow (${flavor} dashboard)`, () => {
    const cfg = makeConfig({});
    const flow = buildFlow({ suffix: cfg.suffix, broker: 'broker.emqx.io', port: 1883, flavor });
    const nodes = flow.nodes;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const tabs = nodes.filter((n) => n.type === 'tab');
    const tab = (prefix) => tabs.find((t) => t.label.startsWith(prefix));
    const onTab = (t) => nodes.filter((n) => n.z === t.id);
    const named = (name) => { const n = nodes.find((x) => x.name === name); assert.ok(n, `node "${name}" exists`); return n; };

    it('has the three documented tabs: overview, robot side, control-center side', () => {
      assert.deepEqual(tabs.map((t) => t.label), ['0. Overview & Configuration', '1. Robot & Environment (Simulation)', '2. Control Center (Dashboard)']);
    });

    it('every node is clearly named (no "function 1", "mqtt out 2" ...)', () => {
      for (const n of nodes) {
        if (n.type === 'tab') { assert.ok(n.label && !DEFAULT_NAME.test(n.label)); continue; }
        if (['ui_base', 'ui_tab', 'ui_group', 'ui-base', 'ui-page', 'ui-group', 'ui-theme'].includes(n.type)) continue;
        assert.ok(n.name && n.name.trim().length > 2, `${n.type} ${n.id} has no name`);
        assert.ok(!DEFAULT_NAME.test(n.name.trim()), `${n.type} "${n.name}" uses a default-looking name`);
      }
    });

    it('ids are unique and every wire/z/group reference resolves, within the same tab', () => {
      assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length);
      for (const n of nodes) {
        if (n.z) assert.equal(byId.get(n.z).type, 'tab', `${n.name} z`);
        if (n.g) assert.equal(byId.get(n.g).type, 'group');
        for (const port of n.wires || []) {
          for (const targetId of port) {
            const t = byId.get(targetId);
            assert.ok(t, `${n.name}: wire to missing node`);
            assert.equal(t.z, n.z, `${n.name} -> ${t.name}: wire crosses tabs (use MQTT or a link node)`);
          }
        }
        if (n.type === 'link out') for (const id of n.links) assert.equal(byId.get(id).type, 'link in');
      }
    });

    it('every working node belongs to a group, so related functions are grouped logically', () => {
      for (const n of nodes) {
        if (CONFIG_TYPES.has(n.type) || n.type === 'comment') continue;
        assert.ok(n.g, `${n.type} "${n.name}" is not in any group`);
      }
    });

    it('groups on one tab never overlap each other and each is wide enough for its label', () => {
      for (const t of tabs) {
        const groups = nodes.filter((n) => n.type === 'group' && n.z === t.id);
        for (const g of groups) assert.ok(g.w >= g.name.length * 6.5, `group "${g.name}" is narrower than its label`);
        for (let i = 0; i < groups.length; i++) {
          for (let j = i + 1; j < groups.length; j++) {
            const a = groups[i]; const b = groups[j];
            const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
            assert.ok(!overlap, `groups overlap: "${a.name}" and "${b.name}"`);
          }
        }
      }
    });

    it('no two nodes on a tab sit on top of each other (estimated boxes)', () => {
      for (const t of tabs) {
        const list = onTab(t).filter((n) => n.x !== undefined && n.type !== 'group');
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i]; const b = list[j];
            const wa = estimateWidth(a.name || ''); const wb = estimateWidth(b.name || '');
            const overlap = Math.abs(a.x - b.x) < (wa + wb) / 2 - 4 && Math.abs(a.y - b.y) < 26;
            assert.ok(!overlap, `nodes overlap: "${a.name}" and "${b.name}"`);
          }
        }
      }
    });

    it('flows read left to right: no wire runs backwards on the canvas', () => {
      for (const n of nodes) {
        for (const port of n.wires || []) {
          for (const targetId of port) {
            const t = byId.get(targetId);
            assert.ok(t.x > n.x, `"${n.name}" (x=${n.x}) -> "${t.name}" (x=${t.x}) runs right-to-left`);
          }
        }
      }
    });

    it('robot chain is wired exactly as the unit-test rig assumes', () => {
      const next = (name, port = 0) => byId.get(named(name).wires[port][0]).name;
      assert.equal(next('Simulation tick (every 1 s)'), 'Generate Sensor Readings');
      assert.equal(next('Generate Sensor Readings'), 'Battery Model');
      assert.equal(next('Battery Model'), 'Robot Safety Monitor');
      assert.equal(next('Robot Safety Monitor'), 'Operator Command Gate');
      assert.equal(next('Operator Command Gate'), 'Navigation & State Machine');
      assert.equal(next('Navigation & State Machine'), 'Build State & Telemetry');
      assert.equal(next('Parse Operator Command'), 'Robot Safety Monitor');
      assert.equal(next('Apply Manual Overrides'), 'Robot Safety Monitor');
      assert.equal(next('Initialize Robot State'), 'Robot Safety Monitor');
      assert.equal(next('Build State & Telemetry', 0), 'MQTT OUT: .../state');
      assert.equal(next('Build State & Telemetry', 1), 'MQTT OUT: .../telemetry');
      const tick = named('Simulation tick (every 1 s)');
      assert.ok(tick.props.some((p) => p.p === 'event' && p.v === 'TICK'), 'the tick inject must set msg.event = TICK');
      assert.equal(tick.repeat, '1');
      assert.equal(tick.once, true);
    });

    it('control-center chain is wired as the system rig assumes', () => {
      const targets = (name, port = 0) => named(name).wires[port].map((id) => byId.get(id).name);
      assert.deepEqual(targets('MQTT IN: .../telemetry').sort(), ['DEBUG telemetry (disabled)', 'Process Telemetry']);
      assert.deepEqual(targets('Process Telemetry', 0), ['Alert Logic']);
      assert.deepEqual(targets('Process Telemetry', 1), ['Compose Dashboard View']);
      assert.deepEqual(targets('Alert Logic'), ['MQTT OUT: .../alerts']);
      assert.deepEqual(targets('Process Robot State'), ['Compose Dashboard View']);
      assert.deepEqual(targets('Process Alert', 0), ['Compose Dashboard View']);
      assert.deepEqual(targets('Telemetry Link Watchdog', 0), ['Alert Logic']);
      assert.deepEqual(targets('Telemetry Link Watchdog', 1), ['Compose Dashboard View']);
      assert.deepEqual(targets('Build Operator Command', 0), ['MQTT OUT: .../control']);
    });

    it('MQTT: each side publishes/subscribes to exactly the documented topics, as separate clients', () => {
      const t1 = tab('1.'); const t2 = tab('2.');
      const mqtt = (t, type) => onTab(t).filter((n) => n.type === type).map((n) => n.topic).sort();
      assert.deepEqual(mqtt(t1, 'mqtt out'), [cfg.topics.state, cfg.topics.telemetry].sort());
      assert.deepEqual(mqtt(t1, 'mqtt in'), [cfg.topics.control]);
      assert.deepEqual(mqtt(t2, 'mqtt in'), [cfg.topics.alerts, cfg.topics.state, cfg.topics.telemetry].sort());
      assert.deepEqual(mqtt(t2, 'mqtt out'), [cfg.topics.alerts, cfg.topics.control].sort());
      const brokers = (t) => new Set(onTab(t).filter((n) => n.type.startsWith('mqtt ')).map((n) => n.broker));
      assert.equal(brokers(t1).size, 1);
      assert.equal(brokers(t2).size, 1);
      assert.notDeepEqual([...brokers(t1)], [...brokers(t2)], 'robot and control center use different MQTT client connections');
      for (const b of nodes.filter((n) => n.type === 'mqtt-broker')) { assert.equal(b.broker, 'broker.emqx.io'); assert.equal(b.port, '1883'); }
      for (const n of nodes.filter((x) => x.type.startsWith('mqtt ') && x.type !== 'mqtt-broker')) {
        assert.ok(n.topic.startsWith('industrial/robot01_'), `${n.name}: topic must carry the unique namespace suffix`);
        assert.ok(['0', '1'].includes(n.qos));
      }
    });

    it('SEPARATION: robot-side code never touches control-center memory and vice versa (they only talk MQTT)', () => {
      for (const n of onTab(tab('1.')).filter((x) => x.type === 'function')) {
        assert.ok(!/flow\.(get|set)\(\s*['"]cc['"]/.test(n.func), `robot node "${n.name}" touches control-center memory`);
      }
      for (const n of onTab(tab('2.')).filter((x) => x.type === 'function')) {
        assert.ok(!/['"]robot['"]/.test(n.func), `control-center node "${n.name}" references the robot's memory`);
        assert.ok(!/ovr|haltCause|lowBatt\b/.test(n.func.replace(/low_battery_lock/g, '')), `control-center node "${n.name}" uses robot-internal variables`);
      }
    });

    it('every function node compiles, is documented, and has a plausible number of outputs', () => {
      for (const n of nodes.filter((x) => x.type === 'function')) {
        // eslint-disable-next-line no-new-func
        assert.doesNotThrow(() => new Function('msg', 'node', 'context', 'flow', 'global', 'env', n.func), `"${n.name}" has a syntax error`);
        assert.ok(n.info && n.info.length > 60, `"${n.name}" has no description (Info tab)`);
        assert.equal(n.wires.length, n.outputs);
        assert.ok(!n.func.includes('@include'), `"${n.name}" still contains an unexpanded include`);
      }
    });

    it('the configuration node publishes exactly the configuration the tests use', () => {
      const fn = named('Load System Configuration');
      const g = new Store();
      const host = new FunctionHost(g, new Store());
      // run the node's own code (not the file) to be sure the generated source is valid
      // eslint-disable-next-line no-new-func
      new Function('msg', 'node', 'context', 'flow', 'global', 'env', fn.func)({}, { status() {} }, new Store(), new Store(), g, {});
      assert.deepEqual(g.get('cfg'), makeConfig({}));
      assert.ok(host);
    });

    it('thresholds in the configuration match the spec', () => {
      const c = makeConfig({});
      assert.deepEqual([c.temperature.warnAbove, c.temperature.critAbove, c.temperature.min, c.temperature.max], [50, 65, 20, 80]);
      assert.deepEqual([c.gas.warnAtOrAbove, c.gas.critAtOrAbove], [50, 70]);
      assert.deepEqual([c.battery.warnAtOrBelow, c.battery.returnAtOrBelow, c.battery.resumeAbove], [30, 20, 30]);
      assert.deepEqual(c.stations.map((s) => [s.name, s.area]), [['Station A', 'Charging Dock'], ['Station B', 'Equipment Area'], ['Station C', 'Pipeline Area'], ['Station D', 'Storage Area']]);
    });

    it('the instructor can set any value from inject nodes using the spec\'s payload shapes', () => {
      const injects = onTab(tab('1.')).filter((n) => n.type === 'inject' && n.payloadType === 'json');
      const payloads = injects.map((n) => JSON.parse(n.payload));
      for (const shape of [{ temperature: 58 }, { gas: 75 }, { obstacle: true }, { battery: 18 }]) {
        assert.ok(payloads.some((p) => JSON.stringify(p) === JSON.stringify(shape)), `no inject for ${JSON.stringify(shape)}`);
      }
    });

    it('building is deterministic (same inputs give a byte-identical flow)', () => {
      const again = buildFlow({ suffix: cfg.suffix, broker: 'broker.emqx.io', port: 1883, flavor });
      assert.equal(JSON.stringify(again.nodes), JSON.stringify(flow.nodes));
    });

    it('the topic suffix appears in every topic and nowhere is a different one used', () => {
      const other = buildFlow({ suffix: 'g07', broker: 'broker.emqx.io', port: 1883, flavor });
      const topics = other.nodes.filter((n) => n.topic && String(n.topic).startsWith('industrial/')).map((n) => n.topic);
      assert.equal(topics.length, 8, 'robot: 2 out + 1 in, control center: 3 in + 2 out');
      for (const t of topics) assert.ok(t.startsWith('industrial/robot01_g07/'), t);
      assert.ok(!JSON.stringify(other.nodes).includes(cfg.suffix), `default suffix "${cfg.suffix}" leaked into a build that uses "g07"`);
    });
  });
}
