import { WebSocketServer } from 'ws';
import { createServer as createHttpServer } from 'http';
import jwt from 'jsonwebtoken';
import Redis from 'ioredis';

const PORT = Number(process.env.PORT) || 8080;
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

// Create Redis clients - one for publishing, one for subscribing
const redisPublisher = new Redis(REDIS_URL);
const redisSubscriber = new Redis(REDIS_URL);

const httpServer = createHttpServer();

httpServer.on('error', (err: any) => {
    console.error('HTTP server error:', err);
    if (err && err.code === 'EADDRINUSE') {
        console.error(`Port ${PORT} already in use.`);
    }
});

httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`WebSocket server is running on port ${PORT}`);
});

process.on('SIGINT', () => {
    console.log('Shutting down ws-backend');
    try { wss.close(); } catch { }
    try { httpServer.close(); } catch { }
    try { redisPublisher.quit(); } catch { }
    try { redisSubscriber.quit(); } catch { }
    process.exit(0);
});

process.on('SIGTERM', () => process.emit('SIGINT'));


const wss = new WebSocketServer({ server: httpServer });
wss.on('error', (err) => {
    console.error('WebSocketServer error:', err);
});

interface User {
    userId: string;
    connectionId: string; // Unique identifier for each WebSocket connection
    rooms: string[];
    ws: any;
}

const users: User[] = [];

// Subscribe to Redis channels
redisSubscriber.on('message', (channel, message) => {
    try {
        const data = JSON.parse(message);

        // Handle different message types from Redis
        if (channel === 'drawing:shapes') {
            broadcastShapeFromRedis(data);
        } else if (channel === 'drawing:clear') {
            broadcastClearFromRedis(data);
        } else if (channel === 'drawing:chat') {
            broadcastChatFromRedis(data);
        } else if (channel === 'drawing:participants') {
            broadcastParticipantUpdateFromRedis(data);
        }
    } catch (error) {
        console.error('Error processing Redis message:', error);
    }
});

// Subscribe to channels
redisSubscriber.subscribe('drawing:shapes', 'drawing:clear', 'drawing:chat', 'drawing:participants');

console.log('Redis Pub/Sub initialized');

// Broadcast shape received from Redis to local WebSocket clients
function broadcastShapeFromRedis(data: any) {
    const { roomId, shape, action, userId, timestamp } = data;

    const usersInRoom = users.filter(user => user.rooms.includes(roomId));

    usersInRoom.forEach(user => {
        try {
            user.ws.send(JSON.stringify({
                type: "shape",
                action: action,
                shape: shape,
                roomId,
                userId,
                timestamp
            }));
        } catch (error) {
            console.error(`Failed to send shape to user ${user.userId}:`, error);
        }
    });
}

// Broadcast clear received from Redis to local WebSocket clients
function broadcastClearFromRedis(data: any) {
    const { roomId, userId, timestamp } = data;

    const usersInRoom = users.filter(user => user.rooms.includes(roomId));

    usersInRoom.forEach(user => {
        try {
            user.ws.send(JSON.stringify({
                type: "clear",
                roomId,
                userId,
                timestamp
            }));
        } catch (error) {
            console.error(`Failed to send clear to user ${user.userId}:`, error);
        }
    });
}

// Broadcast chat received from Redis to local WebSocket clients
function broadcastChatFromRedis(data: any) {
    const { roomId, message, userId } = data;

    const usersInRoom = users.filter(user => user.rooms.includes(roomId));

    usersInRoom.forEach(user => {
        try {
            user.ws.send(JSON.stringify({
                type: "chat",
                message: message,
                roomId,
                userId
            }));
        } catch (error) {
            console.error(`Failed to send chat to user ${user.userId}:`, error);
        }
    });
}

// Broadcast participant update from Redis to local WebSocket clients
function broadcastParticipantUpdateFromRedis(data: any) {
    const { roomId, participantCount, participants } = data;

    const usersInRoom = users.filter(user => user.rooms.includes(roomId));

    usersInRoom.forEach(user => {
        try {
            user.ws.send(JSON.stringify({
                type: "participantUpdate",
                roomId,
                participantCount,
                participants
            }));
        } catch (error) {
            console.error(`Failed to send participant update to user ${user.userId}:`, error);
        }
    });
}

function checkUser(token: string | null): string | null {
    if (!token) {
        return `anonymous_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    // If token starts with "anonymous_", it's a session ID, use it directly
    if (token.startsWith('anonymous_')) {
        return token;
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || "fallback-secret") as any;
        return decoded.userId;
    } catch (error) {
        return token.startsWith('anonymous_') ? token : `anonymous_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }
}

wss.on('connection', function connection(ws, req) {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    const token = url.searchParams.get('token');
    const userId = checkUser(token);

    if (userId == null) {
        ws.close(1008, "Unauthorized");
        return;
    }

    // Check if this user already has connections and copy their rooms
    const existingUser = users.find(u => u.userId === userId);
    const userRooms = existingUser ? [...existingUser.rooms] : [];

    // Generate unique connection ID
    const connectionId = `${userId}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    users.push({
        userId,
        connectionId,
        rooms: userRooms,
        ws
    });

    console.log(`User ${userId} (${connectionId}) connected. Total users: ${users.length}. Joined rooms: [${userRooms.join(', ')}]`);

    ws.on('message', async function message(data) {
        let parsedData;
        try {
            if (typeof data !== "string") {
                parsedData = JSON.parse(data.toString());
            } else {
                parsedData = JSON.parse(data);
            }
        } catch (error) {
            return;
        }

        if (parsedData.type === "joinRoom") {
            const user = users.find(x => x.ws === ws);
            if (user) {
                const roomId = parsedData.roomId || parsedData.room;
                if (roomId) {
                    const roomIdString = String(roomId);
                    if (!user.rooms.includes(roomIdString)) {
                        user.rooms.push(roomIdString);
                    }
                    console.log(`User ${user.userId} joined room: ${roomId}. User rooms: [${user.rooms.join(', ')}]`);

                    // Get all users in room across ALL instances via Redis
                    const usersInRoom = users.filter(u => u.rooms.includes(roomIdString));
                    const participantCount = usersInRoom.length;

                    // Publish participant update to Redis
                    await redisPublisher.publish('drawing:participants', JSON.stringify({
                        roomId: roomIdString,
                        participantCount,
                        participants: usersInRoom.map(u => ({
                            userId: u.userId,
                            connectionId: u.connectionId
                        }))
                    }));

                    console.log(`Published participant count (${participantCount}) to Redis for room ${roomIdString}`);
                } else {
                    console.log(`Invalid joinRoom message: missing roomId/room`);
                }
            } else {
                console.log(`User not found for joinRoom`);
            }
        }

        if (parsedData.type === "leaveRoom") {
            const user = users.find(x => x.ws === ws);
            if (user) {
                const roomId = parsedData.roomId || parsedData.room;
                const roomIdString = String(roomId);
                user.rooms = user.rooms.filter(x => x !== roomIdString);

                console.log(`User ${user.userId} left room: ${roomId}. User rooms: [${user.rooms.join(', ')}]`);

                // Get remaining users and publish participant update
                const usersInRoom = users.filter(u => u.rooms.includes(roomIdString));
                const participantCount = usersInRoom.length;

                await redisPublisher.publish('drawing:participants', JSON.stringify({
                    roomId: roomIdString,
                    participantCount,
                    participants: usersInRoom.map(u => ({
                        userId: u.userId,
                        connectionId: u.connectionId
                    }))
                }));

                console.log(`Published participant count (${participantCount}) to Redis after user left room ${roomIdString}`);
            }
        }

        if (parsedData.type === "shape") {
            const roomId = String(parsedData.roomId);
            const shape = parsedData.shape;
            const action = parsedData.action;

            // Find the current user (the one sending the shape)
            const currentUser = users.find(x => x.ws === ws);
            if (!currentUser) {
                console.log(`User not found for shape message`);
                return;
            }

            console.log(`Shape ${action} from user ${userId} in room ${roomId}: ${shape.type} (${shape.id})`);

            // Check if the current user is in the room
            if (!currentUser.rooms.includes(roomId)) {
                console.log(`User ${userId} is not in room ${roomId}. User rooms: [${currentUser.rooms.join(', ')}]`);
                return;
            }

            // Publish to Redis instead of broadcasting locally
            await redisPublisher.publish('drawing:shapes', JSON.stringify({
                roomId,
                shape,
                action,
                userId,
                timestamp: parsedData.timestamp
            }));

            console.log(`Published shape to Redis for room ${roomId}`);
        }

        if (parsedData.type === "clear") {
            const roomId = String(parsedData.roomId);

            // Find the current user (the one sending the clear command)
            const currentUser = users.find(x => x.ws === ws);
            if (!currentUser) {
                console.log(`User not found for clear message`);
                return;
            }

            console.log(`Clear canvas from user ${userId} in room ${roomId}`);

            // Check if the current user is in the room
            if (!currentUser.rooms.includes(roomId)) {
                console.log(`User ${userId} is not in room ${roomId}. User rooms: [${currentUser.rooms.join(', ')}]`);
                return;
            }

            // Publish to Redis instead of broadcasting locally
            await redisPublisher.publish('drawing:clear', JSON.stringify({
                roomId,
                userId,
                timestamp: parsedData.timestamp
            }));

            console.log(`Published clear to Redis for room ${roomId}`);
        }

        if (parsedData.type === "chat") {
            const roomId = String(parsedData.roomId);
            const message = parsedData.message;

            // Find the current user (the one sending the message)
            const currentUser = users.find(x => x.ws === ws);
            if (!currentUser) {
                console.log(`User not found for chat message`);
                return;
            }

            console.log(`Chat message from user ${userId} in room ${roomId}: "${message}"`);

            if (!currentUser.rooms.includes(roomId)) {
                console.log(`User ${userId} is not in room ${roomId}. User rooms: [${currentUser.rooms.join(', ')}]`);
                return;
            }

            // Publish to Redis instead of broadcasting locally
            await redisPublisher.publish('drawing:chat', JSON.stringify({
                roomId,
                message,
                userId
            }));

            console.log(`Published chat to Redis for room ${roomId}`);
        }
    });

    ws.on('close', async function close() {
        const userIndex = users.findIndex(x => x.ws === ws);
        if (userIndex !== -1) {
            const user = users[userIndex];
            if (user) {
                console.log(`User ${user.userId}(${user.connectionId}) disconnected. Total users: ${users.length - 1}`);

                const userRooms = [...user.rooms];
                users.splice(userIndex, 1);

                // Update participant count for each room
                for (const roomId of userRooms) {
                    const usersInRoom = users.filter(u => u.rooms.includes(roomId));
                    const participantCount = usersInRoom.length;

                    await redisPublisher.publish('drawing:participants', JSON.stringify({
                        roomId,
                        participantCount,
                        participants: usersInRoom.map(u => ({
                            userId: u.userId,
                            connectionId: u.connectionId
                        }))
                    }));

                    console.log(`Published participant count (${participantCount}) to Redis after user disconnected from room ${roomId}`);
                }
            } else {
                users.splice(userIndex, 1);
            }
        }
    });
});

console.log(`WebSocket server is running on port ${PORT}`);

