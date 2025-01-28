const fs = require('fs');
const path = require('path')
const express = require('express')
const tomlify = require('tomlify'); // converting json to toml
const toml = require('toml'); // for reading a toml file

const app = express()
const CONFIG_PATH = path.join(__dirname, 'config.toml') // path to config file

app.use(express.json()) // tells our server to return json

// get the current config
app.get('/config', (req, res) => {
    try {
        // to read the toml file and convert to json
        const config = fs.readFileSync(CONFIG_PATH, 'utf-8');
        res.json(toml.parse(config));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Unable to read config file" });
    }
});

// update the config
app.post('/config', (req, res) => {
    const { display_name, join_url } = req.body; // get req body params
    if (!display_name || !join_url) {
        return res.status(400).json({ error: "Missing critical parameters for creating bot instance" });
    }
    try {
        const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')); // conert config to json
        // set new parameters in the json
        if (display_name) config['display-name'] = display_name;
        if (join_url) config['join-url'] = join_url;
        // write the new file
        fs.writeFileSync(CONFIG_PATH, tomlify(config, { space: 2 }))
        res.json({ message: "Config updated", config });
    } catch (err) {
        console.error(err);
        res.status(400).json({ error: "unable to update config file" })
    }
})


//start the server
const PORT = 3000;
app.listen(PORT, () => {
    console.log(`web server running at http://localhost:${PORT}`)
})
