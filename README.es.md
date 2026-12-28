# opencode-handsfree

Voz bidireccional manos libres para **OpenCode Desktop 2.6.4+**: plugin GUI nativo Psychoscript y pequeña mitad servidor. Las instalaciones antiguas de Desktop 2.5.x usan la versión legacy congelada `0.1.1`.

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

- **OpenCode Desktop 2.6.4 o posterior** para el plugin Psychoscript en `gui/` (`plugin.toml` + `init.js`/`app.js`), que usa el contrato de plugin `1.22`. Desktop 2.5.x debe usar la versión legacy `0.1.1` (tag `legacy` de npm / rama `legacy-2.5`); ese código legacy no forma parte de `main`.
- **Plataforma**: solo se ha probado en Windows en tiempo de ejecución. Las rutas de los motores locales de macOS y Linux existen en el código pero no están verificadas; el CI solo comprueba el typecheck y las comprobaciones de la GUI en Linux.
- **Node.js** `20.19+` o `22.12+` para desarrollo y typecheck.
- **Dictado local** (opcional): un ejecutable de voz a texto compatible con `whisper.cpp` (`whisper-cli`, `main.exe`, ...) y un modelo `ggml-*.bin`. El plugin graba WAV 16 kHz mono, así que no hace falta ffmpeg. Consulta [integraciones de entrada conocidas](docs/integrations/inputs.md) para configuraciones probadas.
- **Lectura local** (opcional): voces SAPI en Windows, `say` en macOS, `espeak-ng` en Linux. Consulta [integraciones de salida conocidas](docs/integrations/outputs.md) para programas TTS locales y servidores locales.
- **Nube** (opcional): cualquier proveedor que implemente el contrato de OpenAI `/audio/transcriptions` y `/audio/speech`.

## Versionado y soporte de Desktop

El plugin sigue Versionado Semántico y mantiene dos líneas de versión mientras conviven ambas generaciones de OpenCode Desktop:

| Línea | OpenCode Desktop | Rama | Tag de npm | Instalación |
| --- | --- | --- | --- | --- |
| `0.2.x` (actual) | 2.6.4+ | `main` | `latest` | `opencode plugin add opencode-handsfree@latest` |
| `0.1.x` (mantenimiento) | 2.5.x | `legacy-2.5` | `legacy` | `opencode plugin add opencode-handsfree@legacy` |

- El salto de `0.1.x` a `0.2.x` corresponde al cambio de formato de plugin: Desktop 2.5.x carga el bundle legacy Electron/Solid, mientras que Desktop 2.6.4+ carga el plugin Psychoscript desde `gui/` (`plugin.toml`). Una sola versión de npm no puede exponer ambos formatos porque `./gui-experimental` solo puede resolver a un destino.
- `main` solo contiene el plugin Psychoscript para Desktop 2.6.4+ y su mitad servidor; el código legacy queda congelado en `0.1.1` en la rama `legacy-2.5`. `latest` sigue la línea 2.6.4+, y los usuarios de Desktop 2.5.x deben fijar la línea legacy con el tag `legacy` o una versión exacta `0.1.x` (actualmente `0.1.1`).
- La línea `0.1.x` solo recibe correcciones de compatibilidad; las funciones nuevas van a la línea 2.6.4+. Cuando termine el soporte de 2.5.x, la rama `legacy-2.5` y el tag `legacy` se pueden retirar sin afectar a la línea 2.6.4+.

## Cómo funciona

OpenCode Desktop 2.6.4+ ejecuta el plugin como plugin **Psychoscript**: `init.js` es la mitad por ventana y `app.js` el coordinador por proceso.

1. El servicio `Audio` del host graba WAV mono de 16 kHz y notifica el nivel RMS en vivo.
2. La ventana lo transcribe mediante el servicio `Http` del host (nube) o un `Process` supervisado (whisper.cpp local), reutilizando las credenciales de proveedor de OpenCode a través del RPC de la mitad servidor.
3. El texto va al compositor del chat o se envía como prompt mediante la API del servidor si `autoSend` está activo.
4. Cuando el asistente termina un bloque de texto, el plugin lo lee con la voz del sistema (`Audio.SpeakAsync`) o TTS en la nube (`Http.FetchAsync` + `Audio.PlayBytesAsync`). La mitad app deduplica respuestas entre ventanas.
5. El modo conversación encadena esos pasos: escucha por turnos, cierra el turno al detectar silencio, recorta el silencio inicial, envía el prompt, lee la respuesta y vuelve a escuchar.

Las claves viven en el llavero del sistema operativo mediante el servicio `Secrets` del host. El manifiesto declara las capacidades privilegiadas que usa el plugin (`microphone`, `process`, `network`, `secrets`, `server-write`) y OpenCode pide aprobación antes de ejecutarlo.

La línea legacy `0.1.x` (Desktop 2.5.x) vive en la rama `legacy-2.5` y se publica con el tag `legacy` de npm; `main` solo contiene el plugin 2.6.4+.

## Instalación

### Desde npm (recomendado)

El plugin Psychoscript es JavaScript plano y no necesita compilación en tu máquina.

```sh
opencode plugin add opencode-handsfree@latest
```

Usa `@latest` para que OpenCode siga las nuevas versiones de npm, compruebe si hay actualizaciones al arrancar y aproximadamente cada 24 horas, y recargue el plugin automáticamente. Fija una versión concreta si prefieres actualizar a mano.

OpenCode Desktop 2.6.4+ muestra un aviso de confianza con las capacidades del plugin; elige **Enable**. Si cambian los archivos del plugin vuelve a preguntar. También carga plugins copiados en la carpeta de datos de Rune (`%APPDATA%\rune-opencode\plugins\opencode-handsfree` en Windows) o pasados con `opencode-desktop --plugin-dir <carpeta>`.

En **OpenCode Desktop 2.5.x** instala explícitamente la línea legacy `0.1.1`:

```sh
opencode plugin add opencode-handsfree@legacy
```

O añádelo al array `plugins` de tu `opencode.jsonc` **global** (normalmente `%USERPROFILE%\.config\opencode\opencode.jsonc` en Windows o `~/.config/opencode/opencode.jsonc` en el resto):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-handsfree@latest"]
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

El plugin lee su código directamente y se recarga al guardar en builds de desarrollo o con `--plugin-hot`. No necesita compilación, y el export `./gui-experimental` del paquete apunta a `gui/plugin.toml` para Desktop 2.6.4+.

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

- El plugin dibuja un control de voz flotante encima del compositor dentro de la columna del chat, con los colores de acento y secundario de **Settings > Voice > Experimental > Appearance** (azul y blanco por defecto). Se mantiene centrado al abrir o cerrar el sidebar o el panel lateral y se puede arrastrar; su desplazamiento vertical se conserva hasta reiniciar.
- En reposo o armado muestra un botón circular compacto; al grabar o hablar se expande en una píldora con la onda en vivo y un botón de cancelar; al procesar muestra la animación de trabajo y el botón de parar; escuchando en conversación muestra el orbe animado. El micrófono solo aparece cuando el dictado tiene un proveedor configurado y el interruptor de dictado del chat está activado.
- Mientras se lee una respuesta, el control cambia a una píldora de detener voz que corta la cola y el audio en curso.
- En modo conversación el control cambia al icono de conversación o al orbe; al pulsar el orbe empieza el ciclo.

<table>
  <tr>
    <th align="center">Grabando</th>
    <th align="center">Transcribiendo</th>
    <th align="center">Modo conversación</th>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/dictate-recording.png" alt="Píldora del compositor grabando"></td>
    <td align="center"><img src="docs/screenshots/dictate-transcribe.png" alt="Píldora del compositor transcribiendo"></td>
    <td align="center"><img src="docs/screenshots/conversation.png" alt="Píldora del compositor en modo conversación"></td>
  </tr>
</table>

### Encabezado del chat

- El engranaje está siempre visible y abre un popover con los dos interruptores (entrada y salida) alineados a la derecha y el acceso a **Settings > Voice**.
- Los iconos de micrófono y de bocadillo aparecen solo si su dirección está configurada.
- Cada chat conserva sus interruptores en el store de sesión del plugin; los chats nuevos heredan el valor por defecto de los ajustes.
- El interruptor de dictado es la puerta única: con él apagado no hay icono de micrófono, `Enter` y el atajo no dictan, y apagarlo mientras graba o transcribe cancela el trabajo.

![Menú de voz del encabezado](docs/screenshots/session-header-options.png)

### Modo conversación

- Lleva el micrófono, el turno del asistente y la reproducción como un solo ciclo. Mientras está activo, los interruptores de entrada y salida quedan bloqueados juntos.
- Mientras se lee una respuesta, un sonido breve como una tos baja la reproducción cloud al 30% con el método `Audio.SetVolume` del host y devuelve el volumen normal tras unos 700 ms de silencio; si la voz se mantiene (unos 600 ms con voz), se detiene la reproducción y continúa tu turno. En hosts sin volumen en vivo para el clip (o si la llamada falla) el clip activo se pausa y se reanuda en su lugar. La voz local del sistema (`SpeakAsync`) no se puede bajar de volumen, así que ahí solo aplica el corte por interrupción.
- Una respuesta que llega mientras ya estás hablando espera en memoria y se lee cuando callas, para no tapar tu voz.
- Mientras suena una respuesta, el control flotante cambia a su píldora de detener voz.
- `Escape`, `/voice off` o volver a pulsar la píldora detiene el ciclo y deja el modo listo para volver a empezar.
- Cambiar de chat pausa el ciclo y suelta el micrófono; al volver, se reanuda. La lectura sigue sonando al cambiar de chat. La captura del host 2.6+ devuelve un buffer por turno, así que el ciclo escucha por capturas y recorta el silencio al cerrar cada turno; con altavoces conviene usar auriculares.

## Settings > Voice

La página mantiene las secciones de entrada, salida y conversación y también fija los valores por defecto de los interruptores por chat.

Las claves de API manuales se guardan en el llavero del sistema operativo mediante el servicio `Secrets` del host y nunca se escriben en `opencode.json` ni en los logs. El llavero falla cerrado; los ajustes y claves del plugin legacy 0.1.1 no se migran, así que vuelve a introducirlos tras actualizar.

### Entrada

![Ajustes de entrada](docs/screenshots/settings-input.png)

- Motor: `Local` o `Nube`.
- Micrófono: cualquier dispositivo de entrada o el predeterminado del sistema.
- Proveedor: reutilizar un proveedor de OpenCode (se usan su URL y su credencial automáticamente, sin escribir URL ni clave) o `Manual` con la URL y la clave del plugin.
- Los modelos se cargan solo después de configurar el proveedor o la URL y la clave. Al cambiar de proveedor se deselecciona el modelo. El selector es un diálogo con buscador que lista todos los modelos (los de audio primero); si el proveedor devuelve modelos hay que elegir uno, y el campo de texto queda solo como respaldo cuando no se carga ninguno.
- Motor local: ruta o comando del ejecutable de voz a texto, fichero de modelo e idioma. Consulta [integraciones de entrada](docs/integrations/inputs.md) para un ejemplo de whisper-cli.

* * *

### Salida

![Ajustes de salida](docs/screenshots/settings-output.png)

- Motor: `Local` o `Nube`.
- Dispositivo de salida: todavía no disponible en OpenCode Desktop 2.6.4+ porque el servicio `Audio` del host no tiene API de dispositivos de salida; la reproducción usa la salida predeterminada del sistema.
- Nube: modelo, voz, velocidad y formato de respuesta, con las mismas reglas de proveedor o manual que la entrada. `mp3` es el predeterminado porque pesa mucho menos que WAV; cambia a `wav` si tu proveedor no acepta MP3. El deslizador y el campo numérico de velocidad aceptan de 0,25 a 4; si el campo está vacío se usa el valor predeterminado del proveedor. Las respuestas largas precargan el siguiente fragmento mientras suena el actual.
- Local: elige la fuente de audio local. `Voces del sistema` usa las voces del SO, listadas desde el sistema operativo, con un multiplicador de velocidad (1 es normal, 0,5 más lento, 2 más rápido) ajustable con un deslizador y un campo numérico.
- Local `Programa externo`: ejecutable o wrapper opcional para cualquier motor TTS local, con argumentos opcionales preparados sin shell (pon entre comillas los argumentos con espacios). Recibe cada fragmento de respuesta en UTF-8 por stdin y debe imprimir WAV en base64 por stdout. Se ejecuta con tus permisos y recibe el texto de la respuesta, así que configura solo un programa de confianza. La salida está limitada, se valida RIFF/WAVE antes de reproducir y Stop o barge-in matan los procesos en curso y precargados. Consulta [integraciones de salida](docs/integrations/outputs.md) para ejemplos de configuración.
- Local `Servidor compatible OpenAI`: URL loopback HTTP(S) del servidor, id del modelo, voz opcional, formato de respuesta y velocidad opcional. El plugin envía a `/audio/speech` sin credenciales de proveedor y rechaza direcciones que no sean loopback. Los bytes WAV devueltos se validan y las cabeceras de streaming con tamaños desconocidos se normalizan antes de reproducir. Útil para servidores de voz locales que exponen la API de audio de OpenAI. Consulta [integraciones de salida](docs/integrations/outputs.md) para una configuración probada con servidor local.
- **Probar** reproduce una muestra corta con los ajustes de salida actuales.

* * *

### Experimental

![Ajustes experimentales](docs/screenshots/settings-experimental.png)

- Empezar los chats nuevos en modo conversación.
- Silencio tras la voz que cierra el turno (1200 ms por defecto).
- Cerrar el micrófono cuando la ventana no tiene el foco.
- Apariencia: colores de acento y secundario de los controles de voz, con presets o colores hexadecimales personalizados y una vista previa en vivo de la píldora de grabación.

## Integraciones conocidas

- [Integraciones de entrada](docs/integrations/inputs.md): transcripción local con whisper.cpp y transcripción en nube compatible con OpenAI.
- [Integraciones de salida](docs/integrations/outputs.md): voces del sistema, programa TTS externo, servidor local compatible OpenAI y voz en nube.

## Desarrollo

```powershell
npm run dev         # lanza Desktop 2.6.4+ con gui/ en modo hot-reload
npm run typecheck   # TS del servidor + checkJs de Psychoscript + sintaxis/locales de GUI
npm run check:gui   # sintaxis + paridad de locales + manifiesto para gui/
```

El plugin Psychoscript en `gui/` no necesita compilación: ejecuta `npm run dev` y edita sus archivos JavaScript/JSON/SVG; al guardar se recarga en caliente en OpenCode Desktop 2.6.4+. Todavía no hay suite de tests del host; los helpers puros se mantienen sin APIs del host para poder probarlos directamente. `npm run typecheck` incluye `tsc --noEmit -p tsconfig.gui.json` con `checkJs` activado contra las declaraciones de autoría de 2.6.4.

## Estructura del proyecto

- `src/index.ts`, `src/rpc.ts`: mitad servidor compartida (id del plugin y RPC de credenciales).
- `gui/plugin.toml`, `gui/init.js`, `gui/app.js`: plugin Psychoscript para OpenCode Desktop 2.6.4+ (mitad ventana y coordinador app).
- `gui/lib/`: helpers puros (`text`, `wav`, `base64`, `multipart`, `urls`, `settings`, `flags`, `status`, `runtime`).
- `gui/services/`: estado del llavero, credenciales, proveedores, modelos, transcripción (local y nube), voz (sistema y nube), entrega, dictado y bucle de conversación.
- `gui/window/`: comandos, slot/popover de encabezado, píldoras del compositor, cola de respuestas y página de ajustes (editores, controles, vista).
- `gui/locales/`, `gui/icons/`: catálogos inglés/español e iconos SVG del plugin.

## Seguridad

- OpenCode Desktop 2.6.4+ guarda las claves de API en el llavero del SO mediante el servicio `Secrets` (fail-closed) y exige que el usuario apruebe las capacidades declaradas antes de ejecutar el plugin.
- Las credenciales del proveedor se resuelven bajo demanda mediante el RPC de la mitad servidor local, así que el plugin nunca las copia a su propio almacenamiento.
- Los bytes de TTS en la nube van directamente de la respuesta HTTP a `Audio.PlayBytesAsync`; el plugin nunca escribe un fichero intermedio de reproducción. La voz local del sistema usa `Audio.SpeakAsync` directamente. El reproductor del host puede alojar los bytes en su propio almacén temporal interno en algunas plataformas.
- whisper.cpp local se ejecuta mediante el servicio `Process` del host; la shell del SO escribe el WAV de entrada (y la transcripción mientras dura el comando) solo en la carpeta temporal del plugin y lo borra después de cada petición. whisper.cpp local es la única persistencia temporal del plugin; la transcripción en la nube sube los bytes directamente.

## Notas de comportamiento

- En 2.6+ la captura y la reproducción usan el servicio `Audio` del host. La captura devuelve un WAV completo por parada; los turnos de conversación recortan el silencio inicial y final en JavaScript. No se puede elegir el dispositivo de salida porque el reproductor del host no tiene selector.
- Las respuestas se encolan por ventana y la mitad app las deduplica entre ventanas, así una respuesta larga no se pisa a sí misma. Empezar a dictar corta la cola y la reproducción en curso.
- Una respuesta que llega mientras el micrófono graba se guarda en memoria, nunca en disco, y se lee al terminar la grabación: no tapa al usuario ni se cuela en la transcripción.
- La lectura se dispara con `session.text.ended` por cada bloque de texto e ignora las sesiones hijas (sesiones con `parentId`).
- La limpieza y troceado del texto vive en `gui/lib/text.js`: se limpia Markdown/URLs, se conserva el código en línea, se omiten los bloques de código y se trocea en frases de unos 600 caracteres.
- El dictado no se detiene solo al hacer una pausa: hay que volver a pulsar el atajo o el micrófono. Una captura silenciosa se avisa de forma distinta a «no se ha detectado voz».
- En 2.6+ la salida en la nube se reproduce con el reproductor del host. Si el proveedor responde con JSON o texto en vez de audio, el plugin informa de un error de audio no reproducible.
- El ducking en conversación solo se aplica a la voz cloud y usa el método `Audio.SetVolume` del host con un fallback de pausa/reanudación cuando no hay volumen en vivo; la voz sostenida sigue deteniendo la reproducción. La API de captura del host no aplica cancelación de eco, supresión de ruido ni ganancia automática, así que una tos o el sonido de los altavoces se pueden detectar más fácilmente; se recomiendan auriculares en modo conversación.
- Para desactivar el plugin entero: **Settings > Extensions > Plugins**, o quita su entrada de la configuración.
- Logs: consola de plugins de OpenCode Desktop y `~/.local/share/opencode/log/opencode.log`.

## Contrato de la nube

La ruta en la nube asume el contrato de OpenAI `/audio/transcriptions` y `/audio/speech`. Para otro formato, cambia `transcribeCloud` en `gui/services/transcribe-cloud.js` y `speakCloud` en `gui/services/speech-cloud.js`.

## Limitaciones

- La API de plugins GUI de 2.6+ es experimental y puede cambiar entre versiones.
- OpenCode 2.6+ todavía no permite elegir el dispositivo de salida, así que la reproducción usa la salida predeterminada del sistema; la selección de salida queda pendiente de una API `Audio` del host. El ducking a mitad de reproducción para voz cloud usa el método `Audio.SetVolume` del host (contrato 1.22, Desktop 2.6.4+) cuando está disponible; si no, pausa y reanuda el clip activo. Las voces locales del sistema (`SpeakAsync`) solo admiten corte por interrupción.
- La implementación del host `Audio.PlayBytesAsync` aloja los bytes en su propio fichero multimedia temporal en macOS/Windows porque el reproductor de Rune necesita una ruta; el plugin no gestiona ese fichero y no tiene API para reproducir los bytes sin él.
- whisper.cpp local todavía necesita un WAV de entrada temporal porque la CLI recibe una ruta y la entrada estándar de `Process` del host es solo texto; eliminarlo requeriría una API del host de ficheros temporales o de stdin binario.
- La API de captura del host devuelve un buffer por parada y limita la captura (120 s manual, 300 s conversación); el bucle de conversación reinicia capturas entre turnos.
- whisper.cpp local necesita una shell del SO (`powershell.exe` o `/bin/sh`) y `base64` en POSIX porque Psychoscript no tiene API para escribir ficheros temporales. Solo se ha probado la ruta de Windows.
- Los ajustes y claves de API de la legacy `0.1.1` no se migran al plugin 2.6.4+; vuelve a configurarlos tras actualizar.
- La misma versión del paquete npm no puede cargar la GUI en ambas generaciones de escritorio: `0.1.x` es la línea legacy congelada para Desktop 2.5.x en `legacy-2.5`, y `0.2.x` es la línea para Desktop 2.6.4+ en `main`. Los usuarios de Desktop 2.5.x deben fijar `opencode-handsfree@0.1.x` o usar el tag `legacy`.
- El modo conversación con altavoces puede oír su propia voz; usa auriculares para interrumpir hablando.
- Las voces locales dependen del sistema: SAPI/`System.Speech` en Windows, `say` en macOS, `espeak-ng`/`spd-say` en Linux. Solo se ha probado la ruta de Windows.

## Licencia

MIT. Consulta [LICENSE](./LICENSE).

## Contribución

Consulta [CONTRIBUTING.md](./CONTRIBUTING.md) y [AGENTS.md](./AGENTS.md).
