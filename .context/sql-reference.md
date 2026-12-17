# Referencia SQL (solo lectura)

Consultas que QA ejecuta en SSMS para contrastar los giros con lo que persistieron ACW y BD Giros. **Todas son `SELECT`**: no crean, modifican ni borran nada (ni tablas temporales) y leen con `READ UNCOMMITTED` / `NOLOCK` (afecta solo a tu sesión).

- Los parámetros van entre `<…>`. Aquí no se guardan giros reales, negocios ni credenciales; las versiones con los giros concretos de AGR-13030 quedaron como registro en `tasks/AGR-13030/evidence/consulta-*` (y su copia en `evidence/`).
- **ACW** = base `AfexChangeWEB_AG` (esquemas `Negocio` y `Contabilidad`). **BD Giros** = base `Giros` (esquema `API`): se elige en el selector de base de datos de SSMS; la consulta no lleva `USE`.
- Cada resultado se exporta como CSV (cabecera, separador `;`, coma decimal) a `tasks/<ID>/evidence/manual/bd/`; lo lee `npm run report:vouchers`. Un lote posterior de giros se exporta con el mismo nombre más `-extra` o `-connect` (`giros-extra.csv`, `voucher-connect.csv`…).
- El patrón común es una tabla `c` con una fila por giro (`VALUES`) a la que se une la tabla consultada: así un giro que no existe sale con columnas `NULL` en vez de desaparecer.

| # | Consulta | Base | CSV |
|---|---|---|---|
| Q1 | Giro | ACW | `giros.csv` |
| Q2 | Voucher contable por giro | ACW | `voucher.csv` |
| Q3 | Montos persistidos (V8) | ACW | `v8-giromontos.csv` |
| Q4 | Montos en BD Giros y su validación (V8) | Giros | `giros-montos.csv`, `giros-validacion.csv` |
| Q5 | Últimos giros (diagnóstico) | ACW | — |
| Q6 | Localizar giros hechos a mano | ACW | — |

## Q1 · Giro
- **Propósito:** una fila por giro con todos sus montos (giro, tarifa, reparto, tipos de cambio) y comprobar que el negocio de ACW es el que informó la app.
- **Tablas:** `Negocio.giro`.
- **Parámetros:** `<CASO>`, `<CODIGO_GIRO>` y `<ID_NEGOCIO>` de cada giro (los entrega el reporte: `giros-reporte-*.csv` de la tarea).
- **Resultado esperado:** una fila por giro y `NegocioCoincide = 1`. Un giro que no existe en ACW sale con todas las columnas `NULL` (por ejemplo, un PRE-GIRO que nunca se completó).
- **Consideraciones:** `Negocio.giro` trae 22 columnas (`MontoGiro`, `MontoTarifaGiro`, `MontoComisionMatrizGiro`, `MontoComisionSucursalGiro` = captador, `MontoExento` = gastos, `ComisionIntermediario`, `TipoCambioCompra` / `Venta` / `Observado`); **no** trae `EsRespaldo` (está en Q3).

```sql
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
WITH c (Caso, CodigoGiroAFEX, IdNegocioReporte) AS (
    SELECT * FROM (VALUES
        ('<CASO>', '<CODIGO_GIRO>', <ID_NEGOCIO>)      -- una fila por giro
    ) AS x (Caso, CodigoGiroAFEX, IdNegocioReporte)
)
SELECT c.Caso,
       NegocioCoincide = CASE WHEN g.IdNegocio = c.IdNegocioReporte THEN 1 ELSE 0 END,
       g.*
FROM c
LEFT JOIN Negocio.giro g WITH (NOLOCK) ON g.CodigoGiroAFEX = c.CodigoGiroAFEX
ORDER BY c.Caso;
```

Variante sin tabla `c` (listas `IN`, en tres pasos): `select * from Negocio.giro where CodigoGiroAFEX in ('<CODIGO_GIRO>', …)` → `select * from Contabilidad.OrigenVoucher where IdNegocio in (<ID_NEGOCIO>, …)` → `select * from Contabilidad.VVoucher where IdVoucher in (<IdVoucher de la consulta anterior>)`. Equivale a Q1 + Q2; es más lenta de preparar, útil si el editor no admite `WITH`.

## Q2 · Voucher contable por giro
- **Propósito:** las líneas del voucher de cada giro, para verificar V6 (cuadre, reparto, diferencia de cambio, cargo de tarjeta).
- **Tablas:** `Negocio.giro`, `Contabilidad.OrigenVoucher`, `Contabilidad.VVoucher`.
- **Parámetros:** `<CASO>` y `<CODIGO_GIRO>` de cada giro.
- **Resultado esperado:** una fila por línea de voucher (`NumeroLinea`), con `IdTipoOrigenVoucher`; el voucher cuadra en USD y en CLP. Un giro sin voucher sale con `NULL`: el proceso por lotes aún no lo generó.
- **Consideraciones:** el voucher pasa de «Ingresado» a «Actualizado» al cierre de jornada (confirmado por el desarrollador; ver `tasks/AGR-13030/PRUEBAS.md` C-V09), y entonces cambia el tipo de cambio de las líneas de envío de ACW en línea. Anotar la hora del export y validar contra «Actualizado».

```sql
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
WITH c (Caso, CodigoGiroAFEX) AS (
    SELECT * FROM (VALUES
        ('<CASO>', '<CODIGO_GIRO>')
    ) AS x (Caso, CodigoGiroAFEX)
)
SELECT c.Caso, c.CodigoGiroAFEX, g.IdNegocio, o.IdTipoOrigenVoucher, v.*
FROM c
LEFT JOIN Negocio.giro g                WITH (NOLOCK) ON g.CodigoGiroAFEX = c.CodigoGiroAFEX
LEFT JOIN Contabilidad.OrigenVoucher o  WITH (NOLOCK) ON o.IdNegocio = g.IdNegocio
LEFT JOIN Contabilidad.VVoucher v       WITH (NOLOCK) ON v.IdVoucher = o.IdVoucher
ORDER BY c.Caso, v.IdVoucher, v.NumeroLinea;
```

## Q3 · Montos persistidos en ACW (V8)
- **Propósito:** comprobar que el giro tiene sus montos persistidos (`EsRespaldo = 0`) y que coinciden con el giro, con lo que creó la app y entre sí (reparto, exento, afecto, IVA, recaudación).
- **Tablas:** `Negocio.vGiroMontos`.
- **Parámetros:** `<CASO>` y `<CODIGO_GIRO>`.
- **Resultado esperado:** `EsRespaldo = 0` y montos persistidos iguales a los del giro. Un agente integrado con cotización externa (MoneyGram) sale con `EsRespaldo = 1` y sin montos: es lo esperado según C-RS03, pendiente de confirmar con el desarrollador.

```sql
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
WITH c (Caso, CodigoGiroAFEX) AS (
    SELECT * FROM (VALUES ('<CASO>', '<CODIGO_GIRO>')) AS x (Caso, CodigoGiroAFEX)
)
SELECT c.Caso, m.*
FROM c
LEFT JOIN Negocio.vGiroMontos m WITH (NOLOCK) ON m.CodigoGiroAFEX = c.CodigoGiroAFEX
ORDER BY c.Caso;
```

## Q4 · Montos en BD Giros y su validación (V8)
- **Propósito:** confirmar que BD Giros replica los montos de ACW y que la validación no registró fallas.
- **Tablas:** `API.GiroMontos`, `API.GiroMontosValidacion` (base `Giros`).
- **Parámetros:** `<CASO>` y `<CODIGO_GIRO>`. **Ejecutar con BD Giros seleccionada**, no en ACW.
- **Resultado esperado:** `EnGiroMontos = 1` con los mismos campos que Q3 y sin filas de validación (`ValidacionId` `NULL`). Con `VALIDACION_GIRO_MONTOS = RECHAZAR` no debe haber fallas.

```sql
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
WITH c (Caso, CodigoGiroAFEX) AS (
    SELECT '<CASO>', '<CODIGO_GIRO>' UNION ALL
    SELECT '<CASO>', '<CODIGO_GIRO>'
)
SELECT c.Caso, c.CodigoGiroAFEX,
       EnGiroMontos    = CASE WHEN m.CodigoGiro IS NULL THEN 0 ELSE 1 END,
       m.*,
       ValidacionId    = v.Id,
       ValidacionModo  = v.Modo,
       ValidacionFalla = v.Falla,
       ValidacionFecha = v.FechaIngreso
FROM c
LEFT JOIN API.GiroMontos m           WITH (NOLOCK) ON m.CodigoGiro = c.CodigoGiroAFEX
LEFT JOIN API.GiroMontosValidacion v WITH (NOLOCK) ON v.CodigoGiro = c.CodigoGiroAFEX
ORDER BY c.Caso;
```

## Q5 · Últimos giros (diagnóstico)
- **Propósito:** encontrar un giro cuando no se conoce su código, o confirmar que un giro recién creado ya está en ACW.
- **Tablas:** `Negocio.giro` (ACW).
- **Parámetros:** ninguno (ajustar el `TOP`).
- **Resultado esperado:** los giros más recientes por `IdGiro`; un PRE-GIRO que no se completó no aparece.
- **Consideraciones:** devuelve `NombreCliente` (dato personal): no pegar el resultado en chats ni tickets.

```sql
USE [AfexChangeWEB_AG];
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
SELECT TOP 30 IdGiro, CodigoGiroAFEX, IdNegocio, IdOrigenGiro, MontoGiro, IdMonedaMontoGiro,
              MontoTarifaGiro, TipoCambioVenta, NombreCliente
FROM Negocio.giro WITH (NOLOCK)
ORDER BY IdGiro DESC;
```

## Q6 · Localizar giros hechos a mano
- **Propósito:** identificar giros creados a mano desde la app (por ejemplo con la sucursal Connect) cuando solo se conoce su monto, para alimentar Q2, Q3 y Q4.
- **Tablas:** `Negocio.giro`.
- **Parámetros:** `<CODIGO_CONOCIDO>` (si hay uno), `<ID_GIRO_MINIMO>` (un `IdGiro` cercano a los últimos, de Q5), `<MONTO_EXACTO>` o el rango `<MONTO_MIN>` a `<MONTO_MAX>` en USD.
- **Resultado esperado:** exactamente tantas filas como giros buscados. Si trae menos, ejecutar Q5 y ajustar los parámetros.
- **Consideraciones:** `<ID_GIRO_MINIMO>` no es un valor fijo: crece con cada giro; usar el de Q5.

```sql
USE [AfexChangeWEB_AG];
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
SELECT g.CodigoGiroAFEX, g.IdNegocio, g.MontoGiro
FROM Negocio.giro g WITH (NOLOCK)
WHERE g.CodigoGiroAFEX = '<CODIGO_CONOCIDO>'
   OR (g.IdGiro >= <ID_GIRO_MINIMO> AND (g.MontoGiro = <MONTO_EXACTO> OR g.MontoGiro BETWEEN <MONTO_MIN> AND <MONTO_MAX>));
```
