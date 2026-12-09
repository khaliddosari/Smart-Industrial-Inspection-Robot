// PARSE OPERATOR COMMAND  (MQTT IN  .../control)
// The operator side publishes plain-text commands: GO, STOP, HOME, RESET.
// To be forgiving during a live demo this node also accepts lower case, "RETURN HOME", and JSON such as {"command":"GO"}.
// Output: msg.event = 'COMMAND', msg.command = 'GO' | 'STOP' | 'HOME' | 'RESET' | <unknown text>.
let raw = msg.payload;
if (Buffer.isBuffer(raw)) { raw = raw.toString('utf8'); }

let cmd = null;
if (typeof raw === 'string') {
    const text = raw.trim();
    if (text.charAt(0) === '{') {
        try {
            const o = JSON.parse(text);
            cmd = o.command || o.cmd || o.action || null;
        } catch (e) { cmd = null; }
    }
    if (cmd === null) { cmd = text; }
} else if (raw && typeof raw === 'object') {
    cmd = raw.command || raw.cmd || raw.action || null;
}

cmd = String(cmd === null ? '' : cmd).trim().toUpperCase().replace(/[\s_-]+/g, ' ');
if (cmd === 'RETURN HOME' || cmd === 'RETURNHOME' || cmd === 'GO HOME') { cmd = 'HOME'; }
if (cmd === '') { cmd = '(empty)'; }

return { event: 'COMMAND', command: cmd, source: 'mqtt', payload: msg.payload };
