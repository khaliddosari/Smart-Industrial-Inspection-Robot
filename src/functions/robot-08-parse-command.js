// Parse operator command (MQTT in .../control)
// Commands arrive as plain text: GO, STOP, HOME or RESET. This node also accepts lower case, "RETURN HOME" and JSON such as
// {"command":"GO"}. Output: msg.event = 'COMMAND' and msg.command = 'GO', 'STOP', 'HOME', 'RESET' or the unknown text.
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
