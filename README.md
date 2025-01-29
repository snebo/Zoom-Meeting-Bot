# Zoom Bot - Server Setup and Deployment Guide

## 1. System Requirements

This guide assumes you are setting up the system on a **Linux-based server** (Ubuntu 22.04 recommended). The following dependencies must be installed.

### 1.1 Dependencies to Install

Ensure the following software is installed on your system:

- **Docker** (to containerize and run the Zoom bot)
- **Docker Compose** (to manage the containerized services)
- **Node.js & npm** (to run the web server for managing the bot)
- **Git** (to clone the repository)
- **cURL** (for testing API endpoints)

---

## 2. Installing Dependencies

### 2.1 Install Docker

1. Update the system:

   ```bash
   sudo apt update && sudo apt upgrade -y
   ```

2. Install dependencies:

   ```bash
   sudo apt install -y ca-certificates curl gnupg
   ```

3. Add Docker’s official GPG key:

   ```bash
   sudo install -m 0755 -d /etc/apt/keyrings
   curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo tee /etc/apt/keyrings/docker.asc > /dev/null
   sudo chmod a+r /etc/apt/keyrings/docker.asc
   ```

4. Add the Docker repository:

   ```bash
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
   ```

5. Install Docker:

   ```bash
   sudo apt update
   sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   ```

6. Verify Docker installation:
   ```bash
   docker --version
   ```

### 2.2 Install Docker Compose

If Docker Compose is missing, install it manually:

1. Download Docker Compose:

   ```bash
   sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
   ```

2. Apply executable permissions:

   ```bash
   sudo chmod +x /usr/local/bin/docker-compose
   ```

3. Verify installation:
   ```bash
   docker-compose --version
   ```

### 2.3 Install Node.js and npm

1. Install Node.js (LTS version recommended):

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
   sudo apt install -y nodejs
   ```

2. Verify installation:
   ```bash
   node -v
   npm -v
   ```

---

## 3. Setting Up the Zoom Bot

### 3.1 Clone the Repository

If you have your bot in a GitHub repository, clone it:

```bash
git clone https://github.com/your-repo/zoom-bot.git
cd zoom-bot
```

### 3.2 Project Structure

Ensure the project directory contains the following essential files:

```
/zoom-bot
│── docker-compose.yml      # Docker Compose file for container setup
│── Dockerfile              # Dockerfile for building the container
│── config.toml             # Configuration file for the bot
│── webserver.js            # API server to control the bot
│── package.json            # Node.js dependencies
│── entry.sh                # Startup script for the bot
```

---

## 4. Running the Zoom Bot

### 4.1 Update the Configuration File

Edit `config.toml` to include your Zoom credentials:

```toml
client-id = "H0yxVSx_R5eopUR9opmZLw"
display-name = "My Zoom Bot"
client-secret = "7wmqkKZobtJnmzCLRCtVNI6yxAbto0Ru"
join-url = "https://us02web.zoom.us/j/123456789"
meeting-id = ""
password = ""

[RawAudio]
file = "meeting-audio.pcm"
```

### 4.2 Build and Start the Docker Container

Run the following command inside the project directory:

```bash
docker-compose up --build -d
```

- `--build`: Ensures the image is rebuilt with any changes.
- `-d`: Runs the container in detached mode (background).

Check if the container is running:

```bash
docker ps
```

To stop the bot:

```bash
docker-compose down
```

---

## 5. Running the Web Server

### 5.1 Install Node.js Dependencies

Inside the `zoom-bot` directory, install dependencies:

```bash
npm install
```

### 5.2 Start the Web Server

Run:

```bash
node webserver.js
```

The server will start on **http://localhost:3000**.

---

## 6. Testing the Setup

### 6.1 Check Running Containers

Ensure the bot is running:

```bash
docker ps
```

### 6.2 Check the Web Server

Run:

```bash
curl http://localhost:3000/config
```

This should return the current bot configuration.

### 6.3 Update the Bot Configuration

Use a tool like `curl` or Postman to send a request:

```bash
curl -X POST http://localhost:3000/config -H "Content-Type: application/json" -d '{
  "display_name": "Updated Bot Name",
  "join_url": "https://example.zoom.us/j/987654321"
}'
```

Verify the `config.toml` file is updated.

### 6.4 Restart the Bot After Updating Config

If configuration changes require a restart, run:

```bash
docker-compose down && docker-compose up -d
```

---

## 7. Debugging Common Issues

| **Issue**                           | **Solution**                                                         |
| ----------------------------------- | -------------------------------------------------------------------- |
| `docker-compose: command not found` | Run `sudo apt install docker-compose`                                |
| `Error: no such service zoom-bot`   | Ensure the service name in `docker-compose.yml` is correct           |
| `config.toml not found`             | Verify the file exists in the correct directory                      |
| `port already in use`               | Stop any processes using the port (`sudo lsof -i :3000`) and restart |

---

## 8. Next Steps

### If Everything Works

- 🎯 **You now have a fully working Zoom bot** that can be controlled via a web server!
- ✅ The next step would be to **transition to multiple instances** or **migrate to Kubernetes**.

### If There Are Issues

- ❌ If any step fails, check the logs:
  ```bash
  docker logs <container_id>
  ```
- 📢 Share error messages with me, and I’ll help troubleshoot.

---
