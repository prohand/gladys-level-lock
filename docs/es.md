# Level Lock

Controle sus cerraduras inteligentes [Level](https://level.co) desde Gladys: estado cerrada / abierta, puerta abierta o cerrada, batería baja, cierre y apertura a distancia, escenas y panel.

La integración pasa por la nube de Level, como la app Level Home. Su API no es oficial (la documentó la comunidad de Home Assistant) y puede cambiar sin previo aviso.

## Requisitos

- Una cerradura Level (Level Bolt, Level Lock, Level Lock+…) instalada con la app **Level Home**.
- Una cuenta Level **propietaria o administradora** de la cerradura.
- Un **Level Connect** (puente Wi-Fi) para cerrar y abrir desde Gladys. Sin puente, Gladys solo muestra el estado conocido por la nube.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Level Lock** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

1. Abra la pestaña **Configuración** de la integración.
2. Introduzca el **email** (o el número de teléfono en formato internacional) y la **contraseña** de su cuenta Level, y guarde.
3. La integración se conecta y muestra «Conectado». El botón **Probar la conexión** lista las cerraduras encontradas.

La contraseña se queda en Gladys: también descifra la clave que firma las órdenes enviadas a la cerradura. Nunca se envía en claro a Level ni se escribe en los registros. El token de sesión se guarda en el volumen `/data` de la integración, para no iniciar sesión de nuevo en cada reinicio.

### Verificación en dos pasos

Si su cuenta Level pide un código, el estado de conexión lo indica:

1. Haga clic en **Enviar el código**, eligiendo email o SMS.
2. Introduzca el código recibido en **Validar el código**.

El intervalo de actualización (60 segundos por defecto, 30 como mínimo) fija la frecuencia de lectura del estado en la nube de Level.

## Dispositivos

Abra la pestaña **Descubrimiento** y añada sus cerraduras. Cada cerradura aporta:

| Función      | Valor                                                                     |
| ------------ | ------------------------------------------------------------------------- |
| Cerradura    | 1 cerrada, 0 abierta. Solo se puede accionar con un Level Connect.        |
| Puerta       | Abierta o cerrada, para las cerraduras con sensor de puerta (Door Sense). |
| Batería baja | 1 cuando la cerradura indica batería baja (Level no da porcentaje).       |

La insignia **nube** de cada cerradura pasa a **inaccesible** cuando su Level Connect deja de responder; un punto naranja señala una cerradura sin Level Connect.

Una orden puede tardar hasta un minuto: la nube la transmite al puente, que habla con la cerradura por Bluetooth. Una orden cuyo resultado se desconoce nunca se reenvía automáticamente: revise la puerta antes de volver a intentarlo.

## Escenas y paneles

### Disparadores

- **Cerradura cerrada o abierta**: una cerradura se accionó fuera de Gladys. Filtre por cerradura, operación y medio (teclado, a mano, cierre automático, toque, app Level, a distancia, NFC, hogar conectado). Variables: `operation`, `source`, `lock_name`. Las órdenes enviadas por Gladys no lo disparan, para que una escena nunca entre en bucle.
- **Cerradura atascada**: el pestillo se detuvo a medio camino, la puerta no está asegurada.
- **Batería de cerradura baja**: cámbiela pronto.
- **Level Connect sin conexión**: el puente Wi-Fi ya no responde.

### Acciones

- **Cerrar o abrir una cerradura Level**: devuelve `success`, `locked` (cerrada después) y `result` (respuesta de la cerradura: `success`, `door_open`, `stall`, `unknown`…).
- **Comprobar que todo está cerrado**: lee la nube en el acto y devuelve `all_locked`, `not_locked_count` y `not_locked_names`. Ideal a la hora de dormir o antes de activar la alarma.

### Widget

El widget **Cerraduras Level** muestra todas las cerraduras de un vistazo: cuántas están cerradas, puertas abiertas, baterías bajas, una fila por cerradura, la última actividad, un botón **Cerrar todas** (con confirmación) y otro **Actualizar**.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-level-lock/issues).
