// Simulation Lab (instructor tools). Every control sends the same JSON shapes as the inject nodes in the editor:
//   { "temperature": 58 }  { "gas": 75 }  { "obstacle": true }  { "battery": 18 }  { "gas": null } (release)  { "auto": true }
//   { "hazards": true }    { "reset": true }
// The robot side applies them at once (node "Apply Manual Overrides"); this panel only shows which sensors are pinned.
var dragging = {};
var cards = {};
var sendFn = null;

function init(root, send) {
  sendFn = send;
  var els = root.querySelectorAll('[data-sensor]');
  for (var i = 0; i < els.length; i++) { cards[els[i].getAttribute('data-sensor')] = els[i]; }

  function go(payload) { if (sendFn) { sendFn(payload); } }

  for (var key in cards) {
    if (!cards.hasOwnProperty(key)) { continue; }
    (function (k, card) {
      var slider = NCC.ref(card, 'slider');
      var val = NCC.ref(card, 'val');
      if (slider) {
        slider.addEventListener('input', function () { dragging[k] = true; NCC.text(val, slider.value); });
        slider.addEventListener('change', function () { dragging[k] = false; var p = {}; p[k] = Number(slider.value); go(p); });
      }
      var buttons = card.querySelectorAll('[data-v]');
      for (var b = 0; b < buttons.length; b++) {
        buttons[b].addEventListener('click', function (e) {
          var v = Number(e.currentTarget.getAttribute('data-v'));
          if (slider) { slider.value = v; }
          NCC.text(val, v);
          var p = {}; p[k] = v; go(p);
        });
      }
      var flags = card.querySelectorAll('[data-flag]');
      for (var f = 0; f < flags.length; f++) {
        flags[f].addEventListener('click', function (e) { go({ obstacle: e.currentTarget.getAttribute('data-flag') === 'true' }); });
      }
      var rel = NCC.ref(card, 'release');
      if (rel) { rel.addEventListener('click', function () { var p = {}; p[k] = null; go(p); }); }
    })(key, cards[key]);
  }

  root.querySelector('[data-act="auto"]').addEventListener('click', function () { go({ auto: true }); });
  root.querySelector('[data-act="reset"]').addEventListener('click', function () { go({ reset: true }); });
  NCC.ref(root, 'hazards').addEventListener('change', function (e) { go({ hazards: !!e.target.checked }); });
}

function render(root, sim) {
  if (!sim || !sim.values) { return; }
  NCC.text(NCC.ref(root, 'live'), sim.state + ' @ ' + sim.location + '  ·  T ' + sim.values.temperature + ' °C  ·  gas ' + sim.values.gas + '  ·  battery ' + sim.values.battery + '%');

  var spec = { temperature: 1, gas: 0, battery: 0 };
  for (var key in spec) {
    var card = cards[key];
    if (!card) { continue; }
    var slider = NCC.ref(card, 'slider');
    var pinned = sim.pins && sim.pins[key] !== null && sim.pins[key] !== undefined;
    NCC.text(NCC.ref(card, 'val'), sim.values[key]);
    if (slider && !dragging[key]) { slider.value = sim.values[key]; }
    if (key !== 'battery') {
      var pin = NCC.ref(card, 'pin');
      NCC.text(pin, pinned ? 'HELD at ' + sim.pins[key] : 'AUTO');
      NCC.attr(pin, 'data-tone', pinned ? 'WARNING' : 'IDLE');
      NCC.attr(card, 'data-tone', pinned ? 'WARNING' : 'IDLE');
    } else {
      NCC.attr(card, 'data-tone', 'IDLE');
    }
  }
  var oc = cards.obstacle;
  if (oc) {
    var held = sim.pins && sim.pins.obstacle !== null && sim.pins.obstacle !== undefined;
    NCC.text(NCC.ref(oc, 'val'), sim.values.obstacle ? 'OBSTACLE' : 'PATH CLEAR');
    NCC.text(NCC.ref(oc, 'pin'), held ? (sim.pins.obstacle ? 'HELD: obstacle' : 'HELD: clear') : 'AUTO');
    NCC.attr(NCC.ref(oc, 'pin'), 'data-tone', held ? 'WARNING' : 'IDLE');
    NCC.attr(oc, 'data-tone', held ? 'WARNING' : 'IDLE');
    var fl = oc.querySelectorAll('[data-flag]');
    for (var i = 0; i < fl.length; i++) { fl[i].setAttribute('aria-pressed', held && String(sim.pins.obstacle) === fl[i].getAttribute('data-flag') ? 'true' : 'false'); }
  }
  var hz = NCC.ref(root, 'hazards');
  if (hz.checked !== !!sim.hazards) { hz.checked = !!sim.hazards; }
  NCC.text(NCC.ref(root, 'hazardNote'), sim.hazards ? (sim.hazard ? '(on: ' + sim.hazard.replace('_', ' ').toLowerCase() + ' now)' : '(on)') : '(off)');
}
