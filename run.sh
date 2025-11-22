#!/bin/bash

echo "🚀 Starting GST Calculator + AI Chatbot project..."

# Check Node
if ! command -v node &> /dev/null; then
    echo "❌ Node.js not installed!"
    exit 1
fi

# Kill old server if running
PORT=3000
PID=$(lsof -t -i:$PORT)

if [ ! -z "$PID" ]; then
    echo "⚠ Killing old server process on port $PORT (PID $PID)"
    kill -9 $PID
fi

# Start server.js
echo "▶ Launching server.js ..."
node server.js &

sleep 2  # wait for backend to start

# Open browser
echo "🌐 Opening GST Calculator in browser..."
xdg-open "http://127.0.0.1:3000/"

echo "✅ Project started successfully!"