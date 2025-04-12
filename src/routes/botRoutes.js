const express = require('express');
const router = express.Router();

// example route
router.get('/example', (req, res) => {
    res.json({ message: 'This is an example route' });
});



module.exports = router;