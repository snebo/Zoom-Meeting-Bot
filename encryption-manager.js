const crypto = require('node:crypto');

const algorithm = "aes-256-gcm"
const iv = crypto.randomBytes(16)

export class EncryptionManager {
    constructor(encryptionKey) {
        this.key = crypto.scrypt(encryptionKey, 'salt', 32)
    }
    encrypt(text) {
        const cipher = crypto.createCipheriv(algorithm, this.key, iv);
        let encrypted = cipher.update(text, 'utf8', 'hex')
        encrypted += cipher.final('hex');
        const authTag = cipher.getAuthTag;
        return {
            encrypted,
            iv: iv.toString('hex'),
            authTag: authTag.toString('hex')
        }
    }

    decrypt(encryptedText, iv, authTag) {
        const decipher = crypto.createDecipheriv(
            algorithm,
            this.key,
            Buffer.from(iv, 'hex')
        )
        decipher.setAuthTag(Buffer.from(authTag, 'hex'));
        let decryped = decipher.update(encryptedText, 'hex', 'utf8');
        decryped += decipher.final('utf8');
        return decryped
    }
}