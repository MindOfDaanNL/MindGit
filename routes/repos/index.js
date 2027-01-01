'use strict';

// Assembleert de /repos-routers: het oorspronkelijke monolithische
// routes/repos.js is hierin opgesplitst per domein. Er zijn geen
// pad-conflicten tussen de sub-routers; de mount-volgorde volgt het origineel.
const express = require('express');

const router = express.Router();

router.use(require('./core'));
router.use(require('./settings'));
router.use(require('./insights'));
router.use(require('./nodes'));

module.exports = router;
