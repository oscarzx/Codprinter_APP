const express = require('express');
const cors = require('cors');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const path = require('path');
const readline = require('readline');

const app = express();
const PORT = 3000;     // HTTP API
const WS_PORT = 8080;  // WebSocket broadcast

app.use(cors({
  origin: '*',
  methods: 'GET,POST,PUT,DELETE',
  allowedHeaders: 'Content-Type,Authorization',
}));
app.use(express.json());

let clientProcess = null; // Proceso de client-unificado.js (balanza)
const wss = new WebSocket.Server({ port: WS_PORT });

wss.on('connection', (ws) => {
  console.log('Cliente WebSocket conectado');
  ws.on('close', () => {
    console.log('Cliente WebSocket desconectado');
  });
});

function broadcastPeso(mensaje) {
  // mensaje es un objeto { tipo, mensaje }
  const payload = JSON.stringify(mensaje);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

function iniciarBalanza(ip, puerto, res) {
  if (!ip || !puerto) {
    return res.status(400).json({ message: 'IP y puerto son requeridos' });
  }

  // Si ya hay proceso corriendo, lo detenemos
  if (clientProcess) {
    try { clientProcess.kill(); } catch {}
    clientProcess = null;
  }

  console.log(`Iniciando client-unificado.js con IP: ${ip}, Puerto: ${puerto}`);

  const clientPath = path.join(__dirname, 'client-unificado.js');
  clientProcess = spawn(process.execPath, [clientPath, ip, String(puerto)], {
    cwd: __dirname,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Procesar stdout línea a línea para parsear JSON seguro
  const rl = readline.createInterface({ input: clientProcess.stdout });
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      broadcastPeso(msg);
    } catch (err) {
      console.error('Salida no-JSON de client-unificado.js:', line);
    }
  });

  clientProcess.stderr.on('data', (data) => {
    const text = data.toString().trim();
    // Puede venir JSON o texto simple
    try {
      const msg = JSON.parse(text);
      broadcastPeso(msg);
    } catch {
      console.error('Error en client-unificado.js:', text);
    }
  });

  clientProcess.on('close', (code) => {
    console.log(`client-unificado.js terminó con código ${code}`);
    clientProcess = null;
    broadcastPeso({ tipo: 'desconexion', mensaje: 'Proceso de balanza detenido' });
  });

  clientProcess.on('error', (err) => {
    console.error(`Error al ejecutar client-unificado.js: ${err.message}`);
  });

  res.json({ message: 'Balanza iniciada correctamente' });
}

// Compatibilidad: aceptar POST con JSON { ip, puerto }
app.post('/iniciar-balanza', (req, res) => {
  const { ip, puerto } = req.body || {};
  iniciarBalanza(ip, puerto, res);
});

// Compatibilidad: aceptar GET con query ?ip=...&puerto=...
app.get('/iniciar-balanza', (req, res) => {
  const { ip, puerto } = req.query || {};
  iniciarBalanza(ip, puerto, res);
});

app.get('/detener-balanza', (req, res) => {
  if (clientProcess) {
    console.log('Deteniendo proceso de client-unificado.js');
    try { clientProcess.kill(); } catch {}
    clientProcess = null;
    broadcastPeso({ tipo: 'desconexion', mensaje: 'Balanza detenida' });
    return res.json({ message: 'Balanza detenida correctamente' });
  }
  res.json({ message: 'No hay ningún proceso en ejecución' });
});

app.listen(PORT, () => {
  console.log(`Servidor unificado corriendo en http://localhost:${PORT}`);
});
