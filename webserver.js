const fs = require('fs');
const path = require('path')
const express = require('express')
const tomlify = require('tomlify');
const toml = require('toml');

const app = express()
const CONFIG_PATH = path.join(__dirname, 'config.toml')

app.use(express.json())

// get the current config
app.get('/config', (req, res) => {
    try {
        const config = fs.readFileSync(CONFIG_PATH, 'utf-8');
        res.json(toml.parse(config));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Unable to read config file" });
    }
});

// update the config
app.post('/config', (req, res) => {
    const { display_name, join_url } = req.body;
    console.log(req.body)
    if (!display_name || !join_url) {
        return res.status(400).json({ error: "Missing meeting parameters" });
    }
    try {
        const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));

        if (display_name) config['display-name'] = display_name;
        if (join_url) config['join-url'] = join_url;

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
