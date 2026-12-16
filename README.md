# Diario de comidas

PWA para llevar el registro de comidas, ejercicio y estrés que pide la nutricionista.
Funciona sin conexión y guarda todo en el móvil; la sincronización entre dispositivos es
opcional y **zero-knowledge**: el servidor solo almacena datos cifrados en el dispositivo
y nunca conoce la contraseña.

- Comidas configurables (nombre, hora, aviso) con descripción y foto opcional.
- Registro del día: gimnasio, ejercicio, estrés y carga de trabajo (1–5), notas.
- Indicador de progreso, historial mensual e informe PDF para compartir con la nutricionista.
- Recordatorios por comida y resumen al final del día (Web Push).
- Copia de seguridad local cifrada con contraseña.

El diseño completo y las decisiones están en [PLAN.md](PLAN.md).

## Estructura

```
apps/web/         PWA (Vite + React + Tailwind, IndexedDB con Dexie, service worker propio)
apps/server/      API de sincronización y avisos (Bun + Hono + SQLite)
packages/crypto/  Cifrado: Argon2id, HKDF, AES-256-GCM, claves de recuperación
packages/shared/  Modelo de datos, fechas, progreso y protocolo HTTP
e2e/              Tests de extremo a extremo (Playwright, móvil emulado)
deploy/           Caddyfile, despliegue tras un proxy común (deploy/proxy/) y prueba en local
```

## Desarrollo

Requisitos: [Bun](https://bun.sh) 1.4 o superior.

```sh
bun install
bun run dev:server   # API en http://localhost:8787 (BD en apps/server/data/)
bun run dev          # app en http://localhost:5180 (redirige /api al servidor)
```

El service worker solo existe en la versión compilada:

```sh
bun run --filter @diet/web build
bun run --filter @diet/web preview   # http://localhost:5181, con las cabeceras de producción
```

### Comprobaciones

```sh
bun run lint        # Biome
bun run typecheck
bun run test        # unitarios (Vitest en la web, bun test en el resto)
bun run e2e         # Playwright; la primera vez: bunx playwright install chromium
```

Los iconos se generan a partir de `apps/web/public/logo.svg` con
`bun run --filter @diet/web icons`.

## Despliegue

Hace falta un servidor con Docker y un dominio apuntando a él (HTTPS es obligatorio para
la PWA y los avisos).

```sh
cp .env.example .env    # SITE_ADDRESS, VAPID_SUBJECT y QUOTA_MB
docker compose up -d --build
```

- **web** (Caddy): sirve la PWA, obtiene el certificado HTTPS y añade las cabeceras de
  seguridad (CSP estricta, entre otras). Redirige `/api` al servidor.
- **server** (Bun): API y programador de avisos. Los datos van en el volumen `diet-data`
  (`/data/diet.sqlite`); haz copia de ese volumen. Las claves VAPID se generan la primera
  vez y se guardan en la misma base de datos.

Para probar el despliegue en local por HTTP en `http://localhost:8088`:

```sh
docker compose --env-file deploy/local.env -f docker-compose.yml -f deploy/compose.local.yml up --build
```

### Detrás de un proxy común

Si en el servidor hay más apps, lo recomendable es un único Caddy para todas: el
único que abre los puertos 80 y 443 y gestiona los certificados, con un fichero
por app. En `deploy/proxy/` hay un ejemplo listo para copiar a otra carpeta del
servidor (por ejemplo `~/proxy/`).

1. Red compartida, una sola vez: `docker network create proxy`.
2. En el `.env` de esta app:

   ```sh
   COMPOSE_FILE=docker-compose.yml:deploy/compose.proxy.yml
   SITE_ADDRESS=:80
   PROXY_NETWORK=proxy   # nombre de la red del proxy común (por defecto, proxy)
   ```

   Así `docker compose up -d --build` no publica puertos: la app se une a la red
   `proxy` como `diario-web` y sirve HTTP. Las cabeceras de seguridad las sigue
   poniendo su propio Caddy, y la IP real del cliente se toma del proxy común
   (`TRUSTED_PROXIES`), necesaria para el límite de intentos.
3. En el proxy común, `sites/diario.caddy` con tu dominio (ver el ejemplo) y
   `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`.

Si hay varias apps, mejor una red por app (`edge-<app>`) a la que solo se unan el
proxy y los servicios públicos de esa app: así ninguna app ve los servicios
internos de las demás, y los nombres de servicio no chocan entre apps.

### Variables del servidor

| Variable         | Por defecto              | Uso                                                    |
| ---------------- | ------------------------ | ------------------------------------------------------ |
| `PORT`           | `8787`                   | Puerto HTTP                                            |
| `DB_PATH`        | `./data/diet.sqlite`     | Base de datos SQLite (`:memory:` para pruebas)         |
| `QUOTA_MB`       | `1024`                   | Espacio máximo por cuenta                              |
| `SHARE_QUOTA_MB` | `2048`                   | Espacio total para los enlaces compartidos             |
| `VAPID_SUBJECT`  | `mailto:admin@localhost` | Contacto para los servicios push (Apple lo exige real) |
| `TRUST_PROXY`    | —                        | `1` detrás de un proxy: IP real desde X-Forwarded-For  |

## Modelo de seguridad

- **En el dispositivo** los datos se guardan en IndexedDB. Las claves de cifrado se guardan
  como `CryptoKey` no exportables para no pedir la contraseña cada vez; protege el móvil
  con bloqueo de pantalla.
- **Contraseña →** Argon2id (64 MiB, 3 pasadas) → clave maestra → HKDF: `authKey` (lo único
  que va al servidor, que guarda su SHA-256) y la KEK, que nunca sale del dispositivo.
- **Datos →** AES-256-GCM con una clave aleatoria (DEK) envuelta con la KEK y con la clave de
  recuperación. Cada registro va atado a un identificador opaco (HMAC) y rellenado con Padmé:
  el servidor no ve contenidos, tipos, fechas ni tamaños exactos.
- **Clave de recuperación:** se muestra una vez al crear la cuenta. Sin ella y sin la
  contraseña, los datos del servidor no se pueden recuperar (por diseño).
- **Avisos:** cada dispositivo se registra aparte de la cuenta; el servidor solo conoce
  claves aleatorias y horas. El texto del aviso se compone en el móvil.
- **Enlaces para compartir:** la copia se cifra en el dispositivo (AES-256-GCM) con una clave
  aleatoria que va solo en el fragmento `#` del enlace, que el navegador nunca envía. El
  servidor guarda bytes opacos hasta que caducan (1, 7 o 30 días) o se revocan.
- **Lo que sí ve el servidor:** el nombre de usuario, cuántos registros hay y su tamaño
  aproximado, cuándo se sincroniza, las horas de los avisos, y el tamaño y la caducidad de
  los enlaces compartidos.
