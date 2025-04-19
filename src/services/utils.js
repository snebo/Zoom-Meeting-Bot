import axios from 'axios';
import dotenv from 'dotenv';
// import "dotenv/config.js"; // Load environment variables from .env file
import * as fs from 'fs';
import * as path from 'path';
dotenv.config(); // Load environment variables from .env file

// Function to refresh the access token
export async function getRefreshToken(REFRESH_TOKEN) {
    try {
        // Create authorization string (Base64 encoded client_id:client_secret)
        console.log("values being sent: ", { "token": REFRESH_TOKEN, "client_id": process.env.ZOOM_CLIENT_ID, "client_secret": process.env.ZOOM_CLIENT_SECRET })

        const authorization = Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64');

        // Make request to Zoom OAuth token endpoint
        const response = await axios({
            method: 'post',
            url: 'https://zoom.us/oauth/token',
            headers: {
                'Authorization': `Basic ${authorization}`,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            data: new URLSearchParams({
                'grant_type': 'refresh_token',
                'refresh_token': REFRESH_TOKEN
            })
        });

        // Return the new tokens
        const output = {
            access_token: response.data.access_token,
            refresh_token: response.data.refresh_token,
            expires_in: response.data.expires_in
        };
        console.log("server response: ", output)
        return output;
    } catch (error) {
        console.error('Error refreshing Zoom token:', error.response?.data || error.message);
        throw error;
    }
}

// fetch users zac token
export async function getZakToken(accessToken) {
    try {
        const respones = await axios({
            method: 'get',
            url: 'https://api.zoom.us/v2/users/me/token?type=zak',
            headers: {
                "Authorization": `Bearer ${accessToken}`,
            }
        })

        if (respones.data.token) {
            return respones.data.token
        }
        return ''
    } catch (error) {
        console.error('Token verification failed:', error.response?.data || error.message);
        throw error;
    }
}

// delete old recording files
export function deleteOldFiles(folderPath) {
    const now = new Date();
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

    fs.readdir(folderPath, (err, files) => {
        if (err) {
            console.error("Error reading directory:", err);
            return;
        }

        files.forEach((file) => {
            const match = file.match(
                /(\w+)-Bot_(\w{3}) (\w{3}) (\d{2}) (\d{4}) (\d{2}:\d{2}:\d{2}) GMT/
            );

            if (match) {
                const fileDateStr = `${match[3]} ${match[4]} ${match[5]} ${match[6]} GMT`;
                const fileDate = new Date(fileDateStr);

                if (fileDate < threeDaysAgo) {
                    const filePath = path.join(folderPath, file);
                    fs.unlink(filePath, (err) => {
                        if (err) {
                            console.error("Error deleting file:", filePath, err);
                        } else {
                            console.log("Deleted:", filePath);
                        }
                    });
                }
            }
        });
    });
}

// extract meeting id from link
export function extractMeetingId(joinUrl) {
    // Find the last slash position
    const lastSlashPos = joinUrl.lastIndexOf('/');
    if (lastSlashPos !== -1) {
        // Extract the meeting ID
        let meetingId = joinUrl.substring(lastSlashPos + 1);

        // Find the position of the query string
        const queryPos = meetingId.indexOf('?');
        if (queryPos !== -1) {
            meetingId = meetingId.substring(0, queryPos);
        }

        // Remove trailing .1 if it exists
        const dotIndex = meetingId.indexOf('.1');
        if (dotIndex !== -1) {
            meetingId = meetingId.substring(0, dotIndex);
        }

        return meetingId;
    }
    return "";
}
