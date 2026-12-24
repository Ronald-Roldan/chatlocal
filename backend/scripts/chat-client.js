import readline from 'node:readline';
import WebSocket from 'ws';

const [email, recipientEmail] = process.argv.slice(2);
const password = process.env.CHAT_PASSWORD ?? 'Prueba123456';
const api = process.env.CHAT_API ?? 'http://127.0.0.1:3000';

if (!email || !recipientEmail) {
  console.error('Uso: node scripts/chat-client.js <tu-correo> <correo-destinatario>');
  process.exit(1);
}

const loginResponse = await fetch(`${api}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
const login = await loginResponse.json();
if (!loginResponse.ok) {
  console.error(`No se pudo iniciar sesión (${loginResponse.status}):`, login);
  process.exit(1);
}

const wsUrl = api.replace(/^http/, 'ws') + '/ws/chat';
const socket = new WebSocket(wsUrl, { headers: { Authorization: `Bearer ${login.accessToken}` } });
const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });

socket.on('open', () => {
  console.log(`Conectado como ${email}. Escribe un mensaje para ${recipientEmail}.`);
});

socket.on('message', (raw) => {
  const event = JSON.parse(raw.toString());
  if (event.type === 'connected') console.log('En línea');
  if (event.type === 'typing') console.log(event.isTyping ? 'Está escribiendo…' : 'Dejó de escribir');
  if (event.type === 'message') {
    const message = event.message;
    if (message.senderId !== login.user.id) {
      console.log(`${new Date(message.sentAt).toLocaleTimeString()} — ${message.body}`);
      socket.send(JSON.stringify({ type: 'read', messageId: message.id }));
    }
  }
  if (event.type === 'message_status') {
    console.log(`✓ mensaje ${event.message.status}`);
  }
  if (event.type === 'error') console.error('Chat:', event.message);
});

socket.on('close', () => {
  console.log('Desconectado');
  prompt.close();
});
socket.on('error', (error) => console.error('WebSocket:', error.message));

prompt.on('line', (body) => {
  const text = body.trim();
  if (!text || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'typing', to: recipientEmail, isTyping: true }));
  socket.send(JSON.stringify({ type: 'message', to: recipientEmail, body: text }));
  socket.send(JSON.stringify({ type: 'typing', to: recipientEmail, isTyping: false }));
});
