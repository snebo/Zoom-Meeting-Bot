const fs = require('fs');
const path = require('path')
const express = require('express')
const tomlify = require('tomlify'); // converting json to toml
const toml = require('toml'); // for reading a toml file
const { exec } = require('child_process'); // starting a child process -docker-
const ws = require('ws')
const ZoomDataCollector = require('./src/js/zoom-data-collector');

const app = express()
const CONFIG_PATH = path.join(__dirname, 'config.toml') // path to config file
const DATA_DIR = path.join(__dirname, 'meeting-data')

const dataCollector = new ZoomDataCollector()
app.use(express.json()) // tells our server to return json

// get the current config
app.get('/config', (req, res) => {
    try {
        // to read the toml file and convert to json
        const config = fs.readFileSync(CONFIG_PATH, 'utf-8');
        const formatted_config = toml.parse(config)
        delete formatted_config['client-id']
        delete formatted_config['client-secret']
        res.json(formatted_config);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Unable to read config file" });
    }
});

// update the config
/** request body
 * @display_name the name of the bot in the meeting (*required)
 * @join_url zoom meeting invite link (*required)
 * @meeting_id zoom meeting id (*optional)
 * @meeting_password zoom meeting password (*optional, but required with meeting_id)
 */
app.post('/config', async (req, res) => {
    const { display_name, join_url, meeting_id, meeting_password } = req.body; // get req body params
    if (!display_name || !join_url) {
        return res.status(400).json({ error: "Missing critical parameters for creating bot instance" });
    }
    try {
        const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')); // conert config to json
        // set new parameters in the json
        if (display_name) config['display-name'] = display_name;
        if (join_url) config['join-url'] = join_url;
        if (meeting_id) config['meeting-id'] = meeting_id;
        if (meeting_password) config['password'] = meeting_password;

        // write the new file
        fs.writeFileSync(CONFIG_PATH, tomlify(config, { space: 2 }))

        // initlize the data collector
        await dataCollector.initialize({
            meeting_id: meeting_id || config['join-url'],
            meeting_password: meeting_password || '',
            display_name: display_name
        });

        //hide keys that get returned
        delete config['client-id']
        delete config['client-secret']
        res.json({ message: "Config updated", config });
        // update docker
        restartContainer();
    } catch (err) {
        console.error(err);
        res.status(400).json({ error: "unable to update config file" })
    }
})


//start the server
const PORT = 5000;
app.listen(PORT, () => {
    console.log(`web server running at http://localhost:${PORT}`)
})

//rebuild and restart docker container
const restartContainer = () => {
    console.log("Rebuilding and restarting container ...")
    exec('docker compose up', (err, stdout, stderr) => {
        if (err) {
            console.error(`Error restarting container: ${err}`);
            return;
        }
        console.log(stdout);
    });
};