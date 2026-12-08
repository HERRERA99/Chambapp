# REPECHO — Propuesta visual

Rediseño conceptual a partir de las once capturas proporcionadas. Las imágenes son referencias visuales para implementar; no son pantallas funcionales ni una simulación conectada a un rodillo.

## Láminas

1. `01-inicio-biblioteca.png`: inicio, ruta destacada, dispositivos y biblioteca de entrenamientos.
2. `02-entrenamiento-editor.png`: detalle, perfil de potencia, bloques, zonas y editor.
3. `03-ruta-analisis.png`: resumen de ruta, altimetría, trazado, puertos y detalle de subida.
4. `04-huds-simulacion.png`: cuatro HUDs: ruta, entrenamiento ERG, subida e inmersivo.

Los valores, estados de conexión y paisajes son ilustrativos. Los textos y gráficos generados requieren revisión al trasladarlos al código; los prompts contienen la intención exacta. La simulación real deberá alimentar sus métricas y estados.

## Sistema visual para implementar

| Uso | Valor propuesto |
| --- | --- |
| Fondo | `#0B0D10` |
| Superficie | `#15191F` |
| Bordes | `#292F38` |
| Acento rojo | `#F33240` |
| Botón rojo con texto blanco | `#D92538` |
| Texto principal | `#F4F5F7` |
| Texto secundario | `#929BA8` |
| Radio de paneles | 10 px |
| Espaciado | múltiplos de 4; 24–32 px entre secciones |
| Tipografía de interfaz | Inter o sans serif equivalente |
| Datos numéricos | cifras tabulares, unidades con menor jerarquía |

El rojo señala acciones, selección y progreso. Las zonas conservan gris, azul, verde, amarillo, naranja, rojo y morado, acompañados de etiquetas. La pendiente usa una escala diferenciada y porcentajes explícitos. Los colores definitivos deben comprobarse con los tamaños y fondos reales; las imágenes no constituyen una auditoría de contraste.

## Pantallas y comportamiento previsto

- **Inicio:** importar GPX, acceder a rutas o entrenamientos y revisar dispositivos antes de comenzar. La conexión se obtiene del dispositivo y no se da por supuesta.
- **Biblioteca:** buscar y filtrar; mostrar duración, TSS, IF y perfil antes de abrir la sesión. Importar `.zwo` y crear entrenamientos.
- **Detalle:** ajustar FTP e intensidad, revisar bloques y zonas, editar una copia e iniciar.
- **Editor:** seleccionar, añadir, duplicar y eliminar bloques; ajustar duración, potencia y cadencia. Acompañar el arrastre con controles numéricos. Guardar debe indicar cambios pendientes y resultado.
- **Ruta:** priorizar distancia, desnivel y duración; sincronizar selección entre altimetría, mapa y puertos. Mostrar la limpieza del GPX en una sección desplegable.
- **Simulación:** alternar HUD conservando la sesión. Mantener pausa y ajustes accesibles; ocultar controles auxiliares durante el pedaleo.

## Colección de HUDs

| Modo | Información prioritaria | Ubicación prevista |
| --- | --- | --- |
| Ruta | Potencia, cadencia, pulso, velocidad, distancia y pendiente | Potencia arriba a la izquierda; telemetría arriba; mapa a la derecha; perfil abajo |
| Entrenamiento ERG | Objetivo frente a potencia real, tiempo de bloque y siguiente intervalo | Panel superior central; métricas en esquinas; plan abajo |
| Subida | Pendiente, distancia y desnivel a cima, perfil del puerto | Potencia a la izquierda; puerto a la derecha; perfil abajo |
| Inmersivo | Potencia, velocidad, cadencia y pulso | Cápsula inferior; pendiente y pausa pequeñas |

Para implementar a 1920×1080: margen seguro de 24–32 px, cifras principales de 48–64 px y etiquetas de al menos 16–18 px en HUD. Escalar según resolución y distancia de lectura. Mantener libre el centro de la carretera y el ciclista. Evitar animaciones continuas de cifras y suavizar las actualizaciones sin ocultar cambios relevantes.

Prever sensores sin señal (`—` y etiqueta «Sin señal»), búsqueda, reconexión, batería baja, pausa y pérdida del modo ERG. No sustituir datos ausentes por cero. «En objetivo» debe basarse en una tolerancia definida por el entrenamiento y expresarse también en texto.

## Entrega

Abrir `index.html` en un navegador permite recorrer las cuatro láminas sin conexión. `design-tokens.json` contiene los colores y medidas propuestos para implementar. El archivo ZIP adjunto reúne la entrega.

Generado con la herramienta integrada **imagegen**. El conjunto de instrucciones está en `PROMPTS.md`. No se modificó el código de Chambapp.
