// Utility function to generate a secure random string for tokens
function generateSecureRandomString(length) {
    const crypto = require('crypto');
    return crypto.randomBytes(Math.ceil(length / 2))
        .toString('hex')
        .slice(0, length);
}

// In-memory storage (for development/testing)
// NOTE: In production, use a database like MongoDB, Redis, or a relational database
let tokenStorage = {};

/**
 * Stores token data with an expiration time
 * @param {string} token - The transfer token
 * @param {object} data - The data to store (userId, accessToken, refreshToken, expiresAt)
 * @returns {Promise<void>}
 */
async function storeTemporaryTokenTransfer(token, data) {
    // Add creation timestamp and set a short expiration (10 minutes)
    const tokenData = {
        ...data,
        createdAt: Date.now(),
        // If not provided in data, set default expiration to 10 minutes
        expiresAt: data.expiresAt || Date.now() + (10 * 60 * 1000)
    };

    // Store in memory (replace with database call in production)
    tokenStorage[token] = tokenData;

    // Clean up expired tokens periodically (optional but good practice)
    cleanupExpiredTokens();

    return Promise.resolve();
}

/**
 * Retrieves token data if it exists and hasn't expired
 * @param {string} token - The transfer token to look up
 * @returns {Promise<object|null>} - Token data or null if not found/expired
 */
async function getTemporaryTokenTransfer(token) {
    const tokenData = tokenStorage[token];

    if (!tokenData) {
        return Promise.resolve(null);
    }

    // Check if token has expired
    if (tokenData.expiresAt && tokenData.expiresAt < Date.now()) {
        // Token expired, clean it up
        delete tokenStorage[token];
        return Promise.resolve(null);
    }

    return Promise.resolve(tokenData);
}

/**
 * Deletes token data after it has been used
 * @param {string} token - The transfer token to delete
 * @returns {Promise<boolean>} - Whether deletion was successful
 */
async function deleteTemporaryTokenTransfer(token) {
    if (token in tokenStorage) {
        delete tokenStorage[token];
        return Promise.resolve(true);
    }
    return Promise.resolve(false);
}

/**
 * Utility function to clean up expired tokens
 * This helps prevent memory leaks in the in-memory storage
 */
function cleanupExpiredTokens() {
    const now = Date.now();
    Object.keys(tokenStorage).forEach(token => {
        if (tokenStorage[token].expiresAt < now) {
            delete tokenStorage[token];
        }
    });
}

// Export the functions
module.exports = {
    generateSecureRandomString,
    storeTemporaryTokenTransfer,
    getTemporaryTokenTransfer,
    deleteTemporaryTokenTransfer
};