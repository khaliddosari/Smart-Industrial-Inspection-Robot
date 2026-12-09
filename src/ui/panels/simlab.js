// Simulation lab (instructor tools). Every control sends the same JSON as the inject nodes in the editor:
//   { "temperature": 58 }  { "gas": 75 }  { "obstacle": true }  { "battery": 18 }  { "gas": null }  { "auto": true }
//   { "hazards": true }  { "reset": true }
// The robot side applies them in the node "Apply Manual Overrides". This panel only shows which sensors are held.
var dragging = {};
var cards = {};

function init(root, send) {
  var els = root.querySelectorAll('[data-sensor]');
  for (var i = 0; i < els.length; i++) { cards[els[i].getAttribute('data-sensor')] = els[i]; }

  Object.keys(cards).forEach(function (key) {
    var card = cards[key];
    var slider = NCC.ref(card, 'slider');
    var val = NCC.ref(card, 'val');
    if (slider) {
      slider.addEventListener('input', function () { dragging[key] = true; NCC.text(val, slider.value); });
      slider.addEventListener('change', function () { dragging[key] = false; var p = {}; p[key] = Number(slider.value); send(p); });
    }
    var presets = card.querySelectorAll('[data-v]');
    for (var b = 0; b < presets.length; b++) {
      presets[b].addEventListener('click', function (e) {
        var v = Number(e.currentTarget.getAttribute('data-v'));
        if (slider) { slider.value = v; }
        NCC.text(val, v);
        var p = {}; p[key] = v; send(p);
      });
    }
    var flags = card.querySelectorAll('[data-flag]');
    for (var f = 0; f < flags.length; f++) {
      flags[f].addEventListener('click', function (e) { send({ obstacle: e.currentTarget.getAttribute('data-flag') === 'true' }); });
    }
    var release = NCC.ref(card, 'release');
    if (release) { release.addEventListener('click', function () { var p = {}; p[key] = null; send(p); }); }
  });

  root.querySelector('[data-act="auto"]').addEventListener('click', function () { send({ auto: true }); });
  root.querySelector('[data-act="reset"]').addEventListener('click', function () { send({ reset: true }); });
  NCC.ref(root, 'hazards').addEventListener('change', function (e) { send({ hazards: !!e.target.checked }); });
}

function render(root, sim) {
  if (!sim || !sim.values) { return; }
  NCC.text(NCC.ref(root, 'live'), sim.state + ' at ' + sim.location + ', ' + sim.values.temperature + ' °C, gas ' + sim.values.gas + ', battery ' + sim.values.battery + '%');

  ['temperature', 'gas', 'battery'].forEach(function (key) {
    var card = cards[key];
    var slider = NCC.ref(card, 'slider');
    NCC.text(NCC.ref(card, 'val'), sim.values[key]);
    if (slider && !dragging[key]) { slider.value = sim.values[key]; }
    if (key !== 'battery') {
      var held = sim.pins && sim.pins[key] !== null && sim.pins[key] !== undefined;
      NCC.text(NCC.ref(card, 'pin'), held ? 'Held at ' + sim.pins[key] : 'Auto');
    }
  });

  var oc = cards.obstacle;
  var heldFlag = sim.pins && sim.pins.obstacle !== null && sim.pins.obstacle !== undefined;
  NCC.text(NCC.ref(oc, 'val'), sim.values.obstacle ? 'Obstacle' : 'Path clear');
  NCC.text(NCC.ref(oc, 'pin'), heldFlag ? (sim.pins.obstacle ? 'Held: obstacle' : 'Held: clear') : 'Auto');
  var flags = oc.querySelectorAll('[data-flag]');
  for (var i = 0; i < flags.length; i++) { flags[i].setAttribute('aria-pressed', heldFlag && String(sim.pins.obstacle) === flags[i].getAttribute('data-flag') ? 'true' : 'false'); }

  var hz = NCC.ref(root, 'hazards');
  if (hz.checked !== !!sim.hazards) { hz.checked = !!sim.hazards; }
  NCC.text(NCC.ref(root, 'hazardNote'), sim.hazards ? (sim.hazard ? 'on, ' + sim.hazard.replace('_', ' ').toLowerCase() + ' now' : 'on') : 'off');
}
