/**
 * Node-RED settings for running this project from its own folder (npm start).
 * Importing the flow JSON into any ordinary Node-RED installation works too; this file is only for the bundled runner.
 */
module.exports = {
    flowFile: 'flows.json',
    flowFilePretty: true,
    credentialSecret: false, // this project stores no credentials (public broker, no account)

    uiPort: process.env.PORT || 1880,
    uiHost: process.env.NODERED_HOST || '127.0.0.1', // set NODERED_HOST=0.0.0.0 to open the dashboard from a phone on the same network

    mqttReconnectTime: 5000,
    debugMaxLength: 1000,
    functionExternalModules: false,
    functionTimeout: 0,

    // nothing is sent to the Node-RED team and no "update notifications" dialog is shown
    telemetry: { enabled: false, updateNotification: false },

    logging: {
        console: { level: 'info', metrics: false, audit: false }
    },

    editorTheme: {
        projects: { enabled: false },
        tours: false, // no first-run "welcome" tour
        header: { title: 'Smart Industrial Inspection Robot' },
        page: { title: 'Smart Industrial Inspection Robot - Node-RED' }
    }
};
