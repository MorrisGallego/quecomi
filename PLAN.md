# Diet Tracker: plan de construcción

PWA móvil, offline-first, para registrar comidas (descripción + foto opcional), ejercicio y nivel de estrés/trabajo, con sincronización opcional cifrada de extremo a extremo con un servidor zero-knowledge.

---

## 1. Requisitos

### Funcionales

- **Comidas configurables**: número, nombre y hora de cada comida (p. ej. Desayuno 08:00, Media mañana 11:00, Comida 14:00, Merienda 17:30, Cena 21:00). Se pueden añadir, quitar y reordenar.
- **Registro de cada comida**: descripción de texto + foto opcional (cámara o galería). Se puede editar y borrar.
- **Indicador de progreso**: "3/5 comidas registradas" en la pantalla del día y puntos de color en el historial.
- **Registro diario**:
  - Ejercicio: texto libre + interruptor de "fui al gimnasio" + minutos (opcional).
  - Estrés y carga de trabajo: escala de 1 a 5.
  - Notas libres (opcional).
- **Recordatorios**:
  - Interruptor por comida (aviso a su hora, o X min después si no está registrada).
  - Resumen global al final del día ("Te faltan 2 comidas por registrar") con hora configurable.
  - Interruptor maestro.
- **Exportar para la nutricionista**: informe de un rango de fechas (semana o mes) con fotos, en PDF/HTML imprimible, que se pueda compartir con la Web Share API.

### No funcionales

- Pensada para móvil; en escritorio solo tiene que ser usable.
- Funciona al 100 % sin conexión y sin cuenta.
- La sincronización es opcional (opt-in).
- El servidor nunca ve el contenido en claro ni la contraseña de cifrado.

---

## 2. Stack propuesto

| Capa                 | Elección                                                       | Motivo                                                               |
| -------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------- |
| Frontend             | **Vite + React + TypeScript**                                  | Ecosistema maduro y buen soporte PWA                                 |
| UI                   | Tailwind CSS + componentes propios                             | Ligero, mobile-first                                                 |
| PWA                  | `vite-plugin-pwa` (Workbox)                                    | Precache, actualizaciones, manifest                                  |
| Almacenamiento local | **IndexedDB vía Dexie**                                        | Guarda blobs (fotos), índices y consultas reactivas (`useLiveQuery`) |
| Criptografía         | **WebCrypto** (AES-256-GCM, HKDF) + **Argon2id** (`hash-wasm`) | Nativo y auditado; Argon2id para derivar claves de la contraseña     |
| Runtime / gestor     | **Bun** (workspaces)                                           | Instalación rápida, tests y servidor sin dependencias nativas        |
| Servidor             | **Bun + Hono** + **SQLite** (`bun:sqlite`)                     | Simple y autoalojable; un único binario/contenedor                   |
| Fotos en servidor    | Disco local (o un bucket compatible con S3)                    | Blobs cifrados opacos                                                |
| Push                 | Web Push (VAPID) con `web-push`                                | Única forma fiable de notificar con la app cerrada                   |
| Tests                | Vitest (web), `bun test` (server/shared) + Playwright          | Unitarios (cripto, sync) y E2E móvil                                 |
| Lint / formato       | Biome                                                          | Una sola herramienta, rápida                                         |
| Router (cliente)     | React Router (modo librería) o TanStack Router, en fase 1      | Botón atrás y enlaces a días; sin framework de servidor              |
| Despliegue           | Docker + Caddy (HTTPS automático)                              | HTTPS es obligatorio para PWA y push                                 |

Estructura de monorepo:

```
diet-tracker/
  apps/web/        # PWA
  apps/server/     # API de sincronización + push
  packages/shared/ # tipos, esquemas (zod), protocolo de sync
```

---

## 3. Modelo de datos (cliente)

```ts
MealSlot     { id, name, time: "HH:mm", order, reminderEnabled, archived }
MealEntry    { id, date: "YYYY-MM-DD", slotId, description, photoId?, createdAt, updatedAt, deleted }
Photo        { id, blob (WebP ~1600px), thumb (WebP ~320px), updatedAt, deleted }
DayLog       { date, gym: bool, exercise: string, exerciseMinutes?, stress: 1-5, workload: 1-5, notes, updatedAt }
Settings     { remindersEnabled, endOfDayReminder: { enabled, time }, reminderDelayMin, timezone }
SyncState    { lastServerRev, dirty ids, deviceId }
```

- Los IDs son UUIDv7: se generan en el cliente y se ordenan por tiempo.
- `MealEntry.slotId` apunta a la franja. Si se archiva una franja, sus registros antiguos se conservan.
- Las fotos se comprimen en el cliente (canvas → WebP) antes de guardarse, para no llenar el móvil.
- Se pide `navigator.storage.persist()` para que el navegador no borre los datos.

---

## 4. Diseño zero-knowledge

### Derivación de claves

```
password ──Argon2id(salt, m=64MB, t=3)──► masterKey (32 B)
masterKey ──HKDF("auth")──► authKey   → se envía al servidor (que solo guarda SHA-256(authKey))
masterKey ──HKDF("enc")───► KEK       → nunca sale del dispositivo
DEK (aleatoria, 256 bits) ── cifrada con KEK ──► wrappedDEK  → se guarda en el servidor
```

- **El servidor nunca ve la contraseña ni la masterKey.** Solo recibe `authKey`, que es independiente de la clave de cifrado.
- **Clave envolvente (DEK)**: los datos se cifran con la DEK. Cambiar la contraseña solo re-cifra la DEK, no todos los datos.
- **Clave de recuperación**: 32 bytes aleatorios mostrados una vez como 55 caracteres en Base32 de Crockford (11 grupos de 5, con 2 bytes de comprobación para detectar erratas). De ella se derivan con HKDF una KEK de recuperación, que envuelve la misma DEK, y una `recoveryAuthKey` para el servidor. Si se pierden la contraseña y esta clave, **los datos del servidor son irrecuperables** por diseño. La UI tiene que dejarlo claro.
- Salt por usuario: lo genera el cliente al registrarse y el servidor lo devuelve antes del login.

### Cifrado de registros

- Cada registro (`MealEntry`, `DayLog`, `MealSlot`, `Settings`) se serializa a JSON y se cifra con **AES-256-GCM** con un IV aleatorio de 96 bits. El ID del registro y la versión van como AAD.
- El tipo de registro también va dentro del texto cifrado. El servidor solo ve `{id, rev, size, ciphertext}`.
- Las fotos se cifran con la DEK como blobs independientes, con el contexto `blob|id|variante` como AAD (no hacen falta claves por foto: el IV aleatorio de 96 bits basta para este volumen).
- Relleno **Padmé** (registros: mínimo 256 B; fotos: mínimo 1 KiB) para filtrar solo O(log log n) bits de la longitud, con ≤12 % de sobrecoste.
- Formato del sobre: `[versión][IV 12 B][texto cifrado + etiqueta GCM]`. Implementado en `packages/crypto` (100 % de cobertura, Argon2id contrastado con la implementación nativa de Node/Bun).

### Lo que el servidor sí conoce (metadatos inevitables)

- Cuenta (identificador), número aproximado de registros y tamaños, momentos de sincronización.
- **Si se activan las notificaciones push**: la suscripción push y las horas de los recordatorios (ver §6). Es el principal compromiso del diseño.

---

## 5. Sincronización

Usuario único con varios dispositivos, así que basta un modelo sencillo de registros versionados:

- El servidor mantiene un contador `rev` global por usuario, que se incrementa con cada escritura.
- **Push**: el cliente envía los registros sucios `{id, baseRev, ciphertext}`.
- **Pull**: `GET /sync?since=<lastServerRev>` devuelve los registros cambiados.
- **Conflictos**: last-write-wins según `updatedAt` (que va dentro del texto cifrado, así que lo resuelve el cliente). Si `baseRev` no coincide, el servidor acepta igualmente y el cliente que hace pull resuelve el conflicto.
- **Borrados**: tombstones (`deleted: true`), que se purgan pasados N días.
- **Fotos**: subida y descarga perezosa aparte (`PUT/GET /blobs/:id`). Las miniaturas se sincronizan primero.
- **Disparadores**: al abrir la app, al volver online, tras cada edición (con debounce) y por Background Sync cuando esté disponible.
- La sincronización es opcional: sin cuenta, la app funciona solo en local. Al activarla se suben todos los datos existentes.

### API del servidor

```
POST /api/auth/prelogin          {username}                        → {kdf, salt}  (sal señuelo si no existe)
POST /api/auth/register          {username, authKey, recoveryAuthKey, bundle} → {token, bundle}
POST /api/auth/login             {username, authKey}               → {token, bundle}
POST /api/auth/logout
POST /api/auth/change-password   {authKey, newAuthKey, kdf, salt, wrappedDek}
POST /api/auth/recovery-bundle   {username, recoveryAuthKey}       → {bundle}
POST /api/auth/recover           {username, recoveryAuthKey, newAuthKey, kdf, salt, wrappedDek} → {token, bundle}
POST /api/account/delete         {authKey}
GET  /api/sync?since=N           → {records[{id, rev, data}], rev, more}   (páginas de 500)
POST /api/sync                   {records[{id, data}]}             → {rev}  (máx. 200)
PUT|GET|DELETE /api/blobs/:id    (fotos cifradas, máx. 4 MiB)
GET  /api/account                → {username, rev, usedBytes, quotaBytes}
POST /api/push/subscribe         (fase 7)
```

- El servidor guarda **SHA-256** de `authKey` y `recoveryAuthKey` (no Argon2id): ya son claves de 256 bits derivadas con Argon2id en el dispositivo, así que un hash rápido no facilita ataques de diccionario y evita que el login sea un vector de DoS.
- Los identificadores de registros y fotos son **HMAC(idKey, nombre local)** con una `idKey` derivada de la DEK: el servidor no ve tipos, fechas ni ids locales.
- Límite de intentos en las rutas de autenticación, sesiones con caducidad deslizante (90 días) guardadas como SHA-256 del token, cuota por cuenta y registro de peticiones sin cuerpos.

---

## 6. Notificaciones: limitación importante

Una PWA **no puede programar notificaciones locales fiables con la app cerrada**. La Notification Triggers API se abandonó y Periodic Background Sync solo existe en Chrome Android y es impredecible. Opciones:

| Opción                                           | Fiabilidad                                                               | Privacidad                                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| **A. Web Push desde el servidor** (recomendada)  | Alta: Android, e iOS ≥16.4 con la PWA instalada en la pantalla de inicio | El servidor conoce **solo las horas** de recordatorio y la zona horaria, nunca el contenido |
| B. Solo locales (app abierta o en segundo plano) | Baja                                                                     | Total                                                                                       |

Con la opción A:

- El push llega **sin contenido sensible**: un simple "ping".
- El Service Worker, al recibirlo, consulta IndexedDB y compone el texto en local ("Aún no has registrado la Merienda" o "Te faltan 2 comidas hoy"). Si la comida ya está registrada, muestra un texto suave, porque iOS y Chrome exigen mostrar algo con cada push. Para evitarlo, cuando el cliente registra una comida avisa al servidor de que **cancele el ping de esa franja hoy** (eso revela que se registró algo, pero no qué).
- Si no se usa la sincronización, se puede activar **solo** el servicio de push (sin cuenta de datos).

Implementado así (fase 7):

- Cada dispositivo se registra **aparte de la cuenta** (`POST /api/push/devices` → `deviceId` + secreto). El servidor no puede relacionar el horario con una cuenta de datos.
- El horario solo lleva **claves aleatorias y horas** (`{key, time}`), ya con el retraso aplicado, y la zona horaria. Qué comida es cada clave solo lo sabe el dispositivo.
- El programador revisa cada 30 s la hora local de cada dispositivo y envía `{key, date}` cifrado con Web Push (VAPID). Margen de 30 min para avisos atrasados; suscripciones caducadas (404/410) se borran.
- Al registrar una comida, la app envía un **descarte** de esa clave para hoy (y del resumen si el día está completo).
- El service worker (`src/sw.ts`, estrategia `injectManifest`) compone el texto con los datos locales y abre el editor de esa comida al tocar el aviso.

---

## 7. Pantallas (mobile-first)

1. **Hoy** (inicio)
   - Cabecera con la fecha y navegación ‹ › entre días, y un anillo de progreso "3/5".
   - Lista de tarjetas por franja: hora, nombre, estado (✓ / pendiente / atrasada), miniatura y descripción. Al tocar una, se abre el editor.
   - Sección "Mi día": interruptor de gimnasio, ejercicio, estrés 1–5 y trabajo 1–5 (selectores con emoji o slider), notas.
2. **Editor de comida** (hoja inferior): textarea, botón de cámara/galería, vista previa de la foto, guardar y borrar.
3. **Historial**: calendario mensual con un indicador de completitud por día y una lista semanal.
4. **Exportar**: rango de fechas → vista imprimible → PDF o compartir.
5. **Ajustes**: franjas de comida (CRUD + reordenar), recordatorios (maestro, por franja, fin de día), cuenta y sincronización (activar, cambiar contraseña, clave de recuperación, borrar cuenta), exportar/importar copia local (JSON+fotos cifrado), tema.

Navegación inferior: **Hoy · Historial · Exportar · Ajustes**.

---

## 8. Fases de construcción

| Fase                       | Entregable                                                                                                                             | Hecho cuando…                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **0. Esqueleto**           | Monorepo Bun, Vite+React+TS, Tailwind, Biome, Vitest/bun test, CI básica ✅                                                            | `bun run dev` y los tests pasan                                                                    |
| **1. Núcleo local**        | Esquema Dexie, pantalla Hoy, editor de comida con foto comprimida, registro diario ✅                                                  | Se registra un día completo sin red                                                                |
| **2. Configuración**       | CRUD de franjas, ajustes, indicador de progreso, historial y calendario ✅                                                             | Cambiar franjas se refleja en Hoy y en el historial                                                |
| **3. PWA**                 | Manifest, iconos, SW con precache, prompt de instalación, `storage.persist`, aviso de actualización ✅                                 | Instalable; funciona en modo avión; Lighthouse PWA ✓                                               |
| **4. Exportar**            | Informe imprimible/PDF con fotos, Web Share, copia de seguridad local ✅                                                               | La nutricionista recibe un PDF legible de la semana                                                |
| **5. Cripto**              | Módulo `crypto` (KDF, envolver/desenvolver la DEK, cifrar/descifrar registros y blobs) con tests de vectores ✅                        | 100 % de cobertura en el módulo; ningún texto en claro sale de él                                  |
| **6. Servidor + sync**     | API Hono+SQLite, auth, endpoints de sync y blobs, motor de sync en el cliente, UI de cuenta ✅                                         | Dos dispositivos convergen; la BD del servidor solo contiene datos cifrados (test que lo verifica) |
| **7. Notificaciones**      | VAPID, suscripción, programador en el servidor (cron cada minuto por zona horaria), SW que compone el texto, cancelación por franja ✅ | Llegan avisos en Android e iOS instalado con la app cerrada                                        |
| **8. Pulido y despliegue** | Docker + Caddy, rate limiting, CSP estricta, recuperación de cuenta, E2E con Playwright (viewport móvil), accesibilidad                | Desplegado en el dominio con HTTPS                                                                 |

Las fases 1–4 forman una app útil sin servidor. La 5–6 añade la sincronización y la 7 los recordatorios.

---

## 9. Seguridad: lista de comprobación

- CSP estricta, sin scripts de terceros ni CDN: todo empaquetado. Una dependencia comprometida podría robar claves.
- La masterKey solo vive en memoria. En el dispositivo se guarda la DEK como `CryptoKey` no extraíble en IndexedDB, para no pedir la contraseña cada vez. Bloqueo local con PIN opcional.
- Rate limiting en `/auth/*`. El servidor hace Argon2id sobre `authKey`.
- Tokens de sesión con caducidad y revocables.
- Los logs del servidor no registran cuerpos de peticiones.
- Test de integración que recorre la BD del servidor buscando cadenas en claro conocidas.

---

## 10. Decisiones abiertas

1. **Notificaciones**: ¿se acepta que el servidor conozca las horas de recordatorio (opción A)? Sin eso, los recordatorios no serán fiables.
2. **Framework**: React (propuesto) frente a Svelte o Vue, según preferencia.
3. **Hosting del servidor**: VPS propio con Docker (propuesto), Fly.io o similar.
4. **Escalas**: ¿estrés y trabajo de 1 a 5 por separado, o un único indicador?
5. **Bloqueo local**: ¿cifrar también los datos en el móvil con un PIN, o confiar en el bloqueo del dispositivo?
