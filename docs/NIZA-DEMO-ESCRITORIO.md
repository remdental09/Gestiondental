# Niza de SpeakDent · Demostración de escritorio

«Voy a encontrar una pieza, corregir la selección y ubicar un campo con la voz, sin quitarme los guantes». Usa únicamente fichas ficticias. El ensayo bloquea GPT Live y el guardado clínico. Los tiempos del guion sirven para ensayar la presentación.

## Preparación en Windows

La sesión que ya estaba abierta conserva la versión anterior aunque recargues la página. Si la nueva versión aún no está en el puerto 41827, con los [recursos preparados](NIZA-NATIVE.md#preparación-reproducible) inicia otra copia desde PowerShell en la raíz del proyecto.

~~~powershell
$env:NIZA_TRIAL_PORT = "41827"
node scripts/niza-trial.cjs
~~~

Abre [la ficha ficticia de Carlos Soto](http://127.0.0.1:41827/?paciente=2) en Chrome o Edge en una ventana ancha. Verifica **Evoluciones** y **GPT Live bloqueado**. Abre **Uso**, pulsa **Activar micrófono local** y espera **Escucha local**. Este recorrido funciona sin clave ni Internet.

Si la sesión asistida anterior sigue en 41826, abre `scripts/start-niza-silent.ps1 -Paralela` para probar la nueva versión en 41828. Introduce la clave solo en la ventana privada de Windows. En ese modo el botón se llama **Activar micrófono con IA**. Espera **Escucha silenciosa**.

## Guion de 90 segundos

Espera cada efecto. El aviso **Puedes seguir sin decir «Niza»** dura hasta 8 segundos tras una orden compatible. Si desaparece, repite «Niza». Las continuaciones solo admiten acciones locales seguras, sin enviar audio, pulsar botones ni confirmar. «Detente», la intervención manual y la pérdida de foco cancelan la continuidad.

| Tiempo | Di | Comprueba en pantalla |
|---|---|---|
| 0–10 s | «Niza, señala el botón Odontograma». | Se resalta la pestaña. Evoluciones sigue abierta. |
| 10–25 s | «Ingresa al odontograma y anda a la pieza dos punto uno». | La selección queda en FDI 2.1, equivalente a Chile 9. |
| 25–40 s | «Ahora la de la derecha». Luego «No, vuelve a la anterior». | Se selecciona la vecina visible de la misma arcada y luego la 2.1. Si caduca la referencia, vuelve a nombrar la pieza. |
| 40–60 s | «Señala el campo Estado general». «Muestra los números». «Señala el número …». | Lee en voz alta el número que acaba de recibir ese campo. Debe señalar el mismo control sin modificar su valor. |
| 60–75 s | «Oculta los números». «Sigue bajando». «Detente». | Elige una vista con espacio para bajar. El movimiento se interrumpe y la cola queda cancelada. |
| 75–90 s | «Miremos el consumo de esta prueba». | Apaga el micrófono antes de comentar. Muestra en **Uso** la ruta, las continuaciones y los rechazos observados. |

Si algo falla, anota el primer resultado antes de repetir. Desde Inicio prueba aparte «Niza, abre la ficha de Carlos Soto, entra al odontograma y selecciona la pieza dos punto uno». Con homónimos exige desambiguación antes de abrir nada.

## Evidencia de este piloto en Windows · 21 de diciembre de 2026

La prueba final reprodujo voz sintética de Windows sobre dos instancias de ensayo de la aplicación, sin guardado clínico. Chrome usó IA silenciosa activada y Edge usó el modo local. Cada navegador completó siete órdenes de acción y una parada, seis continuaciones sin decir «Niza» de nuevo, cero rechazos, cero errores, cero solicitudes a modelos externos y cero solicitudes Live. En esas dos secuencias el coste de API fue cero. Son ocho frases seleccionadas por navegador. No representan una tasa de acierto en consulta.

La tabla muestra milisegundos desde la última muestra audible del WAV hasta comprobar el efecto en el navegador. Incluye la espera del verificador de pantalla. El panel estima por separado el tiempo a partir de la detección de fin de palabra de Vosk. Los dos métodos tienen puntos de medida diferentes.

| Orden | Chrome | Edge |
|---|---:|---:|
| Señalar el botón Odontograma | 1153 | 1321 |
| Abrir el odontograma y seleccionar 2.1 | 1652 | 1870 |
| Seleccionar la pieza a la derecha | 1371 | 1200 |
| Volver a la pieza anterior | 833 | 953 |
| Señalar el campo Estado general | 1186 | 826 |
| Mostrar los números | 1281 | 942 |
| Señalar el control 1 | 689 | 1489 |

| Medida en milisegundos | Chrome, mediana / p95 | Edge, mediana / p95 |
|---|---:|---:|
| Última muestra audible a verificación | 1186 / 1652 | 1200 / 1870 |
| Total estimado del panel | 736 / 1059 | 797 / 1398 |
| Reconocimiento local estimado | 710 / 782 | 728 / 772 |
| Ejecución de la orden | 25 / 345 | 65 / 668 |

Siete muestras por navegador. Se usa rango más próximo para el percentil 95, que con siete datos corresponde al máximo observado. La orden que combinó dos pasos tardó 668 ms de ejecución en Edge. La parada se midió aparte. Tras el evento local, la rutina de parada tardó 1 ms en Chrome y 4 ms en Edge. Desde el fin del audio hasta ver «Detenido» transcurrieron 238 ms y 270 ms respectivamente. Queda por medir la distancia de frenado con un desplazamiento en curso.

**Ensayo asistido.** En una prueba independiente con cada una de las dos sesiones de Windows, la frase sintética «Niza, me podrías mostrar por favor el odontograma» activó la ruta de pago y abrió la pestaña. El panel registró 4776 y 5197 ms en total, de los cuales 3824 y 4277 ms correspondieron a la espera de IA. Cada prueba usó un envío de audio para transcribir e interpretar. GPT Live permaneció bloqueado. Sin el conteo completo de tokens facturados de ambas sesiones no se estima un precio por 100 tareas con IA.

**Fallos durante el desarrollo.** Se descartó audio atrasado en ejecuciones previas bajo carga. Hubo dos esperas agotadas de 30 segundos antes de iniciar la escucha. En la repetición final en serie se separó el arranque, se esperó la primera respuesta del reconocedor para anunciar la escucha y se evitaron reconstrucciones del vocabulario a mitad de una orden. La carga de las páginas de desarrollo, con recompilación activa, tardó 26,5 s en Chrome y 19,3 s en Edge. Estas pruebas no acreditan estabilidad durante una jornada ni bajo carga simultánea.

**Repetición sin gastos de API.** Ejecuta desde el proyecto con ambas instancias ya iniciadas, las dependencias del navegador y los recursos de voz disponibles. El ensayo de continuidad intercepta y rechaza cualquier intento de acceso a modelos.

~~~powershell
$wav = .\scripts\niza-audio-fixtures.ps1 -Fluida
$env:NIZA_DIRECT = "1"
$env:NIZA_FLOW = "seguida"
$env:NIZA_CHANNEL = "msedge"
$env:NIZA_REAL = "0"
node scripts/test-niza-silent.cjs "$wav"
$env:NIZA_CHANNEL = "chrome"
$env:NIZA_PARALLEL = "1"
$env:NIZA_REAL = "1"
node scripts/test-niza-silent.cjs "$wav"
$env:NIZA_REAL = "0"
~~~

En este ensayo, NIZA_REAL=1 elige la instancia asistida. Únicamente el recorrido separado NIZA_FLOW=natural permite una petición facturable. Ejecuta esa variante solo con autorización.

## Validación antes de ofrecerlo

**Voz humana** · Dos personas con acento chileno repiten las [25 órdenes del banco](NIZA-NATIVE.md#voz-humana-pendiente) en silencio y con ruido simulado de consulta. Compara versiones con el mismo equipo y vistas iniciales en Chrome y Edge. Meta por navegador de 95 aciertos en 100 primeros intentos. Cuenta únicamente el efecto correcto ejecutado una vez. Conserva los rechazos. Evalúa el guion dental aparte.

**Latencia** · Anota versión, navegador, ronda, orden, ruta y resultado. De **Uso** toma reconocimiento estimado, espera de IA, ejecución y total desde fin de voz. Contrasta con el efecto visible. Para «Detente» mide del evento local al último movimiento. Informa tamaño de muestra, mediana y percentil 95 por clase. Objetivos de ejecución simple inferior a 500 ms tras reconocer y detención inferior a 150 ms tras el evento local. Identifica mediciones pendientes.

**Control** · Prueba conversación ambiental, ventana vencida, números antiguos, cambio manual de ficha durante una consulta, sobrecarga, desconexión y cuota agotada. Exige cero acciones tardías, duplicados y cambios sensibles involuntarios. Verifica en Red y servidor cero llamadas externas en órdenes locales y cero sesiones, reservas y minutos Live. No guardes audio, trazas clínicas ni claves.

**Coste** · Separa texto, voz sintética, voz humana, simulación y API real. Solo con presupuesto autorizado, finaliza la sesión asistida anterior, ejecuta `scripts/start-niza-silent.ps1`, introduce la clave en la ventana privada y abre [el ensayo asistido](http://127.0.0.1:41826/). Límites por sesión de 40 llamadas de modelo y 120 s de audio, con 30 solicitudes por minuto.

Registra las llamadas por modelo, los segundos de Transcribe y los tokens de entrada y salida de Luna y Terra, incluidos fallos. Aplica tarifas verificadas y fechadas. **Coste de API por 100 aciertos = 100 × gasto total / tareas correctas.** Sin tarifas, consumos completos o aciertos, marca el cálculo como pendiente. La API se cobra aparte de Live.
