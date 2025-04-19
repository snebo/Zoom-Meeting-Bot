// main entry point for the server

import cors from 'cors';
import express, { json, urlencoded } from 'express';
import routes from './src/routes/botRoutes.js'; // import routes from botRoutes.js

const app = express();
app.use(json()); // for parsing application/json

app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']); // trust only local addresses

// setup CORS
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// setup middleware
app.use(urlencoded({ extended: true })); // for parsing application/x-www-form-urlencoded

// setup routes
app.use('/api', routes);
app.get('/', (req, res) => {
    res.send('Welcome to the Qlip Recording API!');
});

// setup error handling middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).send('Something broke!');
});

// start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
