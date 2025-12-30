# archivos-balanza-server

Copia local (sin depender de `d1-front`) del servidor unificado de balanza, para ejecutarlo con Node/PM2 y que el frontend consuma:

- HTTP: `http://localhost:3000`
- WebSocket: `ws://localhost:8080`

## Ejecutar (Node)

```powershell
cd archivos-balanza-server
npm install
npm start
```

## Ejecutar (PM2)

```powershell
cd archivos-balanza-server
npm install
pm2 start ecosystem.config.cjs
pm2 logs balanza-unificado
```

## Endpoints

- `POST /iniciar-balanza` body: `{ "ip": "x.x.x.x", "puerto": 1001 }`
- `GET /detener-balanza`

El frontend debe usar:

- `VITE_SCALE_API_URL=http://localhost:3000`
- `VITE_SCALE_WS_URL=ws://localhost:8080`
