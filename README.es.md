# opencode-handsfree

Voz bidireccional manos libres para **OpenCode Desktop**: plugin GUI nativo Psychoscript para OpenCode 2.6+ y GUI legacy Electron/Solid para OpenCode 2.5.x.

[![CI](https://github.com/antmarpen/OpenCode-HandsFree/actions/workflows/ci.yml/badge.svg)](https://github.com/antmarpen/OpenCode-HandsFree/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![OpenCode Desktop](https://img.shields.io/badge/OpenCode-Desktop-blue)](https://opencode.ai)

[English](README.md) | [Español](README.es.md)

## Qué hace

- **Dictado**: graba el micrófono, lo transcribe con un modelo local de voz a texto o con un proveedor compatible con OpenAI, y deja el texto en el compositor.
- **Lectura de respuestas**: lee en voz alta cada bloque de texto del asistente con la voz del sistema operativo o con un motor de texto a voz en la nube.
- **Modo conversación (experimental)**: escucha solo, cierra el turno al detectar silencio, envía el mensaje, lee la respuesta y vuelve a escuchar.
- **Interruptores por chat** de entrada y salida, persistentes por sesión, más una página de ajustes en **Settings > Voice**.

## Requisitos

- **OpenCode Desktop 2.6 o posterior** para el plugin Psychoscript en `gui/` (`plugin.toml` + `init.js`/`app.js`). OpenCode Desktop 2.5.x usa la GUI legacy Electron/Solid de la versión `0.1.1`; una misma versión de npm no puede exponer los dos formatos porque `./gui-experimental` solo puede resolver a un destino.
- **Plataforma**: solo se ha probado en Windows en tiempo de ejecución. Las rutas de los motores locales de macOS y Linux existen en el código pero no están verificadas; el CI solo comprueba que el proyecto compila en Linux.
- **Node.js** `20.19+` o `22.12+` para compilar (Vite 7).
- **Dictado local** (opcional): un ejecutable de voz a texto compatible con `whisper.cpp` (`whisper-cli`, `main.exe`, ...) y un modelo `ggml-*.bin`. El plugin graba WAV 16 kHz mono, así que no hace falta ffmpeg.
- **Lectura local** (opcional): voces SAPI en Windows, `say` en macOS, `espeak-ng` en Linux.
- **Nube** (opcional): cualquier proveedor que implemente el contrato de OpenAI `/audio/transcriptions` y `/audio/speech`.

## Cómo funciona

OpenCode 2.6+ ejecuta el plugin como plugin **Psychoscript**: `init.js` es la mitad por ventana y `app.js` el coordinador por proceso.

1. El servicio `Audio` del host graba WAV mono de 16 kHz y notifica el nivel RMS en vivo.
2. La ventana lo transcribe mediante el servicio `Http` del host (nube) o un `Process` supervisado (whisper.cpp local), reutilizando las credenciales de proveedor de OpenCode a través del RPC de la mitad servidor.
3. El texto va al compositor del chat o se envía como prompt mediante la API del servidor si `autoSend` está activo.
4. Cuando el asistente termina un bloque de texto, el plugin lo lee con la voz del sistema (`Audio.SpeakAsync`) o TTS en la nube (`Http.FetchAsync` + `Audio.PlayBytesAsync`). La mitad app deduplica respuestas entre ventanas.
5. El modo conversación encadena esos pasos: escucha por turnos, cierra el turno al detectar silencio, recorta el silencio inicial, envía el prompt, lee la respuesta y vuelve a escuchar.

Las claves viven en el llavero del sistema operativo mediante el servicio `Secrets` del host. El manifiesto declara las capacidades privilegiadas que usa el plugin (`microphone`, `process`, `network`, `secrets`, `server-write`) y OpenCode pide aprobación antes de ejecutarlo.

La GUI legacy 0.1.1 usa el proceso principal de Electron y `safeStorage`; su código sigue en `src/gui/` y se compila a `dist/gui-experimental.cjs`.

## Instalación

### Desde npm (recomendado)

El plugin Psychoscript es JavaScript plano y no necesita compilación en tu máquina.

```sh
opencode plugin add opencode-handsfree
```

OpenCode 2.6+ muestra un aviso de confianza con las capacidades del plugin; elige **Enable**. Si cambian los archivos del plugin vuelve a preguntar. También carga plugins copiados en la carpeta de datos de Rune (`%APPDATA%\rune-opencode\plugins\opencode-handsfree` en Windows) o pasados con `opencode-desktop --plugin-dir <carpeta>`.

En **OpenCode Desktop 2.5.x** el mismo comando instala `0.1.1`, la última build legacy Electron/Solid:

```sh
opencode plugin add opencode-handsfree@0.1.1
```

O añádelo al array `plugins` de tu `opencode.jsonc` **global** (normalmente `%USERPROFILE%\.config\opencode\opencode.jsonc` en Windows o `~/.config/opencode/opencode.jsonc` en el resto):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-handsfree"]
}
```

Reinicia OpenCode Desktop tras la primera instalación.

### Desde el código fuente

Para desarrollar en 2.6+, carga `gui/` directamente en una build de desarrollo o con recarga en caliente de Rune:

```powershell
git clone https://github.com/antmarpen/OpenCode-HandsFree.git
cd opencode-handsfree
npm ci
npm run dev
```

`npm run dev` lanza OpenCode Desktop con `--plugin-dir gui --plugin-hot`, así que al guardar un archivo de `gui/` el plugin se recarga sin reiniciar la aplicación. Busca `opencode-desktop` en el `PATH` o en la carpeta de instalación predeterminada de Windows; define `OPENCODE_DESKTOP_BIN` para apuntar a otro ejecutable, o pasa los flags tú mismo:

```powershell
opencode-desktop --plugin-dir gui --plugin-hot
```

El plugin nuevo lee su código directamente y se recarga al guardar en builds de desarrollo o con `--plugin-hot`. Para la ruta legacy 2.5.x, `npm run build` genera `dist/gui-experimental.cjs`; apunta `plugins` al repositorio o usa la versión 0.1.1. El export por defecto del paquete apunta ahora a `gui/plugin.toml` para 2.6+.

## Uso

### Atajos y comandos

| Acción | Cómo |
| --- | --- |
| Iniciar o parar el dictado | `mod+shift+space`, `/dictate` o el icono del micrófono |
| Dictar con el prompt vacío | `Enter` |
| Activar o desactivar la voz en este chat | `/voice on`, `/voice off` |
| Elegir una dirección | `/voice input`, `/voice output` |
| Abrir los ajustes | `/voice settings` |
| Leer o callar las respuestas | `/speak`, `/shush` |
| Cancelar grabación o transcripción | `Escape` (si no hay dictado, interrumpe la sesión como siempre) |

Con `autoSend` desactivado, el texto se inserta en el compositor para revisarlo. Activado, el mensaje se envía en cuanto termina la transcripción.

### Píldora del compositor

- La cápsula del micrófono muestra el estado grabando, transcribiendo o conversación mediante su icono, tono y tooltip. La cápsula la posee el host, así que la onda en vivo y la zona de clic dividida antiguas ya no están disponibles en 2.6+.
- El micrófono solo aparece cuando el dictado tiene un proveedor configurado y el interruptor de dictado del chat está activado.
- Mientras se lee una respuesta aparece una cápsula de detener voz separada que corta la cola y el audio en curso.
- En modo conversación la cápsula cambia al icono de conversación; al pulsarla empieza el ciclo.

| Grabando | Transcribiendo | Modo conversación |
| --- | --- | --- |
| ![Píldora del compositor grabando](https://raw.githubusercontent.com/antmarpen/OpenCode-HandsFree/main/docs/screenshots/dictate-recording.png) | ![Píldora del compositor transcribiendo](https://raw.githubusercontent.com/antmarpen/OpenCode-HandsFree/main/docs/screenshots/dictate-transcribe.png) | ![Píldora del compositor en modo conversación](https://raw.githubusercontent.com/antmarpen/OpenCode-HandsFree/main/docs/screenshots/conversation.png) |

### Encabezado del chat

- El engranaje está siempre visible y abre un popover con los dos interruptores (entrada y salida) alineados a la derecha y el acceso a **Settings > Voice**.
- Los iconos de micrófono y de bocadillo aparecen solo si su dirección está configurada.
- Cada chat conserva sus interruptores en el store de sesión del plugin; los chats nuevos heredan el valor por defecto de los ajustes.
- El interruptor de dictado es la puerta única: con él apagado no hay icono de micrófono, `Enter` y el atajo no dictan, y apagarlo mientras graba o transcribe cancela el trabajo.

![Menú de voz del encabezado](https://raw.githubusercontent.com/antmarpen/OpenCode-HandsFree/main/docs/screenshots/session-header-options.png)

### Modo conversación

- Lleva el micrófono, el turno del asistente y la reproducción como un solo ciclo. Mientras está activo, los interruptores de entrada y salida quedan bloqueados juntos.
- Si hablas mientras se lee la respuesta, se detiene la reproducción y tu turno se envía en cuanto callas. En 2.6+ se detiene en lugar de bajar el volumen porque el servicio de audio del host no permite cambiar el volumen a mitad de reproducción.
- Una respuesta que llega mientras ya estás hablando espera en memoria y se lee cuando callas, para no tapar tu voz.
- Mientras suena una respuesta aparece una cápsula de detener voz separada de la del micrófono.
- `Escape`, `/voice off` o volver a pulsar la píldora detiene el ciclo y deja el modo listo para volver a empezar.
- Cambiar de chat pausa el ciclo y suelta el micrófono; al volver, se reanuda. La lectura sigue sonando al cambiar de chat. La captura del host 2.6+ devuelve un buffer por turno, así que el ciclo escucha por capturas y recorta el silencio al cerrar cada turno; con altavoces conviene usar auriculares.

## Settings > Voice

La página mantiene las secciones de entrada, salida y conversación y también fija los valores por defecto de los interruptores por chat.

Las claves de API manuales se guardan en el llavero del sistema operativo mediante el servicio `Secrets` del host (2.6+) o `safeStorage` de Electron (legacy 0.1.1) y nunca se escriben en `opencode.json` ni en los logs. En 2.6+ el llavero falla cerrado; los ajustes y claves del plugin legacy no se migran, así que vuelve a introducirlos tras actualizar.

### Entrada

![Ajustes de entrada](https://raw.githubusercontent.com/antmarpen/OpenCode-HandsFree/main/docs/screenshots/settings-input.png)

- Motor: `Local` o `Nube`.
- Micrófono: cualquier dispositivo de entrada o el predeterminado del sistema.
- Proveedor: reutilizar un proveedor de OpenCode (se usan su URL y su credencial automáticamente, sin escribir URL ni clave) o `Manual` con la URL y la clave del plugin.
- Los modelos se cargan solo después de configurar el proveedor o la URL y la clave. Al cambiar de proveedor se deselecciona el modelo. El selector es un diálogo con buscador que lista todos los modelos (los de audio primero); si el proveedor devuelve modelos hay que elegir uno, y el campo de texto queda solo como respaldo cuando no se carga ninguno.
- Motor local: ruta o comando del ejecutable de voz a texto, fichero de modelo e idioma.

* * *

### Salida

![Ajustes de salida](https://raw.githubusercontent.com/antmarpen/OpenCode-HandsFree/main/docs/screenshots/settings-output.png)

- Motor: `Local` o `Nube`.
- Dispositivo de salida: solo disponible en el plugin legacy 0.1.1 y pendiente en OpenCode 2.6+ (el servicio `Audio` del host aún no tiene API de dispositivos de salida); la reproducción usa la salida predeterminada del sistema.
- Nube: modelo, voz y formato de respuesta, con las mismas reglas de proveedor o manual que la entrada. `mp3` es el predeterminado porque pesa mucho menos que WAV; cambia a `wav` si tu proveedor no acepta MP3.
- Local: hay que activar explícitamente la voz del sistema antes de que se puedan leer respuestas; las voces se listan del sistema operativo y la velocidad es un multiplicador (1 es normal, 0,5 más lento, 2 más rápido).
- **Probar** reproduce una muestra corta con los ajustes de salida actuales.

* * *

### Experimental

![Ajustes experimentales](https://raw.githubusercontent.com/antmarpen/OpenCode-HandsFree/main/docs/screenshots/settings-experimental.png)

- Empezar los chats nuevos en modo conversación.
- Silencio tras la voz que cierra el turno (1200 ms por defecto).
- Cerrar el micrófono cuando la ventana no tiene el foco.

## Desarrollo

```powershell
npm run dev         # lanza Desktop 2.6+ con gui/ en modo hot-reload
npm run typecheck   # TS legacy + checkJs de Psychoscript + sintaxis/locales de GUI
npm run check:gui   # sintaxis + paridad de locales + manifiesto para gui/
npm run build       # bundle legacy 2.5.x -> dist/gui-experimental.cjs
npm run watch       # recompila el bundle legacy al guardar
```

El plugin Psychoscript en `gui/` no necesita compilación: ejecuta `npm run dev` y edita sus archivos JavaScript/JSON/SVG; al guardar se recarga en caliente en OpenCode Desktop 2.6+. Todavía no hay suite de tests del host; los helpers puros se mantienen sin APIs del host para poder probarlos directamente. `npm run typecheck` incluye `tsc --noEmit -p tsconfig.gui.json` con `checkJs` activado contra las declaraciones de autoría de 2.6.0.

## Estructura del proyecto

- `src/index.ts`, `src/rpc.ts`: mitad servidor compartida (id del plugin y RPC de credenciales).
- `gui/plugin.toml`, `gui/init.js`, `gui/app.js`: plugin Psychoscript para OpenCode Desktop 2.6+ (mitad ventana y coordinador app).
- `gui/lib/`: helpers puros (`text`, `wav`, `base64`, `multipart`, `urls`, `settings`, `flags`, `status`, `runtime`).
- `gui/services/`: estado del llavero, credenciales, proveedores, modelos, transcripción (local y nube), voz (sistema y nube), entrega, dictado y bucle de conversación.
- `gui/window/`: comandos, slot/popover de encabezado, píldoras del compositor, cola de respuestas y página de ajustes (editores, controles, vista).
- `gui/locales/`, `gui/icons/`: catálogos inglés/español e iconos SVG del plugin.
- `src/gui/`: GUI legacy Electron/Solid para OpenCode Desktop 2.5.x (`npm run build`).

## Seguridad

- OpenCode 2.6+ guarda las claves de API en el llavero del SO mediante el servicio `Secrets` (fail-closed) y exige que el usuario apruebe las capacidades declaradas antes de ejecutar el plugin. La legacy 0.1.1 usa `safeStorage`/DPAPI de Electron.
- Las credenciales del proveedor se resuelven bajo demanda mediante el RPC de la mitad servidor local, así que el plugin nunca las copia a su propio almacenamiento.
- Los bytes de TTS en la nube van directamente de la respuesta HTTP a `Audio.PlayBytesAsync`; el plugin nunca escribe un fichero intermedio de reproducción. La voz local del sistema usa `Audio.SpeakAsync` directamente. El reproductor del host puede alojar los bytes en su propio almacén temporal interno en algunas plataformas.
- whisper.cpp local se ejecuta mediante el servicio `Process` del host; la shell del SO escribe el WAV de entrada (y la transcripción mientras dura el comando) solo en la carpeta temporal del plugin y lo borra después de cada petición. whisper.cpp local es la única persistencia temporal del plugin; la transcripción en la nube sube los bytes directamente.

## Notas de comportamiento

- En 2.6+ la captura y la reproducción usan el servicio `Audio` del host. La captura devuelve un WAV completo por parada; los turnos de conversación recortan el silencio inicial y final en JavaScript. No se puede elegir el dispositivo de salida porque el reproductor del host no tiene selector.
- Las respuestas se encolan por ventana y la mitad app las deduplica entre ventanas, así una respuesta larga no se pisa a sí misma. Empezar a dictar corta la cola y la reproducción en curso.
- Una respuesta que llega mientras el micrófono graba se guarda en memoria, nunca en disco, y se lee al terminar la grabación: no tapa al usuario ni se cuela en la transcripción.
- La lectura se dispara con `session.text.ended` por cada bloque de texto e ignora las sesiones hijas (sesiones con `parentId`).
- La limpieza y troceado del texto es lógica compartida con el plugin legacy: se limpia Markdown/URLs, se conserva el código en línea, se omiten los bloques de código y se trocea en frases de unos 600 caracteres.
- El dictado no se detiene solo al hacer una pausa: hay que volver a pulsar el atajo o el micrófono. Una captura silenciosa se avisa de forma distinta a «no se ha detectado voz».
- En 2.6+ la salida en la nube se reproduce con el reproductor del host. Si el proveedor responde con JSON o texto en vez de audio, el plugin informa de un error de audio no reproducible.
- Para desactivar el plugin entero: **Settings > Extensions > Plugins**, o quita su entrada de la configuración.
- Logs: consola de plugins de OpenCode Desktop y `~/.local/share/opencode/log/opencode.log`.

## Contrato de la nube

La ruta en la nube asume el contrato de OpenAI `/audio/transcriptions` y `/audio/speech`. Para otro formato, cambia `transcribeCloud` en `gui/services/transcribe-cloud.js` y `speakCloud` en `gui/services/speech-cloud.js` para 2.6+, o sus equivalentes en `src/gui/main/*` para la legacy 2.5.x.

## Limitaciones

- La API de plugins GUI de 2.6+ es experimental y puede cambiar entre versiones.
- OpenCode 2.6+ no permite elegir el dispositivo de salida ni bajar el volumen a mitad de una locución; la reproducción se para al interrumpir y usa la salida predeterminada del sistema. La selección de salida queda pendiente de una API `Audio` del host y se puede restaurar sin cambiar el resto del plugin.
- La implementación del host `Audio.PlayBytesAsync` aloja los bytes en su propio fichero multimedia temporal en macOS/Windows porque el reproductor de Rune necesita una ruta; el plugin no gestiona ese fichero y no tiene API para reproducir los bytes sin él.
- whisper.cpp local todavía necesita un WAV de entrada temporal porque la CLI recibe una ruta y la entrada estándar de `Process` del host es solo texto; eliminarlo requeriría una API del host de ficheros temporales o de stdin binario.
- La API de captura del host devuelve un buffer por parada y limita la captura (120 s manual, 300 s conversación); el bucle de conversación reinicia capturas entre turnos.
- whisper.cpp local necesita una shell del SO (`powershell.exe` o `/bin/sh`) y `base64` en POSIX porque Psychoscript no tiene API para escribir ficheros temporales. Solo se ha probado la ruta de Windows.
- Los ajustes y claves de API de la legacy 0.1.1 no se migran al plugin 2.6+; vuelve a configurarlos tras actualizar.
- La misma versión del paquete npm no puede cargar la GUI en ambas generaciones de escritorio; mantén a los usuarios legacy en `0.1.1` o publica un paquete/tag legacy separado.
- El modo conversación con altavoces puede oír su propia voz; usa auriculares para interrumpir hablando.
- Las voces locales dependen del sistema: SAPI/`System.Speech` en Windows, `say` en macOS, `espeak-ng`/`spd-say` en Linux. Solo se ha probado la ruta de Windows.

## Licencia

MIT. Consulta [LICENSE](./LICENSE).

## Contribución

Consulta [CONTRIBUTING.md](./CONTRIBUTING.md) y [AGENTS.md](./AGENTS.md).
