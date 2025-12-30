const net = require('net');
const WebSocket = require('ws');

const IP = process.argv[2];
const PORT = parseInt(process.argv[3], 10);

if (!IP || !PORT) {
  console.error(JSON.stringify({ tipo: 'error', mensaje: 'IP y puerto son requeridos' }));
  process.exit(1);
}

let client = null;
let ws = null;
let reconnectTimer = null;

function conectarWebSocket() {
  ws = new WebSocket('ws://localhost:8080');

  ws.on('open', () => {
    // Mantener stdout sólo para JSON; logs de control a stderr
    console.error('WebSocket hacia servidor abierto');
  });

  ws.on('close', () => {
    console.error('WebSocket desconectado, intentando reconectar...');
    setTimeout(conectarWebSocket, 5000);
  });

  ws.on('error', (err) => {
    console.error('Error en websocket:', err.message);
  });
}

function enviarWS(obj) {
  try {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  } catch (e) {
    // noop
  }
}

function esLineaPrefijada(linea) {
  return (
    linea.startsWith('Gross') ||
    linea.startsWith('Tare') ||
    linea.startsWith('Net')
  );
}

function esSoloNumero(linea) {
  return /^-?\d+(?:[.,]\d+)?$/.test(linea);
}

function normalizarNumero(linea) {
  const txt = linea.replace(/,/g, '.');
  const n = parseFloat(txt);
  if (!isNaN(n)) return n.toFixed(2); // asegurar 2 decimales
  return null;
}

function procesarLinea(lineaCruda) {
  const linea = String(lineaCruda || '').trim();
  if (linea.length === 0) return;

  let mensaje = linea;
  // Si ya viene con prefijo Gross/Tare/Net, reenviar tal cual
  if (esLineaPrefijada(linea)) {
    const obj = { tipo: 'peso', mensaje };
    console.log(JSON.stringify(obj));
    enviarWS(obj);
    return;
  }

  // Si es sólo número (modo Print), transformarlo a "Net <valor> kg"
  if (esSoloNumero(linea)) {
    const norm = normalizarNumero(linea);
    if (norm !== null) {
      mensaje = `Net ${norm} kg`;
      const obj = { tipo: 'peso', mensaje };
      console.log(JSON.stringify(obj));
      enviarWS(obj);
      return;
    }
  }

  // Cualquier otra línea la enviamos como está para diagnóstico
  const obj = { tipo: 'peso', mensaje };
  console.log(JSON.stringify(obj));
  enviarWS(obj);
}

function conectarBalanza() {
  client = new net.Socket();
  client.setEncoding('utf8');

  client.connect(PORT, IP, () => {
    const msg = { tipo: 'conexion', mensaje: `Balanza conectada ${IP}:${PORT}` };
    console.log(JSON.stringify(msg));
    enviarWS(msg);
  });

  client.on('data', (buffer) => {
    const raw = buffer.toString();
    raw.split(/\r?\n/).forEach((linea) => {
      procesarLinea(linea);
    });
  });

  client.on('error', (err) => {
    const msg = { tipo: 'error', mensaje: `Error de conexion de la balanza: ${err.message}` };
    console.error(JSON.stringify(msg));
    enviarWS(msg);
    scheduleReconnect();
  });

  client.on('close', () => {
    const msg = { tipo: 'desconexion', mensaje: 'Balanza desconectada' };
    console.log(JSON.stringify(msg));
    enviarWS(msg);
    scheduleReconnect();
  });
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    try { client && client.destroy && client.destroy(); } catch {}
    conectarBalanza();
  }, 5000);
}

// Iniciar ambos canales
conectarWebSocket();
conectarBalanza();
