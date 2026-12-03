// Dev/demo client for the WebSocket chat server.
// Protocol:
//   join: { type: "join", roomId }
//   chat: { type: "chat", roomId, senderId, senderName, content }

const ws = new WebSocket("ws://localhost:54321");

const demoUser = {
  roomId: "1",
  senderId: "user_123",
  senderName: "Alice",
};

ws.onopen = () => {
  console.log("Connected to chat server");
  ws.send(JSON.stringify({
    type: "join",
    roomId: demoUser.roomId,
  }));
};

ws.onmessage = (event) => {
  try {
    const data = JSON.parse(event.data);

    switch (data.type) {
      case "joined":
        console.log(`Joined room ${data.roomId}`);
        break;
      case "chat":
        console.log(`[${data.roomId}] ${data.senderName}: ${data.content}`);
        break;
      case "error":
        console.error(`Server error: ${data.error}`);
        break;
      default:
        console.log("Received:", data);
    }
  } catch (err) {
    console.error("Invalid message from server:", err);
  }
};

ws.onerror = (err) => {
  console.error("WebSocket error:", err);
};

export function sendMessage(content) {
  if (ws.readyState !== WebSocket.OPEN) {
    throw new Error("WebSocket is not connected");
  }

  ws.send(JSON.stringify({
    type: "chat",
    roomId: demoUser.roomId,
    senderId: demoUser.senderId,
    senderName: demoUser.senderName,
    content,
  }));
}
