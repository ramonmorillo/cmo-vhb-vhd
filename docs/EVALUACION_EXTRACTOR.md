# Evaluación de la extracción asistida — CMO VHB/VHD

Servicio de Farmacia · Hospital Universitario de Valme · Consultas Externas · Creado por Ramón Morillo · diciembre 2026.
Autoría y referencias metodológicas (MAPEX-SEFH) sin cambios. Estado: **propuesta pendiente de revisión; no publicada ni fusionada**.

## 1. Qué se ha cambiado y qué no

| Elemento | Estado |
|---|---|
| `app.js` (APP_CONFIG: pesos, umbrales ≥13 / ≥8, reglas de seguridad, `calculateStratification`) | **Sin modificar.** Fijado por hash (`tests/fixtures/motor.sha256.json`) y por el test de regresión nuevo. |
| Extractor anterior (`extractFromAiAnalysis`, `factorPatterns`, `negationTerms`) | **Conservado** como referencia «antes». No se enlaza el nuevo extractor a la interfaz en este paso. |
| `extractor/adapter.js` (nuevo) | Adaptador declarativo: 12 factores + tipo de paciente. Módulo ES local; sin dependencias entre repositorios en ejecución. |
| `vendor/cmo-ds/` | Copia fijada del Design System 0.4.0 (`cmo-ds-sync`, manifiesto SHA-256). `index.html`: `designSystem: 0.4.0`. |
| `scripts/eval-extractor.mjs`, `scripts/make-snapshot.mjs`, `tests/extractor-adapter.test.mjs`, `tests/fixtures/` | Evaluación reproducible (`npm run eval:extractor`), instantánea del motor original y pruebas. |

## 2. Matriz de cobertura (variable → tratamiento)

Resolución: **E** = extraíble si consta de forma expresa; **D** = derivable por regla documentada (propuesta ámbar como máximo salvo regla expresa); **M** = solo manual (nunca verde ni confirmable en bloque).

| Variable (peso) | Res. | Regla / criterio aplicado |
|---|---|---|
| Tipo de paciente (no puntúa) | E | «VHD / hepatitis delta» expreso → VHB-VHD; VHB sin VHD → VHB; VHD pendiente o sin resultado → revisión; VHD en familiares no cuenta. |
| Cirrosis (4) | E | Término expreso, Child-Pugh, fibrosis F4. Fibroscan/kPa/F0-F3 → revisión (el modelo no fija corte) [PENDIENTE]. Cirrosis citada como causa de trasplante → revisión. |
| Cirrosis descompensada (2) | E | Ventana del modelo: últimos 3 meses (fecha explícita o «actual/reciente»; sin fecha → revisión; >3 meses → «No»). Negar un solo signo (p. ej. ascitis) → revisión; «sin descompensaciones» → «No». |
| Trasplante hepático (3) | E | Solo trasplante hepático expreso. Lista de espera, otro órgano o «trasplantado» sin órgano → revisión. |
| Coinfección VIH y/o VHD (3) | E | VIH o VHD positivos expresos; serología negativa → «No»; serología solicitada/pendiente → revisión. |
| Insuficiencia renal (3) | E | Diagnóstico expreso o «función renal normal». FG/creatinina → revisión: el modelo no define corte [PENDIENTE]. |
| Bulevirtida / interferón / nueva comercialización (3) | D | Bulevirtida o (peg)interferón en uso (también desde el listado de fármacos). «Nueva comercialización»: listado no incorporado → revisión [PENDIENTE]. Uso previo/planificado → revisión. |
| Cambio de antiviral <12 meses (2) | E | Ventana del modelo (12 meses). «Reciente» sin fecha se acepta porque el propio modelo lo equipara a <12 meses. Inicio «desde 2018» → «No». |
| Polimedicación ≥5 crónicos (3) | D | Recuento expreso con el corte del modelo; recuento a demanda o «polimedicado» sin cifra → revisión; listado de fármacos → ámbar. |
| Interacciones (3) | M | Sin listado en el modelo: toda mención va a revisión; nunca verde. |
| Adherencia subóptima (4) | E | Expresiones de mala/buena adherencia. Porcentajes/PDC/cuestionarios → revisión (el modelo no define instrumento ni corte) [PENDIENTE]. |
| Dificultad de autoadministración (2) | E | Dificultad expresa → Sí; «se autoadministra correctamente» → No. |
| Barreras de seguimiento (3) | E | Idioma, vulnerabilidad social, acceso, pérdida de seguimiento → Sí. Distancia, centro penitenciario, consumo activo, inmigración → revisión (criterio profesional). |

Principios aplicados: la ausencia de información no es «No»; negar un elemento de una lista no niega la lista; todo valor es una **propuesta pendiente de validación profesional**; sin porcentajes de confianza (estados verde/ámbar/rojo/gris con texto e icono).

## 3. Resultados en el banco sintético

Banco: 36 casos inventados (12 dev + 24 eval), redactados por el desarrollo. 13 variables por caso (tipo de paciente + 12 factores). «Firme» = verde con valor; «revisión» = ámbar/rojo o solo contexto excluido; «ninguno» = gris.

| Conjunto | Versión | Sensibilidad | VPP | F1 | FN | FP | Firmes correctas/esperadas | Firmes indebidas | Valor erróneo | Errores puntuación | Prioridad sobreestimada | ms/caso |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Dev (12) | extractor anterior (app.js) | 52.5 % (31/59) | 100.0 % | 68.9 | 28 | 0 | 20/42 | 8 | 3 | 11 | 2 | 0.43 |
| Dev (12) | CMO Clinical Extractor | 100.0 % (59/59) | 100.0 % | 100.0 | 0 | 0 | 41/42 | 0 | 0 | 0 | 0 | 7.02 |
| Eval (24) | extractor anterior (app.js) | 57.4 % (54/94) | 100.0 % | 73.0 | 40 | 0 | 41/83 | 7 | 6 | 12 | 1 | 0.24 |
| Eval (24) | CMO Clinical Extractor | 97.9 % (92/94) | 100.0 % | 98.9 | 2 | 0 | 75/83 | 0 | 0 | 0 | 0 | 1.15 |
| Total (36) | extractor anterior (app.js) | 55.6 % (85/153) | 100.0 % | 71.4 | 68 | 0 | 61/125 | 15 | 9 | 23 | 3 | 0.14 |
| Total (36) | CMO Clinical Extractor | 98.7 % (151/153) | 100.0 % | 99.3 | 2 | 0 | 116/125 | 0 | 0 | 0 | 0 | 1.32 |

Lectura (datos objetivos):
- El extractor anterior solo propone «Sí» (nunca «No» ni revisión): 15 propuestas firmes sin respaldo y 9 valores erróneos en el banco; ejemplos observados: «VIH negativo» → coinfección VIH/VHD «Sí» (D01, E01, E12), antecedentes familiares atribuidos al paciente (D04, E03), una mención a «interacciones» → «Sí» (D05, E19), ascitis de hace 8 meses → descompensación «Sí» (D05), VHD en el padre → tipo VHB-VHD (E17). Además 23 errores de puntuación y 3 casos con prioridad sobreestimada.
- El adaptador nuevo: 0 propuestas firmes indebidas, 0 valores erróneos, 0 errores de puntuación, 0 sobreestimaciones de prioridad en este banco.
- Falsos negativos del adaptador: **2/153**, ambos en el caso en inglés (E06; no es objetivo de la herramienta). Se contabiliza como fallo.

Interpretación y cautelas:
1. **No es una validación clínica.** Los textos y la referencia los ha escrito el mismo equipo que las reglas (riesgo de sesgo, sobreajuste a mi estilo de redacción). Los resultados casi perfectos reflejan esa circularidad, no el rendimiento esperado con notas reales.
2. Los casos eval se redactaron junto con los dev; las reglas se ajustaron durante el diseño con los dev, y en la primera ejecución completa no hizo falta corregir ni el adaptador ni la referencia sobre los casos eval (sin correcciones post hoc de referencia en esta herramienta).
3. En E06 (inglés) la corrección ortográfica del núcleo convirtió «cirrhosis» en «cirrosis» y se detectó; es un efecto accidental, no soporte de inglés.
4. El tiempo (ms/caso) se mide en Node, sin red; no extrapola a navegadores concretos.
5. Casos donde el comportamiento prudente es una decisión de diseño: una afirmación firme junto a una pista de revisión de la misma variable en otra frase deja la variable en ámbar (p. ej. barreras de seguimiento con centro penitenciario).

## 4. Regresión de la puntuación

- `tests/fixtures/calc-snapshot.json` guarda puntuación y nivel de las respuestas de referencia calculados con `calculateStratification` original; el test los recalcula.
- `scoreWith(engine, valores)` solo construye la entrada (`factors`, `activeFactors`) y llama al motor original, que recibe como parámetro; no reimplementa pesos, umbrales ni reglas de seguridad.
- Hash de la configuración completa y del bloque de cálculo de `app.js`: sin cambios.
- Análisis de incertidumbre (`withCase`): usa el algoritmo original sobre el dominio {sí, no} de los 12 factores; única restricción añadida: descompensación «Sí» no es compatible con cirrosis «No» (coherencia clínica; no cambia el modelo).

## 5. Incoherencias metodológicas detectadas (documentadas, NO corregidas)

1. `vih_coinfeccion` agrupa VIH y VHD en un único factor (3 puntos) y el tipo de paciente VHB-VHD no puntúa: el mismo hecho clínico (VHD) puede puntuar por una vía y solo etiquetarse por otra.
2. «Cirrosis» (4) y «cirrosis descompensada» (2) son aditivas; el modelo no indica si la descompensación presupone cirrosis.
3. «Interacciones potencialmente significativas», «fármaco de nueva comercialización» y «función renal alterada» no tienen criterio operativo (listado o corte).
4. «Adherencia subóptima documentada» no define instrumento ni corte.
5. Extractor anterior: patrones laxos (p. ej. «vih» sin contexto, «interacción»), sin distinción de familiares ni de ventanas temporales, ventana de negación de 40 caracteres, y campo de «confianza» Alta/Media que solo depende de la longitud del patrón (no es una probabilidad). `generatedAt` usa el reloj del sistema.

## 6. Limitaciones y pendientes

- Idioma: español. Sin soporte de inglés ni otras lenguas.
- Diccionario de fármacos y listados (nueva comercialización, interacciones, medicamentos de riesgo): [PENDIENTE: revisión por farmacéutico de hospital].
- No se ha integrado el panel «Extracción asistida de información clínica» (confirmar / corregir / rechazar / localizar / deshacer) en `index.html`/`app.js`: el hash del motor impide tocar `app.js` y requiere decidir con el autor un punto de enlace nuevo [PENDIENTE: decisión].
- Validación clínica prospectiva con notas reales desidentificadas, con protocolo y aprobación ética: [PENDIENTE: propuesta en el informe consolidado].
- Privacidad: procesamiento local; sin red, sin almacenamiento persistente del texto, sin registro en consola (test estático). Aviso de uso de datos desidentificados [PENDIENTE: integración en la interfaz].

## Interfaz: panel «Extracción asistida de información clínica»
Integrado con el componente común del DS (`src/cmo-ds/cmo-extractor-panel.js` + `.css`, clases `.cmo-xp*`, sin `!important`) sobre el adaptador de esta herramienta. Sustituye el bloque de extracción heurística de la interfaz por el panel y el adaptador `extractor/adapter.js`. El panel actúa sobre los mismos controles (radios Sí/No/Pendiente y selector de tipo) y dispara su evento «change», por lo que el cálculo en vivo es el de `app.js`, que conserva sin cambios la configuración y el motor (huellas) y la función heurística antigua `extractFromAiAnalysis` (solo como línea base de las comparaciones antes/después; la interfaz ya no la invoca).
- Confirmar / corregir / rechazar / deshacer / limpiar; icono + texto de estado (✔ ⚠ ✖ ○, sin porcentajes); evidencia con la expresión localizada; «Pregunta sugerida» por variable no firme; entrevista farmacéutica sugerida (reglas locales); análisis de incertidumbre con el algoritmo ORIGINAL (si no es fiable, lo dice).
- Nunca sobrescribe un dato manual sin confirmación explícita; la confirmación en bloque solo incorpora propuestas explícitas ya revisadas; manuales y derivadas nunca son confirmables en bloque.
- El texto pegado se borra al analizar y no se guarda; el contenido dinámico se escapa. **[PENDIENTE]** evaluación de usabilidad con farmacéuticos.
