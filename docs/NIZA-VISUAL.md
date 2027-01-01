# Niza y recuperación visual

El flujo identifica la ficha, lista sus imágenes y abre el archivo exacto. SpeakDent verifica propietario, ficha, identificador, formato y tamaño del original. Se admiten JPEG, PNG y WebP de hasta 8 MiB. El canal recibe el resultado de la consulta, sin bytes ni URL.

- `recover` confirma la recuperación del original.
- `photo_quality` evalúa nitidez, iluminación y encuadre de una fotografía clasificada.
- `clinical_description` solicita observaciones preliminares de una radiografía o captura CBCT 2D clasificada. Requiere autorización expresa de envío a OpenAI. El profesional revisa el original. El resultado no constituye un diagnóstico ni se guarda en la ficha.

El análisis externo requiere `NIZA_VISUAL_ANALYSIS=1`, `NIZA_VISUAL_MODEL` y `OPENAI_API_KEY` en el Worker. Antes de habilitarlo, revisar las condiciones de tratamiento de datos clínicos y comprobar la disponibilidad del modelo. `store:false` no garantiza ausencia de retención. Las imágenes pueden contener identificadores visibles.

Los modelos generales de visión tienen limitaciones importantes con imágenes médicas. Las observaciones no sustituyen la interpretación clínica ni permiten evaluar un volumen DICOM o CBCT completo. Validar el desempeño con imágenes ficticias antes de usar esta función en consulta.

El gasto usa `aiLimitResponse` y `trackAi`. No se repite automáticamente ante error. Las pruebas automáticas usan datos ficticios. La comprobación del visor confirma que cargó el raster, sin certificar la calidad diagnóstica.
