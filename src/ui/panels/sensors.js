// Sensors (spec 8.2): temperature, gas, obstacle and battery, updated as telemetry arrives.
var SENSORS = [
  { key: 'temperature', digits: 1 },
  { key: 'gas', digits: 0 },
  { key: 'obstacle', flag: true },
  { key: 'battery', digits: 0 }
];

function render(root, view) {
  NCC.text(NCC.ref(root, 'updated'), view.link.status === 'LOST' ? view.link.text : (view.ts && view.link.status === 'OK' ? 'Updated ' + NCC.clock(view.ts) : 'No data yet'));
  for (var i = 0; i < SENSORS.length; i++) {
    var s = SENSORS[i];
    var box = root.querySelector('[data-sensor="' + s.key + '"]');
    var sensor = view.sensors[s.key];
    var has = sensor.value !== null && sensor.value !== undefined;
    NCC.attr(box, 'data-tone', has ? sensor.level : 'IDLE');
    if (s.flag) { NCC.text(NCC.ref(box, 'value'), has ? (sensor.value ? 'Detected' : 'Clear') : 'n/a'); }
    else { NCC.text(NCC.ref(box, 'value'), has ? NCC.num(sensor.value, s.digits) : 'n/a'); }
    NCC.text(NCC.ref(box, 'status'), has ? NCC.sentence(sensor.status) : 'No data');
  }
}
